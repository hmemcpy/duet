import { test } from "node:test";
import jsQR from "jsqr";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, type Page } from "playwright-core";

test("two independent Chrome profiles pair by QR, sync real video and exchange a still", async (t) => {
  const video = execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=12",
      "-t",
      "25",
      "-c:v",
      "libvpx",
      "-deadline",
      "realtime",
      "-f",
      "webm",
      "pipe:1",
    ],
    { maxBuffer: 5000000 },
  );
  async function viewer(timezoneId: string) {
    const context = await chromium.launchPersistentContext("", {
      ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
      timezoneId,
      deviceScaleFactor: 2,
      ignoreDefaultArgs: ["--disable-extensions"],
      args: [
        "--enable-unsafe-extension-debugging",
        "--use-fake-device-for-media-stream",
      ],
    });
    t.after(() => context.close());
    context.setDefaultTimeout(12000);
    context.on("weberror", (e) => console.error(e.error()));
    const page = context.pages()[0];
    assert.ok(page);
    await page.route("https://duet.test/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<video muted controls src="data:video/webm;base64,${video.toString("base64")}"></video>`,
      }),
    );
    await page.goto("https://duet.test/");
    await page.waitForFunction(
      () => (document.querySelector("video")?.readyState ?? 0) >= 2,
    );
    const browser = context.browser();
    assert.ok(browser);
    const cdp = await browser.newBrowserCDPSession();
    const { id } = await cdp.send("Extensions.loadUnpacked", {
      path: resolve("extension"),
    });
    const [target] = (
      await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] })
    ).targetInfos;
    assert.ok(target);
    const { targetId } = target;
    await cdp.send("Extensions.triggerAction", { id, targetId });
    // Headless Chrome doesn't expose native side panels as Playwright pages.
    const panel = await context.newPage();
    await panel.setViewportSize({ width: 370, height: 760 });
    await panel.goto(`chrome-extension://${id}/panel.html`);
    await page.bringToFront();
    const permission = (
      name: "microphone" | "camera",
      setting: "denied" | "granted",
    ) =>
      cdp.send("Browser.setPermission", {
        permission: { name },
        setting,
        origin: `chrome-extension://${id}`,
      });
    return { page, panel, permission };
  }
  const [a, b] = await Promise.all([
    viewer("Asia/Jerusalem"),
    viewer("Europe/Moscow"),
  ]);
  const screenshot = async (p: Page, name: string) => {
    if (process.env.CAPTURES)
      await p.screenshot({
        path: resolve(process.env.CAPTURES, name + ".png"),
      });
  };
  await screenshot(a.panel, "home");
  await a.panel.click("#create");
  await b.panel.click("#join");
  await a.panel.waitForSelector("#copy");
  await screenshot(a.panel, "invite-step");
  async function exportLog(panel: Page) {
    const download = panel.waitForEvent("download");
    await panel.click("#exportLog");
    const file = await download;
    assert.match(file.suggestedFilename(), /^duet-log-.*\.txt$/);
    const text = await readFile(await file.path(), "utf8");
    assert.doesNotMatch(
      text,
      /private-marker|duet1:|duet\.test|https?:|a=candidate:|\b(?:\d{1,3}\.){3}\d{1,3}\b|Did you see|Right here|data:image/,
    );
    return text;
  }
  await b.panel.fill("#code", "private-marker");
  await b.panel.click("#accept");
  await b.panel.waitForSelector("#notice");
  assert.match(await exportLog(b.panel), /guest started[\s\S]*invalid code/);
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    await from.panel.click("#qrDetails summary");
    await from.panel.waitForSelector("#qr");
    const png = await from.panel.getAttribute("#qr", "src");
    const payload = png?.split(",")[1];
    assert.ok(payload);
    await to.panel.setInputFiles("#file", {
      name: "code.png",
      mimeType: "image/png",
      buffer: Buffer.from(payload, "base64"),
    });
    await to.panel.waitForFunction(() =>
      document
        .querySelector<HTMLTextAreaElement>("#code")
        ?.value.startsWith("duet1:"),
    );
    t.diagnostic(
      `First exchange: ${(await to.panel.inputValue("#code")).length} characters`,
    );
    await to.panel.click("#accept");
  }
  for (const { panel } of [a, b]) {
    await panel.waitForSelector("#room");
    await panel.waitForFunction(
      () => document.querySelector("#sync")?.textContent === "Paused",
    );
  }
  for (const [user, name] of [
    [a, "Sam"],
    [b, "Alex"],
  ] as const) {
    await user.panel.click("#addFriend");
    await user.panel.fill("#friendName", name);
    if (user === a) await screenshot(user.panel, "add-friend");
    await user.panel.press("#friendName", "Enter");
    if (user === a) {
      await b.panel.getByText("Add back as a friend").waitFor();
      assert.equal(await user.panel.evaluate(() => localStorage.length), 0);
    }
  }
  await a.panel.getByText("Friends · Sam").waitFor();
  await b.panel.getByText("Friends · Alex").waitFor();
  await a.panel.check("#history");
  await a.page.evaluate(() => document.querySelector("video")?.play());
  await b.page.waitForFunction(
    () => (document.querySelector("video")?.currentTime ?? 0) > 1.4,
  );
  await b.page.evaluate(() => {
    const v = document.querySelector("video");
    if (!v) throw Error("Missing video");
    v.volume = 0.25;
    v.pause();
    v.currentTime = 12;
  });
  await a.page.waitForFunction(() => {
    const v = document.querySelector("video");
    return v?.paused && Math.abs(v.currentTime - 12) < 0.1;
  });
  assert.equal(
    await a.page.evaluate(() => document.querySelector("video")?.volume),
    1,
  );
  await b.panel.fill("#message", "Did you see that?");
  await b.panel.press("#message", "Enter");
  await a.panel.getByText("Did you see that?").waitFor();
  await a.panel.click("#capture");
  await a.panel.waitForSelector("#scrub");
  await a.panel.locator("#scrub").press("Home");
  await a.panel.waitForFunction(() =>
    document.querySelector("#stamp")?.textContent?.startsWith("0:0"),
  );
  const rect = await a.panel.locator("#frame").boundingBox();
  assert.ok(rect);
  await a.panel.mouse.move(rect.x + 10, rect.y + 10);
  await a.panel.mouse.down();
  await a.panel.mouse.move(rect.x + 80, rect.y + 50, { steps: 12 });
  await a.panel.mouse.up();
  async function downloadImage(
    panel: Page,
    selector: string,
    expected: string,
  ) {
    const pending = panel.waitForEvent("download");
    await panel.click(selector);
    const download = await pending;
    const mime = expected.startsWith("data:image/png;") ? "png" : "jpg";
    assert.ok(download.suggestedFilename().endsWith(`.${mime}`));
    assert.equal(
      (await readFile(await download.path())).toString("base64"),
      expected.split(",")[1],
    );
  }
  await screenshot(a.panel, "save-preview");
  const drawn = await a.panel
    .locator("#frame")
    .evaluate((node) =>
      node instanceof HTMLCanvasElement ? node.toDataURL() : "",
    );
  assert.match(drawn, /^data:image\/png;base64,/);
  await downloadImage(a.panel, "#saveFrame", drawn);
  assert.ok(await a.panel.isVisible("#preview"));
  assert.equal(await b.panel.locator("article img").count(), 0);
  await a.panel.fill("#message", "Right here!");
  await a.panel.click("#quickSend");
  const instant = b.panel.locator("article:not(.mine)").first();
  await instant.locator("img").waitFor();
  assert.equal(
    await instant.locator("small button[title]").textContent(),
    "0:12",
  );
  assert.ok(!(await instant.innerText()).includes("Right here!"));
  assert.equal(await a.panel.inputValue("#message"), "Right here!");
  assert.equal(
    await a.panel
      .locator("#frame")
      .evaluate(
        (node) => node instanceof HTMLCanvasElement && node.toDataURL(),
      ),
    drawn,
  );
  await screenshot(b.panel, "instant");
  await a.panel.press("#message", "Enter");
  await b.panel.getByText("Right here!").waitFor();
  await b.panel.waitForFunction(() => {
    const img = document.querySelector("article:last-child img");
    return img instanceof HTMLImageElement && img.naturalWidth > 0;
  });
  await screenshot(b.panel, "chat");
  const shared = await b.panel.getAttribute("article:last-child img", "src");
  assert.equal(await b.panel.locator("article img").count(), 2);
  assert.ok(shared?.startsWith("data:image/jpeg;base64,") && shared);
  for (const { panel } of [a, b]) {
    await panel.hover("article:last-child img");
    await downloadImage(
      panel,
      'article:last-child button:text("Save")',
      shared,
    );
  }
  await b.panel.click("article:last-child img", { button: "right" });
  await b.panel.mouse.move(1, 1);
  await screenshot(b.panel, "toolbar");
  await b.panel.click('article:last-child button:text("Draw")');
  await b.panel.waitForSelector("#preview");
  await b.panel.click("#discard");
  await b.panel.hover("article:last-child img");
  await b.panel.click('article:last-child button:text("Delete")');
  assert.equal(await b.panel.locator("article img").count(), 1);
  assert.equal(await a.panel.locator("article img").count(), 2);
  await b.panel.click("article:last-child small button[title]");
  await a.page.waitForFunction(
    () => (document.querySelector("video")?.currentTime ?? Infinity) < 2,
  );
  await a.panel.click("#dial");
  await b.panel.waitForSelector("#answer");
  await screenshot(b.panel, "incoming");
  await b.panel.click("#decline");
  await a.panel.waitForSelector("#dial");
  await b.panel.click("#dial");
  await a.panel.click("#answer");
  for (const { panel } of [a, b]) {
    await panel.waitForSelector("#devices");
    assert.equal(await panel.getAttribute("#mic", "aria-pressed"), "false");
    assert.equal(await panel.getAttribute("#cam", "aria-pressed"), "false");
  }
  await b.panel.bringToFront();
  for (const [device, button] of [
    ["microphone", "#mic"],
    ["camera", "#cam"],
  ] as const) {
    await b.permission(device, "denied");
    await b.panel.click(button);
    await b.panel.waitForSelector("#callError");
    assert.ok(
      (await b.panel.textContent("#callError"))
        ?.toLowerCase()
        .includes(`${device} blocked`),
    );
    assert.equal(await b.panel.getAttribute(button, "aria-pressed"), "false");
  }
  assert.ok(
    await b.panel.isVisible("#fixAccess"),
    "Device access recovery is missing",
  );
  await screenshot(b.panel, "blocked");
  const tab = b.panel.context().waitForEvent("page");
  await b.panel.click("#fixAccess");
  const setup = await tab;
  await setup.waitForURL("**/access.html");
  await setup.setViewportSize({ width: 480, height: 720 });
  await setup.waitForSelector("#audio");
  await screenshot(setup, "access");
  for (const kind of ["audio", "video"]) {
    await setup.click(`#${kind}`);
    await setup.waitForSelector(`#${kind}Settings`);
  }
  await screenshot(setup, "denied");
  for (const [kind, name, button] of [
    ["audio", "microphone", "#mic"],
    ["video", "camera", "#cam"],
  ] as const) {
    await b.permission(name, "granted");
    await setup.click(`#${kind}`);
    await setup
      .locator(`#${kind}Status`)
      .getByText("Test passed.", { exact: false })
      .waitFor();
    assert.equal(await b.panel.getAttribute(button, "aria-pressed"), "false");
  }
  await screenshot(setup, "allowed");
  await setup.close();
  for (const { panel, permission } of [a, b]) {
    await permission("microphone", "granted");
    await permission("camera", "granted");
    await panel.bringToFront();
    await panel.click("#mic");
    await panel.click("#cam");
  }
  for (const { panel } of [a, b])
    await panel.waitForFunction(() => {
      const v = document.getElementById("partner"),
        audio = document.querySelector("audio");
      return (
        v instanceof HTMLVideoElement &&
        v.videoWidth > 0 &&
        v.currentTime > 0 &&
        audio &&
        audio.currentTime > 0
      );
    });
  await screenshot(b.panel, "video");
  await b.panel.click("#cam");
  await a.panel.waitForSelector("#partner", { state: "hidden" });
  await b.panel.click("#endCall");
  await a.panel.waitForSelector("#dial");
  for (const { panel } of [a, b])
    assert.equal(
      await panel.evaluate(() =>
        Array.from(document.querySelectorAll("video,audio")).every(
          (v) => v instanceof HTMLMediaElement && v.srcObject === null,
        ),
      ),
      true,
    );
  await b.panel.click("#play");
  await a.page.waitForFunction(
    () => document.querySelector("video")?.paused === false,
  );
  const log = await exportLog(b.panel);
  for (const event of [
    "remote description accepted",
    "control open",
    "player attached",
    "call connection connected",
    "audio on",
    "video on",
    "video off",
    "call ended",
  ])
    assert.ok(log.includes(event), event);
  await b.panel.click("#leave");
  await a.page.waitForFunction(() => document.querySelector("video")?.paused);
  await a.panel.getByText("Disconnected", { exact: true }).waitFor();
  assert.match(await exportLog(a.panel), /connection lost/);
  await a.panel.click("#leave");
  await a.panel.getByText("Sam", { exact: true }).waitFor();
  await b.panel.getByText("Alex", { exact: true }).waitFor();
  await screenshot(b.panel, "friends");
  await b.panel.getByText("Invite", { exact: true }).click();
  for (const [from, to, selector] of [
    [b, a, "#returnCode"],
    [a, b, "#code"],
  ] as const) {
    await from.panel.waitForSelector("#copy");
    await screenshot(
      from.panel,
      selector === "#code" ? "friend-reply" : "friend-invite",
    );
    const { pixels, size } = await from.panel.evaluate(async () => {
      const img = document.querySelector<HTMLImageElement>("#qr");
      if (!img) throw Error();
      await img.decode();
      const c = document.createElement("canvas");
      const size = (c.width = c.height = img.naturalWidth / 2);
      const ctx = c.getContext("2d");
      if (!ctx) throw Error();
      ctx.drawImage(img, 0, 0, size, size);
      return {
        size,
        pixels: Array.from(ctx.getImageData(0, 0, size, size).data),
      };
    });
    const token = jsQR(new Uint8ClampedArray(pixels), size, size)?.data;
    assert.ok(token && token.startsWith("df1:"));
    t.diagnostic(`Friend exchange: ${token.length} characters`);
    await to.panel.locator(selector).evaluate((node, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", text);
      node.dispatchEvent(
        new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData,
        }),
      );
    }, token);
  }
  await a.panel.getByText("Watching with Sam").waitFor();
  await b.panel.getByText("Watching with Alex").waitFor();
  await a.panel.fill("#message", "Hello again");
  await a.panel.press("#message", "Enter");
  await b.panel.getByText("Hello again").waitFor();
  await screenshot(b.panel, "reconnected");
  await b.panel.click("#leave");
  b.panel.once("dialog", (dialog) => dialog.accept());
  await b.panel.getByText("Forget", { exact: true }).click();
  await b.panel.reload();
  assert.equal(await b.panel.isVisible("#friends"), false);
});
