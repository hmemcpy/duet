import QRCode from "qrcode-generator";
import jsQR from "jsqr";
import { Effect, Schema as S } from "effect";
import { context2d } from "./dom";

// Stable df1 wire dictionary. Unknown SDP lines pass through unchanged.
const prefixes = [
  "v=0",
  "o=- ",
  "s=-",
  "t=0 0",
  "a=group:BUNDLE 0",
  "a=extmap-allow-mixed",
  "a=msid-semantic: WMS",
  "m=application 9 UDP/DTLS/SCTP webrtc-datachannel",
  "c=IN IP4 ",
  "a=candidate:",
  "a=ice-ufrag:",
  "a=ice-pwd:",
  "a=ice-options:trickle",
  "a=fingerprint:sha-256 ",
  "a=setup:actpass",
  "a=setup:active",
  "a=mid:0",
  "a=sctp-port:5000",
  "a=max-message-size:262144",
  "m=application ",
];
export function pack(sdp: string) {
  return sdp
    .split("\r\n")
    .map((line) => {
      const index = prefixes.findIndex((prefix) => line.startsWith(prefix));
      const prefix = prefixes[index];
      return prefix === undefined
        ? line
        : `${index}:${line.slice(prefix.length)}`;
    })
    .join("\r\n");
}
function unpack(data: string) {
  const sdp = data.replace(/^(\d+):/gm, (_, index: string) => {
    const prefix = prefixes[Number(index)];
    if (prefix === undefined) throw new InvalidCode();
    return prefix;
  });
  if (sdp.length > 32000) throw new InvalidCode();
  return sdp;
}

export async function localCode(peer: RTCPeerConnection, compact = false) {
  await peer.setLocalDescription();
  // Manual signaling must include candidates in the same message as the SDP.
  if (peer.iceGatheringState !== "complete")
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        peer.onicegatheringstatechange = null;
        resolve();
      };
      const timer = setTimeout(done, 6500);
      peer.onicegatheringstatechange = () => {
        if (peer.iceGatheringState === "complete") done();
      };
    });
  if (!peer.localDescription) throw Error("Missing connection details");
  const { type, sdp } = peer.localDescription;
  if (!sdp.includes("a=candidate:"))
    throw Error(
      "No network route found. Check WebRTC settings and start over.",
    );
  const compressed = new Blob([compact ? pack(sdp) : sdp])
    .stream()
    .pipeThrough(new CompressionStream("deflate"));
  const data = new Uint8Array(await new Response(compressed).arrayBuffer());
  return `duet1:${type}:${btoa(String.fromCharCode(...data))}`;
}

class InvalidCode extends S.TaggedError<InvalidCode>()("InvalidCode", {}) {}
const DataOnly = S.String.check(
  S.isPattern(/^m=application /m),
  S.makeFilter((s) => !/^m=(?!application )/m.test(s)),
).pipe(S.brand("DataOnlySDP"));
export const readCode = Effect.fn("Pair.readCode")(function* (
  input: unknown,
  type: "offer" | "answer",
  compact = false,
) {
  const prefix = `duet1:${type}:`;
  const code = yield* S.decodeUnknownEffect(
    S.String.check(S.isMaxLength(16000), S.isStartingWith(prefix)),
  )(input);
  const raw = yield* Effect.tryPromise({
    try: async () => {
      const data = Uint8Array.from(atob(code.slice(prefix.length)), (c) =>
        c.charCodeAt(0),
      );
      const stream = new Blob([data])
        .stream()
        .pipeThrough(new DecompressionStream("deflate"))
        .pipeThrough(new TextDecoderStream("utf-8", { fatal: true }));
      let text = "";
      for await (const chunk of stream) {
        text += chunk;
        if (text.length > 32000) throw new InvalidCode();
      }
      return compact ? unpack(text) : text;
    },
    catch: () => new InvalidCode(),
  });
  const sdp = yield* S.decodeUnknownEffect(DataOnly)(raw);
  return { type, sdp };
});

export function qrImage(code: string) {
  if (code.length > 2331) return null;
  const qr = QRCode(0, "M");
  qr.addData(code);
  qr.make();
  const canvas = document.createElement("canvas");
  const n = qr.getModuleCount();
  canvas.width = canvas.height = (n + 8) * 8;
  const ctx = context2d(canvas);
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "black";
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      if (qr.isDark(y, x)) ctx.fillRect((x + 4) * 8, (y + 4) * 8, 8, 8);
  return canvas.toDataURL();
}

export async function scan(file: File) {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const w = (canvas.width = image.width * scale),
    h = (canvas.height = image.height * scale);
  const ctx = context2d(canvas);
  ctx.drawImage(image, 0, 0, w, h);
  image.close();
  return jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data;
}
