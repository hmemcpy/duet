type EventName =
  | "panel opened"
  | "host started"
  | "guest started"
  | "code generated"
  | "generation failed"
  | "QR unreadable"
  | "invalid code"
  | "remote description rejected"
  | "remote description accepted"
  | "connection lost"
  | "no tab"
  | "no document"
  | "probe failed"
  | "permission needed"
  | "permission granted"
  | "permission denied"
  | "permission failed"
  | "no video"
  | "attach failed"
  | "player attached"
  | "player detached"
  | "autoplay blocked"
  | "partner ready"
  | "partner not ready"
  | "incoming"
  | "outgoing"
  | "call ended"
  | "ring timeout"
  | "connection timeout"
  | "negotiation failed"
  | "audio playback blocked"
  | "latency ms"
  | "drift ms"
  | `${"audio" | "video"} ${"blocked" | "unavailable" | "on" | "off"}`
  | `${"control" | "chat"} ${"open" | "close" | "error"}`
  | `${"sync" | "call"} ${`connection ${RTCPeerConnectionState}` | `ICE ${RTCIceConnectionState}` | `gathering ${RTCIceGatheringState}` | `signaling ${RTCSignalingState}` | `candidate ${RTCIceCandidateType}` | "ICE error"}`;

// Never accept arbitrary strings, browser errors or peer payloads.
const entries: string[] = [];
export function record(event: EventName, value?: number) {
  entries.push(
    `${new Date().toISOString()}  ${event}${value === undefined ? "" : `: ${value}`}`,
  );
  if (entries.length > 500) entries.shift();
}

export function observe(pc: RTCPeerConnection, role: "sync" | "call") {
  pc.addEventListener("connectionstatechange", () =>
    record(`${role} connection ${pc.connectionState}`),
  );
  pc.addEventListener("iceconnectionstatechange", () =>
    record(`${role} ICE ${pc.iceConnectionState}`),
  );
  pc.addEventListener("icegatheringstatechange", () =>
    record(`${role} gathering ${pc.iceGatheringState}`),
  );
  pc.addEventListener("signalingstatechange", () =>
    record(`${role} signaling ${pc.signalingState}`),
  );
  pc.addEventListener("icecandidate", ({ candidate }) => {
    if (candidate?.type) record(`${role} candidate ${candidate.type}`);
  });
  pc.addEventListener("icecandidateerror", (e) =>
    record(`${role} ICE error`, e.errorCode),
  );
}

export function downloadLog() {
  const stamp = new Date().toISOString().replaceAll(":", "-");
  const file = new Blob(
    [
      `Duet ${chrome.runtime.getManifest().version} | Connection log (UTC)\n`,
      entries.join("\n"),
      "\n",
    ],
    { type: "text/plain" },
  );
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = `duet-log-${stamp}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
