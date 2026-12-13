type EventName =
  | "session duration s"
  | "reconnected"
  | "reconnecting"
  | "local buffering"
  | "remote buffering"
  | "call jitter ms"
  | "call packets lost"
  | "outgoing capacity kbps"
  | "call round trip ms"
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
// One transaction per event, shared by the panel and settings across windows.
const session = crypto.randomUUID().slice(0, 8);
const day = 86400000;
const database = new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open("duet-diagnostics", 1);
  request.onupgradeneeded = () => request.result.createObjectStore("events");
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
async function transaction(run: (store: IDBObjectStore) => void) {
  const db = await database;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction("events", "readwrite");
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore("events");
    store.delete(IDBKeyRange.upperBound([Date.now() - day, []]));
    run(store);
  });
}
let sequence = 0;
export function record(event: EventName, value?: number) {
  void persist(event, value);
}
export function persist(event: EventName, value?: number) {
  const at = Date.now(),
    index = sequence++;
  const line =
    new Date(at).toISOString() +
    "  [" +
    session +
    "] " +
    event +
    (value === undefined ? "" : ": " + value);
  return transaction((store) => {
    store.put(line, [at, session, index]);
    const count = store.count();
    count.onsuccess = () => {
      if (count.result <= 5000) return;
      const first = store.openKeyCursor();
      first.onsuccess = () => {
        if (first.result) store.delete(first.result.primaryKey);
      };
    };
  }).catch(() => {
    /* Logging must never interrupt a call. */
  });
}
export const clearLog = () => transaction((store) => store.clear());
export async function networkStats(pc: RTCPeerConnection) {
  const stats = await pc.getStats();
  stats.forEach((s: unknown) => {
    if (!s || typeof s !== "object" || !("type" in s)) return;
    if (s.type === "inbound-rtp") {
      if ("jitter" in s && typeof s.jitter === "number")
        record("call jitter ms", Math.round(s.jitter * 1000));
      if ("packetsLost" in s && typeof s.packetsLost === "number")
        record("call packets lost", s.packetsLost);
    }
    if (
      s.type === "candidate-pair" &&
      "nominated" in s &&
      s.nominated === true
    ) {
      if (
        "availableOutgoingBitrate" in s &&
        typeof s.availableOutgoingBitrate === "number"
      )
        record(
          "outgoing capacity kbps",
          Math.round(s.availableOutgoingBitrate / 1000),
        );
      if (
        "currentRoundTripTime" in s &&
        typeof s.currentRoundTripTime === "number"
      )
        record("call round trip ms", Math.round(s.currentRoundTripTime * 1000));
    }
  });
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

export async function downloadLog() {
  const entries: string[] = [];
  await transaction((store) => {
    const request = store.getAll();
    request.onsuccess = () => {
      for (const entry of request.result)
        if (typeof entry === "string") entries.push(entry);
    };
  });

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
