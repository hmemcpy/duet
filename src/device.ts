import { Effect, Schema } from "effect";
import type { Device } from "./protocol";

class DeviceError extends Schema.TaggedError<DeviceError>()("DeviceError", {
  blocked: Schema.Boolean,
}) {}
export const acquire = Effect.fn("Device.acquire")(function* (
  kind: Device,
  low = false,
) {
  // Chrome may report NotFoundError before checking a denied permission.
  const permission = yield* Effect.tryPromise(() =>
    navigator.permissions.query({
      name: kind === "audio" ? "microphone" : "camera",
    }),
  ).pipe(Effect.option);
  if (permission._tag === "Some" && permission.value.state === "denied")
    return yield* new DeviceError({ blocked: true });
  return yield* Effect.tryPromise({
    try: () =>
      navigator.mediaDevices.getUserMedia(
        kind === "audio"
          ? { audio: { echoCancellation: true, noiseSuppression: true } }
          : {
              video: {
                ...cameraConstraints(low),
              },
            },
      ),
    catch: (e) =>
      new DeviceError({
        blocked: e instanceof DOMException && e.name === "NotAllowedError",
      }),
  });
});

export function cameraConstraints(low: boolean): MediaTrackConstraints {
  return {
    width: { ideal: low ? 320 : 640 },
    height: { ideal: low ? 180 : 360 },
    frameRate: { ideal: low ? 12 : 20, max: low ? 12 : 24 },
  };
}
export async function tuneCamera(sender: RTCRtpSender, low: boolean) {
  const options = sender.getParameters();
  for (const encoding of options.encodings) {
    encoding.maxBitrate = low ? 180000 : 800000;
    encoding.maxFramerate = low ? 12 : 20;
  }
  await sender.setParameters(options);
}
