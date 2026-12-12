import { Effect, Result } from "effect";
import { acquire } from "./device";
import { element, field } from "./dom";

for (const kind of ["audio", "video"] as const) {
  const button = field(kind, HTMLButtonElement);
  const status = element(`${kind}Status`);
  const device = kind === "audio" ? "microphone" : "camera";
  const settings = element(`${kind}Settings`);
  settings.onclick = () =>
    chrome.tabs.create({ url: `chrome://settings/content/${device}` });
  button.onclick = async () => {
    button.disabled = true;
    settings.hidden = true;
    status.textContent = "Choose Allow if Chrome asks.";
    const result = await Effect.runPromise(Effect.result(acquire(kind)));
    if (Result.isSuccess(result)) {
      for (const track of result.success.getTracks()) track.stop();
      status.textContent = "Test passed. Capture stopped.";
    } else if (result.failure.blocked) {
      status.textContent = `Access blocked. Remove Duet from Chrome’s blocked list if it appears there. In your system privacy settings, allow Chrome to use the ${device}. Then retry.`;
      settings.hidden = false;
    } else {
      status.textContent = `No usable ${device}. Check your device and close any other app using it, then retry.`;
    }
    button.disabled = false;
  };
}
