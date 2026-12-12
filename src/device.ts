import { Effect, Schema } from "effect";
import type { Device } from "./protocol";

class DeviceError extends Schema.TaggedError<DeviceError>()("DeviceError", {
  blocked: Schema.Boolean,
}) {}
export const acquire = (kind: Device) =>
  Effect.tryPromise({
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
