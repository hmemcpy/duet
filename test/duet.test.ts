import { test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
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
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    if (req.url === "/embed") {
      res.end(
        `<iframe width="640" height="360" src="http://localhost:${port}/"></iframe>`,
      );
      return;
    }
    res.end(
      `<video muted controls src="data:video/webm;base64,${video.toString("base64")}"></video>`,
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const { port } = address;
  const physical = process.env.DUET_TEST_DEVICES === "1";
  async function viewer(
    timezoneId: string,
    name: string,
    width: number,
    path: "/" | "/embed",
  ) {
    const context = await chromium.launchPersistentContext("", {
      ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
      timezoneId,
      locale: "en-US",
      colorScheme: width === 320 ? "light" : "dark",
      deviceScaleFactor: 2,
      ignoreDefaultArgs: ["--disable-extensions"],
      args: ["--enable-unsafe-extension-debugging"],
    });
    t.after(() => context.close());
    context.setDefaultTimeout(12000);
    context.on("weberror", (e) => console.error(e.error()));
    const page = context.pages()[0];
    assert.ok(page);
    await page.goto(`http://127.0.0.1:${port}${path}`);
    const player =
      path === "/embed"
        ? page.frame({ url: `http://localhost:${port}/` })
        : page.mainFrame();
    assert.ok(player);
    await player.waitForFunction(
      () => (document.querySelector("video")?.readyState ?? 0) >= 2,
    );
    const browser = context.browser();
    assert.ok(browser);
    const cdp = await browser.newBrowserCDPSession();
    const installed = context.waitForEvent("page");
    const { id } = await cdp.send("Extensions.loadUnpacked", {
      path: resolve("extension"),
    });
    const welcome = await installed;
    await welcome.waitForURL("**/access.html");
    await welcome.getByText("Allowed on all websites").waitFor();
    assert.equal(await welcome.getByText("Not yet requested").count(), 2);
    const profileName = welcome.getByLabel("What should we call you?");
    await profileName.fill("   ");
    await profileName.press("Enter");
    await welcome.getByText("Enter a name up to 32 characters.").waitFor();
    await screenshot(welcome, "invalid-" + name);
    await profileName.fill(` ${name} `);
    await welcome.getByRole("button", { name: "Save name" }).click();
    await welcome.getByText(/Saved on this device/).waitFor();
    assert.equal(await profileName.inputValue(), name);
    await screenshot(welcome, "setup-" + name);
    const closed = welcome.waitForEvent("close");
    await welcome
      .getByRole("button", { name: "Done" })
      .click({ noWaitAfter: true });
    await closed;
    await page.bringToFront();
    const [target] = (
      await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] })
    ).targetInfos;
    assert.ok(target);
    const { targetId } = target;
    await cdp.send("Extensions.triggerAction", { id, targetId });
    // Headless Chrome doesn't expose native side panels as Playwright pages.
    const panel = await context.newPage();
    await panel.setViewportSize({ width, height: 760 });
    await panel.goto(`chrome-extension://${id}/panel.html`);
    await page.bringToFront();
    const permission = (
      name: "microphone" | "camera",
      setting: "prompt" | "denied" | "granted",
    ) =>
      cdp.send("Browser.setPermission", {
        permission: { name },
        setting,
        origin: `chrome-extension://${id}`,
      });
    return { page, player, panel, permission, cdp };
  }
  const screenshot = async (p: Page, name: string) => {
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      name,
    );
    if (process.env.CAPTURES)
      await p.screenshot({
        path: resolve(process.env.CAPTURES, name + ".png"),
      });
  };
  const [a, b] = await Promise.all([
    viewer("Asia/Jerusalem", "Alex", 400, "/"),
    viewer("Europe/Moscow", "Samira", 320, "/embed"),
  ]);
  const network = await b.panel.context().newCDPSession(b.panel);
  await network.send("Network.enable");
  const throttle = (latency: number, packetLoss: number) =>
    network.send("Network.emulateNetworkConditionsByRule", {
      offline: false,
      matchedNetworkConditions: [
        {
          urlPattern: "",
          latency,
          packetLoss,
          downloadThroughput: 64000,
          uploadThroughput: 32000,
        },
      ],
    });
  if (process.env.DUET_NETWORK === "1") await throttle(1, 0);
  await a.panel.getByText("Watch this together").waitFor();
  await screenshot(a.panel, "home");
  await a.page.bringToFront();
  await b.page.bringToFront();
  await a.panel.getByRole("button", { name: "Use current tab" }).click();
  await b.panel.getByRole("button", { name: "I have an invitation" }).click();
  const linksEnabled = await a.panel.evaluate(
    () => !!chrome.runtime.getManifest().externally_connectable,
  );
  if (linksEnabled) {
    await a.panel.waitForSelector("#inviteLink");
    await a.panel.waitForSelector("#includeVideo");
    assert.equal(await a.panel.isChecked("#includeVideo"), true);
    await screenshot(a.panel, "link-ready");
    await a.panel.click("#manual");
  }
  await a.panel.waitForSelector("#copy");
  await screenshot(a.panel, "invite-step");
  async function exportLog(panel: Page) {
    const download = panel.waitForEvent("download");
    await panel.click("#more summary");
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
  await a.panel.getByRole("heading", { name: "Samira" }).waitFor();
  await b.panel.getByRole("heading", { name: "Alex" }).waitFor();
  for (const [user, name] of [
    [a, "Sam"],
    [b, "Alex"],
  ] as const) {
    if (user === a) await user.panel.click("#more summary");
    await user.panel.click("#addFriend");
    assert.equal(
      await user.panel.inputValue("#friendName"),
      user === a ? "Samira" : "Alex",
    );
    await user.panel.fill("#friendName", name);
    if (user === a) await screenshot(user.panel, "add-friend");
    await user.panel.press("#friendName", "Enter");
    if (user === a) {
      await b.panel.getByText("Save them too").waitFor();
      assert.equal(await user.panel.evaluate(() => localStorage.length), 0);
    }
  }
  await a.panel.getByText("Saved · Sam").waitFor();
  await b.panel.getByText("Saved · Alex").waitFor();
  for (const { panel } of [a, b]) {
    await panel.getByRole("button", { name: "Start a voice call" }).waitFor();
    await panel.getByRole("button", { name: "Start a video call" }).waitFor();
    await panel.locator("#shareRow").waitFor({ state: "hidden" });
    assert.ok(!(await panel.isVisible("#call")));
    const chat = await panel.locator("#log").boundingBox();
    assert.ok(
      chat && chat.y <= 270 && chat.height >= 360,
      JSON.stringify(chat),
    );
    assert.ok(await panel.isVisible("#timeline"));
  }
  const pausedAt = async (time: number) => {
    for (const user of [a, b])
      await user.player.waitForFunction(
        (target) => {
          const video = document.querySelector("video");
          return (
            video?.paused &&
            !video.seeking &&
            Math.abs(video.currentTime - target) < 0.15
          );
        },
        time,
        { timeout: 5000 },
      );
  };
  await a.panel.click("#fwdBtn");
  await pausedAt(10);
  await b.panel.click("#rewBtn");
  await pausedAt(0);
  const track = a.panel.locator("#timeline");
  const trackRect = await track.boundingBox();
  assert.ok(trackRect);
  await a.panel.mouse.move(
    trackRect.x + trackRect.width * 0.25,
    trackRect.y + trackRect.height / 2,
  );
  await a.panel.mouse.down();
  await a.panel.mouse.move(
    trackRect.x + trackRect.width / 2,
    trackRect.y + trackRect.height / 2,
    { steps: 10 },
  );
  await pausedAt(0);
  await a.panel.mouse.up();
  await pausedAt(12.5);
  await b.panel.press("#timeline", "ArrowRight");
  await pausedAt(13.5);
  await b.panel.press("#timeline", "Home");
  await pausedAt(0);
  await a.panel.click("#captureFrameBtn");
  await a.panel.waitForSelector("#preview");
  assert.equal(await b.panel.locator("article img").count(), 0);
  await a.panel.click("#discard");
  await b.panel.click("#play");
  await a.player.waitForFunction(
    () => document.querySelector("video")?.paused === false,
  );
  await a.panel.click("#fwdBtn");
  await b.player.waitForFunction(() => {
    const v = document.querySelector("video");
    return v && !v.paused && v.currentTime >= 10;
  });
  await b.panel.click("#play");
  await a.player.waitForFunction(() => document.querySelector("video")?.paused);
  await a.panel.press("#timeline", "Home");
  await pausedAt(0);
  await a.panel.click("#more summary");
  await a.panel.click("#history");
  assert.equal(await a.panel.getAttribute("#history", "aria-pressed"), "true");
  await a.player.evaluate(() => document.querySelector("video")?.play());
  await b.player.waitForFunction(
    () => (document.querySelector("video")?.currentTime ?? 0) > 1.4,
  );
  await b.player.evaluate(() => {
    const v = document.querySelector("video");
    if (!v) throw Error("Missing video");
    v.volume = 0.25;
    v.pause();
    v.currentTime = 12;
  });
  await a.player.waitForFunction(() => {
    const v = document.querySelector("video");
    return v?.paused && Math.abs(v.currentTime - 12) < 0.1;
  });
  assert.equal(
    await a.player.evaluate(() => document.querySelector("video")?.volume),
    1,
  );
  const composer = b.panel.getByRole("textbox", { name: "Message" });
  await composer.fill("Private draft");
  await a.panel.getByText("Sam is typing…").waitFor();
  assert.equal(await a.panel.getByText("Private draft").count(), 0);
  await a.panel
    .getByText("Sam is typing…")
    .waitFor({ state: "hidden", timeout: 4000 });
  await composer.press("Shift+Enter");
  assert.equal(await composer.inputValue(), "Private draft\n");
  await composer.fill("");
  await a.panel.getByText("Sam is typing…").waitFor({ state: "hidden" });
  await composer.fill("Did you see that?");
  await a.panel.getByText("Sam is typing…").waitFor();
  await screenshot(a.panel, "typing");
  await b.panel.press("#message", "Enter");
  await a.panel.getByText("Did you see that?").waitFor();
  await a.panel.getByText("Sam is typing…").waitFor({ state: "hidden" });
  const bar = a.player.locator("html > div");
  await a.page.bringToFront();
  await a.player.locator("video").hover();
  await bar.waitFor();
  const box = await bar.boundingBox();
  assert.ok(box);
  await a.page.mouse.click(box.x + box.width - 18, box.y + 18);
  await bar.waitFor({ state: "detached" });
  await a.player.locator("video").hover();
  assert.equal(await bar.count(), 0);
  await a.panel.click("#more summary");
  await a.panel.getByRole("button", { name: "Show video toolbar" }).click();
  await bar.waitFor();
  if (process.env.CAPTURES)
    await a.player
      .locator("video")
      .screenshot({ path: resolve(process.env.CAPTURES, "video-tools.png") });
  await a.page.mouse.click(box.x + 18, box.y + 18);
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
  await a.page.bringToFront();
  await a.player.locator("video").hover();
  await bar.waitFor();
  await a.page.mouse.click(box.x + box.width / 2, box.y + 18);
  const instant = b.panel.locator("article:not(.mine)").first();
  await instant.locator("img").waitFor();
  assert.equal(await instant.locator(".frameJump span").textContent(), "0:12");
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
      'article:last-child button[title="Save image"]',
      shared,
    );
  }
  await b.panel.click("article:last-child .frameJump");
  await pausedAt(0);
  await b.panel.click("article:last-child img", { button: "right" });
  await b.panel.mouse.move(1, 1);
  await screenshot(b.panel, "toolbar");
  await b.panel.click('article:last-child button[title="Draw"]');
  await b.panel.waitForSelector("#preview");
  await b.panel.click("#discard");
  await b.panel.hover("article:last-child img");
  await b.panel.click(
    'article:last-child button[title="Delete screenshot for me only"]',
  );
  assert.equal(await b.panel.locator("article img").count(), 1);
  assert.equal(await a.panel.locator("article img").count(), 2);
  await b.panel.click("article:last-child small button[title]");
  await a.player.waitForFunction(
    () => (document.querySelector("video")?.currentTime ?? Infinity) < 2,
  );
  await a.panel
    .getByRole("button", { name: "Start a voice call", exact: true })
    .click();
  await b.panel.waitForSelector("#answer");
  await screenshot(a.panel, "calling");
  await screenshot(b.panel, "incoming");
  await b.panel.click("#decline");
  await a.panel.getByRole("button", { name: "Start a voice call" }).waitFor();
  await b.panel.click("#cam");
  await a.panel.click("#answer");
  for (const { panel } of [a, b]) {
    await panel.waitForSelector("#devices.live");
    assert.equal(await panel.getAttribute("#mic", "aria-pressed"), "false");
    assert.equal(await panel.getAttribute("#cam", "aria-pressed"), "false");
  }
  await screenshot(b.panel, "in-call");
  assert.equal(await b.panel.locator("#lowData").count(), 0);
  assert.equal(await b.panel.getAttribute("#cam", "aria-pressed"), "false");
  if (process.env.DUET_NETWORK === "1") {
    try {
      await throttle(700, 0);
      const start = Date.now();
      await b.panel.fill("#message", "delay sample");
      await b.panel.press("#message", "Enter");
      await a.panel.getByText("delay sample").waitFor();
      const ms = Date.now() - start;
      console.log("Delayed chat ms", ms);
      assert.ok(ms >= 300);
      await throttle(1400, 0);
      const before = Date.now();
      await b.panel.fill("#message", "slow link");
      await b.panel.press("#message", "Enter");
      await a.panel.getByText("slow link").waitFor();
      await a.panel.fill("#message", "slow reply");
      await a.panel.press("#message", "Enter");
      await b.panel.getByText("slow reply").waitFor();
      const elapsed = Date.now() - before;
      console.log("Impaired chat exchange ms", elapsed);
      assert.ok(elapsed >= 1200);
      await throttle(0, 100);
      await a.panel
        .getByText("Connection interrupted…")
        .waitFor({ timeout: 15000 });
      console.log("Observed ICE interruption");
    } finally {
      await network.send("Network.emulateNetworkConditionsByRule", {
        offline: false,
        matchedNetworkConditions: [],
      });
    }
    await a.panel.getByRole("heading", { name: "Sam", exact: true }).waitFor();
    await b.panel.fill("#message", "after outage");
    await b.panel.press("#message", "Enter");
    await a.panel.getByText("after outage").waitFor();
    await a.panel.waitForSelector("#devices.live");
    await b.panel.waitForSelector("#devices.live");
    await a.player.evaluate(() => {
      const video = document.querySelector("video");
      if (video) video.currentTime = 8;
    });
    await b.player.waitForFunction(
      () =>
        Math.abs((document.querySelector("video")?.currentTime ?? 0) - 8) < 0.5,
    );
    console.log("Playback synchronized after reconnection");
    assert.match(await exportLog(a.panel), /reconnecting[\s\S]*reconnected/);
  }
  for (const [device, button, fragment] of [
    ["microphone", "#mic", "audio"],
    ["camera", "#cam", "video"],
  ] as const) {
    await b.permission(device, "prompt");
    const opened = b.panel.context().waitForEvent("page");
    await b.panel.click(button);
    const prompt = await opened;
    await prompt.waitForURL("**/access.html#" + fragment);
    await prompt.locator("main h1").waitFor();
    assert.equal(await b.panel.getAttribute(button, "aria-pressed"), "false");
    await screenshot(prompt, "permission-" + device);
    await prompt.close();
    // Return to prompt after a temporary grant expires without using hardware.
    await b.permission(device, "granted");
    await b.permission(device, "prompt");
    const retry = b.panel.context().waitForEvent("page");
    await b.panel.click(button);
    const again = await retry;
    await again.waitForURL("**/access.html#" + fragment);
    assert.equal(await b.panel.getAttribute(button, "aria-pressed"), "false");
    await again.close();
  }
  await b.page.bringToFront();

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
  await setup.check("#lowData");
  await setup.waitForFunction(
    async () => (await chrome.storage.local.get("lowData")).lowData === true,
  );
  await setup.reload();
  await setup.waitForSelector("#lowData:checked");
  assert.equal(await b.panel.getAttribute("#cam", "aria-pressed"), "false");
  for (const kind of ["audio", "video"]) {
    await setup.click(`#${kind}`);
    await setup.waitForSelector(`#${kind}Settings`);
  }
  await screenshot(setup, "denied");
  if (physical) {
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
    await b.panel.getByText("Hide video").click();
    assert.equal(await b.panel.isVisible("#stage"), false);
    assert.equal(await b.panel.getAttribute("#cam", "aria-pressed"), "true");
    await b.panel.getByText("Show video").click();
    await b.panel.click("#cam");
    await a.panel.waitForSelector("#partner", { state: "hidden" });
  } else
    t.diagnostic("Physical mic and camera capture require DUET_TEST_DEVICES=1");
  await setup.close();
  await b.panel.click("#endCall");
  await a.panel.getByRole("button", { name: "Start a voice call" }).waitFor();
  for (const { panel } of [a, b])
    assert.equal(
      await panel.evaluate(() =>
        Array.from(document.querySelectorAll("video,audio")).every(
          (v) => v instanceof HTMLMediaElement && v.srcObject === null,
        ),
      ),
      true,
    );
  const pausedHeader = await b.panel.locator("header").boundingBox();
  await b.panel.getByRole("button", { name: "Play", exact: true }).click();
  await a.player.waitForFunction(
    () => document.querySelector("video")?.paused === false,
  );
  await b.panel.getByRole("button", { name: "Pause", exact: true }).waitFor();
  assert.deepEqual(await b.panel.locator("header").boundingBox(), pausedHeader);
  await screenshot(b.panel, "playing");
  const log = await exportLog(b.panel);
  for (const event of [
    "remote description accepted",
    "control open",
    "player attached",
    "call connection connected",
    ...(physical ? ["audio on", "video on", "video off"] : []),
    "call ended",
  ])
    assert.ok(log.includes(event), event);
  await composer.fill("Private");
  await a.panel.getByText("Sam is typing…").waitFor();
  await b.panel.click("#more summary");
  await b.panel.click("#leave");
  await a.player.waitForFunction(() => document.querySelector("video")?.paused);
  await a.panel.getByText(/^(Sam left|Disconnected)$/).waitFor();
  assert.equal(await a.panel.textContent("#typing"), "");
  assert.match(await exportLog(a.panel), /connection lost/);
  await a.panel.click("#leave");
  await a.panel.getByText("Sam", { exact: true }).waitFor();
  await b.panel.getByText("Alex", { exact: true }).waitFor();
  await screenshot(b.panel, "friends");
  await a.page.bringToFront();
  await b.page.bringToFront();
  await b.panel.getByText("Invite", { exact: true }).click();
  if (linksEnabled) await b.panel.click("#manual");
  for (const [from, to, selector] of [
    [b, a, "#returnCode"],
    [a, b, "#code"],
  ] as const) {
    await from.panel.waitForSelector("#copy");
    await screenshot(
      from.panel,
      selector === "#code" ? "friend-reply" : "friend-invite",
    );
    await from.panel.bringToFront();
    await from.panel
      .context()
      .grantPermissions(["clipboard-read", "clipboard-write"]);
    await from.panel
      .getByRole("button", { name: /Copy (invite|reply)/ })
      .click();
    await from.panel.getByText(/Copied\./).waitFor();
    const token = await from.panel.evaluate(() =>
      navigator.clipboard.readText(),
    );
    assert.ok(token.startsWith("df1:"));
    t.diagnostic(`Friend exchange: ${token.length} characters`);
    await to.panel.bringToFront();
    await to.panel.locator(selector).click();
    await to.panel.evaluate(
      (text) => navigator.clipboard.writeText(text),
      token,
    );
    await to.panel.keyboard.press("ControlOrMeta+V");
    await to.page.bringToFront();
    await from.page.bringToFront();
  }
  await a.panel.getByRole("heading", { name: "Sam" }).waitFor();
  await b.panel.getByRole("heading", { name: "Alex" }).waitFor();
  await a.panel.fill("#message", "Hello again");
  await a.panel.press("#message", "Enter");
  await b.panel.getByText("Hello again").waitFor();
  await b.player.evaluate(() => document.querySelector("video")?.pause());
  await b.panel.getByText("Paused", { exact: true }).waitFor();
  await screenshot(b.panel, "reconnected");
  await a.page.goto("about:blank");
  await a.panel.waitForSelector("#attach");
  await b.panel.waitForSelector("#sendPage");
  await b.panel.click("#sendPage");
  await b.panel.click("#shareVideo");
  await a.panel.waitForSelector("#openVideo");
  await screenshot(a.panel, "received");
  assert.equal(await a.panel.textContent("#receivedSite"), b.page.url());
  await a.panel.click("#later");
  await b.panel.getByText(/Maybe later. You can/).waitFor();
  await b.panel.click("#sendPage");
  await b.panel.click("#shareVideo");
  const opening = a.panel.context().waitForEvent("page");
  await a.panel.click("#openVideo");
  const openedVideo = await opening;
  await openedVideo.waitForURL(b.page.url());
  await a.panel.getByText("Paused", { exact: true }).waitFor();
  await b.panel.getByText("Paused", { exact: true }).waitFor();
  await screenshot(a.panel, "opened");
  await b.panel.click("#more summary");
  await b.panel.click("#leave");
  if (process.env.DUET_LINK_TEST === "1") {
    await openedVideo.close();
    await a.panel.reload();
    await a.panel.waitForSelector("#create");
    await b.page.bringToFront();
    await b.panel.getByText("Invite", { exact: true }).click();
    await b.panel.check("#includeVideo");
    await b.panel.bringToFront();
    await b.panel.click("#inviteLink");
    await b.panel.getByText("Copy link again").waitFor();
    const savedLink = await b.panel.evaluate(() =>
      navigator.clipboard.readText(),
    );
    await a.panel.bringToFront();
    await a.panel.evaluate(
      (text) => navigator.clipboard.writeText(text),
      savedLink,
    );
    await a.panel.keyboard.press("ControlOrMeta+V");
    await a.panel.click("#joinOnly");
    await a.panel.getByRole("heading", { name: "Sam" }).waitFor();
    await b.panel.getByRole("heading", { name: "Alex" }).waitFor();
    await b.panel.waitForSelector("#sendPage");
    assert.ok(
      !a.panel
        .context()
        .pages()
        .some((p) => p.url() === b.page.url()),
    );
    await b.panel.click("#more summary");
    await b.panel.click("#leave");
    t.diagnostic(
      "Saved friends joined by link without opening the shared video",
    );
  }
  b.panel.once("dialog", (dialog) => dialog.accept());
  await b.panel.getByText("Forget", { exact: true }).click();
  await b.panel.reload();
  await b.panel.waitForSelector("#create");
  const saved = await exportLog(b.panel);
  assert.match(saved, /session duration s/);
  assert.match(saved, /call connection connected/);
  const settings = await b.panel.context().newPage();
  await settings.goto(new URL("access.html", b.panel.url()).href);
  await settings.click("#clear");
  await settings.getByText("Log cleared.").waitFor();
  assert.doesNotMatch(await exportLog(b.panel), /call connection connected/);
  await settings.close();
  assert.equal(await b.panel.isVisible("#friends"), false);
  if (process.env.DUET_LINK_TEST === "1") {
    await a.panel.reload();
    await a.panel.waitForSelector("#create");
    await b.panel.waitForSelector("#create");
    await b.page.bringToFront();
    await b.panel.click("#create");
    await b.panel.waitForSelector("#includeVideo");
    await b.panel.check("#includeVideo");
    await b.panel.bringToFront();
    await b.panel.click("#inviteLink");
    await b.panel.getByText("Copy link again").waitFor();
    const link = await b.panel.evaluate(() => navigator.clipboard.readText());
    assert.ok(
      link.includes("/join/") && link.includes("#") && !link.includes("duet1:"),
    );
    if (process.env.DUET_BRIDGE_TEST === "1") {
      const landing = await a.panel.context().newPage();
      const extensionId = new URL(a.panel.url()).hostname;
      await a.panel.close();
      await landing.goto(link);
      await landing.click("#join");
      await landing
        .getByText("Review the invitation in the Duet side panel.")
        .waitFor();
      assert.equal(await landing.isVisible("#copy"), false);
      const { targetInfos } = await a.cdp.send("Target.getTargets", {
        filter: [{}],
      });
      const panelTarget = targetInfos.find(
        (x) =>
          x.url === "chrome-extension://" + extensionId + "/panel.html" &&
          x.type !== "tab",
      );
      assert.ok(panelTarget);
      const { sessionId } = await a.cdp.send("Target.attachToTarget", {
        targetId: panelTarget.targetId,
      });
      const clicked = new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(Error("No invitation preview in native panel")),
          12000,
        );
        a.cdp.on("Target.receivedMessageFromTarget", (event) => {
          if (event.sessionId !== sessionId) return;
          const response = JSON.parse(event.message);
          if (response.id !== 1) return;
          clearTimeout(timeout);
          if (response.result?.result?.value === true) resolve();
          else reject(Error("Native panel did not show the intended video"));
        });
      });
      const load = landing.context().waitForEvent("page");
      await a.cdp.send("Target.sendMessageToTarget", {
        sessionId,
        message: JSON.stringify({
          id: 1,
          method: "Runtime.evaluate",
          params: {
            awaitPromise: true,
            returnByValue: true,
            expression: `new Promise(resolve=>{
            const check=()=>{
              const join=document.querySelector('#joinNow');
              if (!join?.getClientRects().length) return setTimeout(check,50);
              if(document.querySelector('#joinSite').textContent !== ${JSON.stringify(b.page.url())}) return resolve(false);
              join.click();
              resolve(true);
            };
            check();
          })`,
          },
        }),
      });
      await clicked;
      await (await load).waitForURL(b.page.url());
      await b.panel.getByText("Paused", { exact: true }).waitFor();
      t.diagnostic(
        "Join opened the native side panel and paired after acceptance",
      );
      return;
    } else {
      await a.panel.bringToFront();
      await a.panel.evaluate(
        (text) => navigator.clipboard.writeText(text),
        link,
      );
      await a.panel.keyboard.press("ControlOrMeta+V");
    }
    await a.panel.waitForSelector("#joinNow");
    await screenshot(a.panel, "join-preview");
    assert.equal(await a.panel.textContent("#joinSite"), b.page.url());
    assert.ok(
      !a.panel
        .context()
        .pages()
        .some((p) => p.url() === b.page.url()),
    );
    const load = a.panel.context().waitForEvent("page");
    await a.panel.click("#joinNow");
    const videoTab = await load;
    await videoTab.waitForURL(b.page.url());
    await a.panel.getByText("Paused", { exact: true }).waitFor();
    await b.panel.getByText("Paused", { exact: true }).waitFor();
    await a.panel.fill("#message", "Joined by link");
    await a.panel.press("#message", "Enter");
    await b.panel.getByText("Joined by link").waitFor();
    const safe = await exportLog(b.panel);
    assert.ok(
      !safe.includes(link) &&
        !safe.includes("Joined by link") &&
        !safe.includes(b.page.url()),
    );
    t.diagnostic(
      "Invitation link paired two profiles and opened the selected video after consent",
    );
  }
});
