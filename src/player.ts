import { Effect, Option, Schedule } from "effect";
import {
  parseCommand,
  type Frame,
  type PlayerEvent,
  type Sample,
} from "./protocol";
import { chatImage, context2d } from "./dom";
import { findVideo } from "./video";
import { icon } from "./icons";
import { inVideo, overlay } from "./overlay";
function attachPlayer(video: HTMLVideoElement) {
  const port = chrome.runtime.connect({ name: "player" });
  const post = (event: PlayerEvent) => port.postMessage(event);
  const abort = new AbortController();
  const initialRate = video.playbackRate;
  let remoteSeek = false,
    expectedPause: boolean | null = null,
    stalled = false,
    keep = false,
    lastSample = -Infinity,
    frames: Frame[] = [];
  const state = (type: Sample["type"]) =>
    post({
      type,
      time: video.currentTime,
      duration: Number.isFinite(video.duration) ? video.duration : 0,
      paused: video.paused,
      stalled,
    });
  function status() {
    if (!video.isConnected) {
      post({ type: "gone" });
      return;
    }
    const waiting = !video.paused && !video.seeking && video.readyState < 3;
    if (waiting !== stalled) {
      stalled = waiting;
      state("buffer");
    }
    state("tick");
    if (keep && !video.paused && performance.now() - lastSample >= 990) {
      lastSample = performance.now();
      const frame = snapshot();
      if (frame) {
        frames.push(frame);
        if (frames.length > 15) frames.shift();
      }
    }
  }
  function snapshot(mode: "capture" | "quickCapture" = "capture") {
    try {
      if (video.mediaKeys || !video.videoWidth) throw Error();
      const canvas = document.createElement("canvas");
      const scale = Math.min(
        1,
        800 / Math.max(video.videoWidth, video.videoHeight),
      );
      canvas.width = video.videoWidth * scale;
      canvas.height = video.videoHeight * scale;
      context2d(canvas).drawImage(video, 0, 0, canvas.width, canvas.height);
      return {
        time: video.currentTime,
        image:
          mode === "quickCapture"
            ? chatImage(canvas)
            : canvas.toDataURL("image/jpeg", 0.8),
      };
    } catch {
      keep = false;
      frames = [];
      post({ type: "blocked" });
      return undefined;
    }
  }
  for (const ev of ["play", "pause", "seeked", "waiting", "playing", "canplay"])
    video.addEventListener(
      ev,
      () => {
        if (ev === "seeked") {
          if (!remoteSeek) state("action");
          remoteSeek = false;
        } else if (ev === "play" || ev === "pause") {
          if (video.paused !== expectedPause) state("action");
          expectedPause = null;
        }
        status();
      },
      { signal: abort.signal },
    );
  const bar = overlay();
  const capture = document.createElement("button"),
    send = document.createElement("button"),
    close = document.createElement("button");
  bar.root.append(capture, send, close);
  let closed = true;
  window.duetPlayer = true;
  window.duetDiscovery?.();
  window.addEventListener(
    "pointermove",
    (e) => {
      if (closed || !e.isTrusted || e.target === bar.host) return;
      if (inVideo(video, e)) bar.show(video);
      else bar.hide();
    },
    { capture: true, signal: abort.signal },
  );
  for (const event of [
    "scroll",
    "resize",
    "visibilitychange",
    "fullscreenchange",
  ])
    window.addEventListener(event, bar.hide, {
      capture: true,
      signal: abort.signal,
    });
  close.onclick = () => {
    closed = true;
    bar.hide();
  };
  capture.onclick = (e) => {
    if (e.isTrusted) previewFrame();
  };
  function previewFrame() {
    const frame = snapshot();
    if (frame) {
      const [first, ...rest] = frames;
      post({
        type: "frames",
        frames: first ? [first, ...rest, frame] : [frame],
      });
    }
  }
  send.onclick = (e) => {
    if (!e.isTrusted) return;
    const frame = snapshot("quickCapture");
    if (frame) post({ type: "quickFrame", frame });
  };
  port.onMessage.addListener((raw: unknown) => {
    const parsed = parseCommand(raw);
    if (Option.isNone(parsed)) return;
    const m = parsed.value;
    if (m.type === "capture") previewFrame();
    if (m.type === "history") {
      keep = m.keep;
      frames = [];
      lastSample = -Infinity;
    }
    if (m.type === "toolbar") {
      icon(
        capture,
        "capture",
        m.russian ? "Снять кадр для просмотра" : "Capture for preview",
      );
      icon(
        send,
        "send",
        m.russian ? "Снять и сразу отправить кадр" : "Capture and send now",
      );
      icon(
        close,
        "close",
        m.russian
          ? "Скрыть до открытия из чата"
          : "Hide until reopened from chat",
      );
      closed = false;
      if (m.reveal) bar.show(video);
    }
    if (m.type === "apply") {
      if (m.time != null && Math.abs(video.currentTime - m.time) > 0.04) {
        remoteSeek = true;
        video.currentTime = m.time;
      }
      if (video.playbackRate !== m.rate) video.playbackRate = m.rate;
      if (video.paused !== m.paused) {
        expectedPause = m.paused;
        if (m.paused) video.pause();
        else
          video.play().catch((e: unknown) => {
            if (
              e instanceof DOMException &&
              e.name === "NotAllowedError" &&
              !abort.signal.aborted
            ) {
              expectedPause = null;
              post({ type: "autoplay" });
            }
          });
      }
      status();
    }
  });
  Effect.runFork(
    Effect.sync(status).pipe(Effect.repeat(Schedule.spaced(250))),
    { signal: abort.signal },
  );
  port.onDisconnect.addListener(() => {
    abort.abort();
    bar.hide();
    window.duetPlayer = false;
    video.playbackRate = initialRate;
    frames = [];
  });
}
const video = document.querySelectorAll("video")[findVideo().index];
if (video) attachPlayer(video);
