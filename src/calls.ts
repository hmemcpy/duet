import { element as $, field } from "./dom";
import type { Call, Device } from "./protocol";
import { Effect, Result } from "effect";
import { acquire } from "./device";
import { t } from "./language";
import { observe, record } from "./diagnostics";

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
  let collapsed = false;
  $("collapse").onclick = () => {
    collapsed = !collapsed;
    draw();
  };
  function draw() {
    const state = call?.state || "idle";
    $("call").hidden =
      !supported || (state === "idle" && $("callError").hidden);
    $("dial").hidden = !supported || state !== "idle";
    $("answer").hidden = $("decline").hidden = state !== "incoming";
    $("endCall").hidden = state === "idle" || state === "incoming";
    $("endCall").textContent =
      state === "outgoing" ? t("Cancel", "Отмена") : t("End call", "Завершить");
    $("devices").hidden = state !== "live";
    $("callState").textContent = {
      idle: "",
      incoming: t(`${peerName()} is calling`, `${peerName()} звонит`),
      outgoing: t(`Calling ${peerName()}…`, `Вызов: ${peerName()}…`),
      connecting: t("Connecting call…", "Соединение…"),
      live: "",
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
      button.disabled = !!active?.busy[kind];
      button.textContent = `${kind === "audio" ? t("Mic", "Микрофон") : t("Camera", "Камера")} ${button.disabled ? "…" : flag(on)}`;
      button.setAttribute("aria-pressed", String(on));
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
        draw();
      } else if (
        ["failed", "disconnected", "closed"].includes(pc.connectionState)
      )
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
        const result = await Effect.runPromise(Effect.result(acquire(kind)));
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
        c.tracks[kind] = track;
        await sender.replaceTrack(track);
        if (call !== c) return track.stop();
        if (track.readyState === "ended") throw Error();
        track.onended = () => {
          if (call === c && c.tracks[kind] === track) toggle(kind);
        };
        if (kind === "video") self.srcObject = stream;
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
  $("dial").onclick = () => {
    const id = crypto.randomUUID();
    ring(id, "outgoing");
    send({ type: "call", event: "ring", id });
  };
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
  for (const kind of kinds) devices[kind].onclick = () => toggle(kind);
  window.addEventListener("pagehide", () => end("", false), { once: true });
  send({ type: "call", event: "hello" });
  return {
    draw,
    receive,
    close() {
      supported = false;
      end("", false);
      draw();
    },
  };
}
