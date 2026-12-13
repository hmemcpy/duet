import { element as $, field } from "./dom";
import type { Call, Device } from "./protocol";
import { Effect, Result } from "effect";
import { acquire, cameraConstraints, tuneCamera } from "./device";
import { t } from "./language";
import { observe, record, networkStats } from "./diagnostics";

interface Ring {
  id: string;
  state: "incoming" | "outgoing";
}
interface Session {
  id: string;
  state: "connecting" | "live";
  pc: RTCPeerConnection;
  tracks: Partial<Record<Device, MediaStreamTrack>>;
  busy: Partial<Record<Device, boolean>>;
  remote: Partial<Record<Device, boolean>>;
  pending: RTCIceCandidateInit[];
}
export function setupCalls(
  send: (message: Call) => void,
  host: boolean,
  iceServers: RTCIceServer[],
  peerName: () => string,
  lowData: boolean,
) {
  const devices = {
    audio: field("mic", HTMLButtonElement),
    video: field("cam", HTMLButtonElement),
  };
  const kinds: Device[] = ["audio", "video"];
  const self = field("self", HTMLVideoElement),
    partner = field("partner", HTMLVideoElement),
    sound = field("sound", HTMLAudioElement);
  let call: Ring | Session | null = null,
    timer: ReturnType<typeof setTimeout>,
    supported = false;
  $("fixAccess").onclick = () => chrome.runtime.openOptionsPage();
  const error = (text: string, blocked = false) => {
    $("fixAccess").hidden = !blocked;
    $("callError").textContent = text;
    $("callError").hidden = !text;
  };
  async function updateQuality() {
    const c = call;
    if (c?.state !== "live" || !c.tracks.video) return;
    const sender = c.pc.getSenders().find((s) => s.track === c.tracks.video);
    if (!sender) return;

    try {
      await c.tracks.video.applyConstraints(cameraConstraints(lowData));
      await tuneCamera(sender, lowData);
    } catch {
      if (call === c)
        error(
          t(
            "Camera quality change failed. Try turning the camera off and on.",
            "Не удалось изменить качество. Выключите и включите камеру.",
          ),
        );
    }
  }
  let qualityUpdate = Promise.resolve();
  let requested: Device | undefined;
  let interrupted = false;
  let collapsed = false;
  $("collapse").onclick = () => {
    collapsed = !collapsed;
    draw();
  };
  function draw() {
    const state = call?.state || "idle";
    $("call").hidden =
      !supported || (state === "idle" && $("callError").hidden);
    $("devices").hidden = !supported;
    $("answer").hidden = $("decline").hidden = state !== "incoming";
    $("endCall").hidden = state === "idle" || state === "incoming";
    $("endCall").title =
      state === "outgoing" ? t("Cancel", "Отмена") : t("End call", "Завершить");
    $("devices").classList.toggle("live", state === "live");
    $("endCall").setAttribute("aria-label", $("endCall").title);
    $("callState").textContent = {
      idle: "",
      incoming: t(`${peerName()} is calling`, `${peerName()} звонит`),
      outgoing: t(`Calling ${peerName()}…`, `Вызов: ${peerName()}…`),
      connecting: t("Connecting call…", "Соединение…"),
      live: interrupted ? t("Reconnecting…", "Восстанавливаем связь…") : "",
    }[state];
    const active = call && "pc" in call ? call : null;
    const flag = (on?: boolean) => (on ? t("on", "вкл.") : t("off", "выкл."));
    $("callHint").hidden = state === "idle";
    $("callHint").textContent =
      call?.state === "live"
        ? `${peerName()}: ${t("mic", "микрофон")} ${flag(call.remote.audio)} · ${t("camera", "камера")} ${flag(call.remote.video)}`
        : t(
            "Mic and camera start off.",
            "Микрофон и камера по умолчанию выключены.",
          );
    for (const kind of kinds) {
      const button = devices[kind];
      const on = !!active?.tracks[kind];
      button.disabled =
        !!active?.busy[kind] || (state !== "live" && state !== "idle");
      button.setAttribute("aria-pressed", String(on));
      const label =
        state === "idle"
          ? kind === "audio"
            ? t("Start a voice call", "Позвонить")
            : t("Start a video call", "Видеозвонок")
          : kind === "audio"
            ? on
              ? t("Mute microphone", "Выключить микрофон")
              : t("Turn on microphone", "Включить микрофон")
            : on
              ? t("Turn off camera", "Выключить камеру")
              : t("Turn on camera", "Включить камеру");
      button.title = label;
      button.setAttribute("aria-label", label);
    }
    if (active?.state === "live" && requested && !active.tracks[requested]) {
      $("callHint").textContent =
        requested === "audio"
          ? t(
              "Call connected. Tap the mic to speak.",
              "На связи. Нажмите на микрофон, чтобы говорить.",
            )
          : t(
              "Call connected. Tap the camera to share video.",
              "На связи. Нажмите на камеру, чтобы включить видео.",
            );
    }
    self.hidden = !active?.tracks.video;
    partner.hidden = !active?.remote.video;
    $("collapse").hidden = self.hidden && partner.hidden;
    $("collapse").textContent = collapsed
      ? t("Show video", "Показать видео")
      : t("Hide video", "Скрыть видео");
    $("stage").hidden = $("collapse").hidden || collapsed;
  }
  function end(message = "", tell = true) {
    if (!call) return;
    record("call ended");
    clearTimeout(timer);
    const old = call;
    call = null;
    requested = undefined;
    interrupted = false;
    collapsed = false;
    if ("pc" in old) {
      for (const track of Object.values(old.tracks)) track.stop();
      old.pc.close();
    }
    for (const media of [self, partner, sound]) media.srcObject = null;
    $("hear").hidden = true;
    error(message);
    draw();
    if (tell) send({ type: "call", event: "end", id: old.id });
  }
  function ring(id: string, state: Ring["state"]) {
    call = { id, state };
    record(state);
    timer = setTimeout(() => {
      record("ring timeout");
      end(t("Call timed out. Try again.", "Нет ответа. Повторите звонок."));
    }, 30000);
    error("");
    draw();
  }
  async function listen(c: Session) {
    if (!sound.srcObject) return;
    try {
      await sound.play();
      if (call === c) $("hear").hidden = true;
    } catch {
      record("audio playback blocked");
      if (call === c) $("hear").hidden = false;
    }
  }
  function connect(id: string): Session {
    clearTimeout(timer);
    timer = setTimeout(() => {
      record("connection timeout");
      end(
        t(
          "Call unavailable. You can keep chatting.",
          "Звонок недоступен. Чат работает.",
        ),
      );
    }, 20000);
    const pc = new RTCPeerConnection({
      iceServers,
      bundlePolicy: "max-bundle",
    });
    observe(pc, "call");
    const c: Session = {
      id,
      state: "connecting",
      pc,
      tracks: {},
      busy: {},
      remote: {},
      pending: [],
    };
    call = c;
    pc.onicecandidate = ({ candidate }) => {
      if (candidate && call === c)
        send({
          type: "call",
          event: "ice",
          id,
          candidate: {
            candidate: candidate.candidate,
            sdpMid: candidate.sdpMid,
            sdpMLineIndex: candidate.sdpMLineIndex,
            usernameFragment: candidate.usernameFragment,
          },
        });
    };
    pc.onconnectionstatechange = () => {
      if (call !== c) return;
      if (pc.connectionState === "connected") {
        clearTimeout(timer);
        c.state = "live";
        interrupted = false;
        draw();
      } else if (pc.connectionState === "disconnected" && c.state === "live") {
        if (!interrupted) {
          interrupted = true;
          draw();
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (call === c) end(t("Call disconnected.", "Звонок прерван."));
          }, 12000);
        }
      } else if (["failed", "closed"].includes(pc.connectionState))
        end(t("Call disconnected.", "Звонок прерван."));
    };
    pc.ontrack = ({ track }) => {
      if (call !== c) return;
      if (track.kind === "video") partner.srcObject = new MediaStream([track]);
      else {
        sound.srcObject = new MediaStream([track]);
        track.onunmute = () => {
          if (call === c) listen(c);
        };
      }
    };
    draw();
    return c;
  }
  async function receive(m: Call) {
    if (!("id" in m)) {
      supported = true;
      if (m.event === "hello") send({ type: "call", event: "ack" });
      draw();
      return;
    }
    if (!supported) return;
    if (m.event === "ring") {
      if (call?.state === "outgoing" && !host) end("", false);
      if (!call) ring(m.id, "incoming");
      return;
    }
    let c = call;
    if (!c || c.id !== m.id) return;
    if (m.event === "end")
      return end(
        c.state === "outgoing"
          ? t("Call declined or cancelled.", "Звонок отклонён или отменён.")
          : "",
        false,
      );
    try {
      if (m.event === "accept" && c.state === "outgoing") {
        c = connect(c.id);
        for (const kind of kinds)
          c.pc.addTransceiver(kind, { direction: "sendrecv" });
        await c.pc.setLocalDescription();
        if (c === call && c.pc.localDescription)
          send({
            type: "call",
            event: "offer",
            id: c.id,
            sdp: c.pc.localDescription.sdp,
          });
      } else if (!("pc" in c)) return;
      else if (m.event === "ice") {
        if (c.pc.remoteDescription) await c.pc.addIceCandidate(m.candidate);
        else if (c.pending.length < 64) c.pending.push(m.candidate);
      } else if (
        c.state === "connecting" &&
        !c.pc.remoteDescription &&
        (m.event === "offer" || m.event === "answer")
      ) {
        const pc = c.pc;
        if (
          (pc.signalingState === "have-local-offer") !==
          (m.event === "answer")
        )
          return;
        await pc.setRemoteDescription({ type: m.event, sdp: m.sdp });
        if (c !== call) return;
        if (m.event === "offer") {
          for (const t of pc.getTransceivers()) t.direction = "sendrecv";
          await pc.setLocalDescription();
          if (c !== call) return;
          if (pc.localDescription)
            send({
              type: "call",
              event: "answer",
              id: c.id,
              sdp: pc.localDescription.sdp,
            });
        }
        for (const candidate of c.pending.splice(0))
          await pc.addIceCandidate(candidate);
      } else if (m.event === "device") {
        c.remote[m.kind] = m.on;
        if (m.kind === "audio" && m.on) listen(c);
        draw();
      }
    } catch {
      if (call === c) {
        record("negotiation failed");
        end(
          t(
            "Could not connect the call. Try again.",
            "Не удалось дозвониться. Повторите.",
          ),
        );
      }
    }
  }
  async function toggle(kind: Device) {
    const c = call;
    if (c?.state !== "live" || c.busy[kind]) return;
    c.busy[kind] = true;
    error("");
    draw();
    const sender = c.pc
      .getTransceivers()
      .find((t) => t.receiver.track.kind === kind)?.sender;
    const name = kind === "audio" ? "Microphone" : "Camera";
    const unavailable = t(
      `${name} unavailable. Check your device and try again.`,
      "Устройство недоступно. Проверьте его и повторите.",
    );
    let track: MediaStreamTrack | undefined;
    try {
      if (!sender) throw Error("No sender");
      if (c.tracks[kind]) {
        c.tracks[kind].stop();
        delete c.tracks[kind];
        if (kind === "video") self.srcObject = null;
        record(`${kind} off`);
        send({ type: "call", event: "device", id: c.id, kind, on: false });
        await sender.replaceTrack(null);
      } else {
        const device = kind === "audio" ? "microphone" : "camera";
        const permission = await navigator.permissions
          .query({ name: device })
          .catch(() => null);
        if (call !== c) return;
        if (permission?.state === "prompt") {
          record("permission needed");
          // Chrome may suppress the first prompt inside the side panel.
          // Request just this device in a visible extension page, keeping the
          // one-time grant alive until the user explicitly enables the track.
          const url = chrome.runtime.getURL("access.html") + "#" + kind;
          const existing = (
            await chrome.tabs.query({ currentWindow: true })
          ).find((tab) => tab.url === url);
          if (call !== c) return;
          if (existing?.id !== undefined) {
            await chrome.tabs.update(existing.id, { active: true });
            await chrome.tabs.reload(existing.id);
          } else await chrome.tabs.create({ url });
          if (call === c)
            error(
              t(
                "Allow access in the new tab, then press the device button again.",
                "Разрешите доступ в новой вкладке и снова нажмите кнопку устройства.",
              ),
            );
          return;
        }
        const initialQuality = lowData;
        const result = await Effect.runPromise(
          Effect.result(acquire(kind, initialQuality)),
        );
        if (Result.isFailure(result)) {
          record(
            `${kind} ${result.failure.blocked ? "blocked" : "unavailable"}`,
          );
          if (call === c)
            error(
              result.failure.blocked
                ? t(
                    `${name} blocked. Set up access in a new tab, then retry here.`,
                    "Нет доступа. Настройте разрешения в новой вкладке и повторите.",
                  )
                : unavailable,
              result.failure.blocked,
            );
          return;
        }
        const stream = result.success;
        [track] = stream.getTracks();
        if (!track) throw Error("Missing track");
        if (call !== c) return track.stop();
        if (requested === kind) requested = undefined;
        c.tracks[kind] = track;
        await sender.replaceTrack(track);
        if (call !== c) return track.stop();
        if (track.readyState === "ended") throw Error();
        track.onended = () => {
          if (call === c && c.tracks[kind] === track) toggle(kind);
        };
        if (kind === "video") {
          self.srcObject = stream;
          if (initialQuality !== lowData)
            await track.applyConstraints(cameraConstraints(lowData));
          await tuneCamera(sender, lowData).catch(() => {
            if (call === c)
              error(
                t(
                  "Couldn’t set the camera bitrate.",
                  "Не удалось задать битрейт камеры.",
                ),
              );
          });
          if (call !== c) return;
          if (track.readyState !== "live") throw Error("Device stopped");
        }
        record(`${kind} on`);
        send({ type: "call", event: "device", id: c.id, kind, on: true });
      }
    } catch {
      record(`${kind} unavailable`);
      track?.stop();
      delete c.tracks[kind];
      if (call === c) error(unavailable);
    } finally {
      c.busy[kind] = false;
      if (call === c) draw();
    }
  }
  function dial(kind: Device) {
    if (!supported || call) return;
    requested = kind;
    const id = crypto.randomUUID();
    ring(id, "outgoing");
    send({ type: "call", event: "ring", id });
  }
  $("answer").onclick = () => {
    if (call?.state === "incoming") {
      const { id } = call;
      connect(id);
      send({ type: "call", event: "accept", id });
    }
  };
  $("decline").onclick = $("endCall").onclick = () => end();
  $("hear").onclick = () => {
    if (call?.state === "live") void listen(call);
  };
  for (const kind of kinds)
    devices[kind].onclick = () => (call ? toggle(kind) : dial(kind));
  window.addEventListener("pagehide", () => end("", false), { once: true });
  send({ type: "call", event: "hello" });
  return {
    draw,
    setLowData(enabled: boolean) {
      lowData = enabled;
      qualityUpdate = qualityUpdate.then(updateQuality);
    },
    sample() {
      if (call?.state === "live") void networkStats(call.pc).catch(() => {});
    },
    receive,
    close() {
      supported = false;
      end("", false);
      draw();
    },
  };
}
