import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { cameraConstraints } from "../src/device";

test("camera bandwidth controls apply to a negotiated Chrome sender without opening a device", async (t) => {
  const browser = await chromium.launch(
    process.env.CHROME ? { executablePath: process.env.CHROME } : {},
  );
  t.after(() => browser.close());
  const page = await browser.newPage();
  const bundle = await build({
    entryPoints: ["src/device.ts"],
    bundle: true,
    conditions: ["production"],
    format: "iife",
    globalName: "DuetDevice",
    write: false,
  });
  const file = bundle.outputFiles[0];
  assert.ok(file);
  await page.addScriptTag({ content: file.text });
  const settings = await page.evaluate(async () => {
    const a = new RTCPeerConnection();
    const b = new RTCPeerConnection();
    try {
      const { sender } = a.addTransceiver("video", { direction: "sendonly" });
      await a.setLocalDescription();
      if (!a.localDescription) throw Error("Missing offer");
      await b.setRemoteDescription(a.localDescription);
      await b.setLocalDescription();
      if (!b.localDescription) throw Error("Missing answer");
      await a.setRemoteDescription(b.localDescription);
      const results = [];
      for (const low of [false, true, false]) {
        await DuetDevice.tuneCamera(sender, low);
        const encoding = sender.getParameters().encodings[0];
        results.push([encoding?.maxBitrate, encoding?.maxFramerate]);
      }
      return results;
    } finally {
      a.close();
      b.close();
    }
  });
  assert.deepEqual(settings, [
    [800000, 20],
    [180000, 12],
    [800000, 20],
  ]);
  assert.deepEqual(cameraConstraints(true), {
    width: { ideal: 320 },
    height: { ideal: 180 },
    frameRate: { ideal: 12, max: 12 },
  });
});
declare const DuetDevice: typeof import("../src/device");
