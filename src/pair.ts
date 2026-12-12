import QRCode from "qrcode-generator";
import jsQR from "jsqr";
import { Effect, Schema as S } from "effect";
import { context2d } from "./dom";

export async function localCode(peer: RTCPeerConnection) {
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
  const compressed = new Blob([sdp])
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
      return text;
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
