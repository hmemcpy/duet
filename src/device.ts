import { Effect, Schema } from "effect";
import type { Device } from "./protocol";

class DeviceError extends Schema.TaggedError<DeviceError>()("DeviceError", {
  blocked: Schema.Boolean,
}) {}
export const acquire = Effect.fn("Device.acquire")(function* (kind: Device) {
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
                width: { ideal: 640 },
                height: { ideal: 360 },
                frameRate: { ideal: 20 },
              },
            },
      ),
    catch: (e) =>
      new DeviceError({
        blocked: e instanceof DOMException && e.name === "NotAllowedError",
      }),
  });
});
