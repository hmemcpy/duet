import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Locator } from "playwright-core";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import { Schema } from "effect";
import { Site, socialSite } from "../src/popup";

test("Automatic hides social sites without matching unrelated domains", () => {
  const site = Schema.decodeUnknownSync(Site);
  for (const host of [
    "x.com",
    "www.threads.net",
    "threads.com",
    "m.facebook.com",
  ]) {
    assert.ok(socialSite(site("https://" + host)));
  }
  assert.ok(!socialSite(site("https://netflix.com")));
});

test("Watch together follows video, dismissal and display preferences", async (t) => {
  const video = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x180:rate=2",
    "-t",
    "65",
    "-c:v",
    "libvpx",
    "-deadline",
    "realtime",
    "-f",
    "webm",
    "pipe:1",
  ]);
  const server = createServer((_, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(
      `<video width="80" muted controls src="data:video/webm;base64,${video.toString("base64")}"></video>`,
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const context = await chromium.launchPersistentContext("", {
    headless: false,
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}),
    viewport: null,
    locale: "en-US",
    ignoreDefaultArgs: ["--disable-extensions"],
    args: [
      "--enable-unsafe-extension-debugging",
      "--window-size=1200,900",
      "--window-position=0,0",
    ],
  });
  t.after(() => context.close());
  const page = context.pages()[0];
  assert.ok(page);
  await page.goto(`http://127.0.0.1:${address.port}/`);
  const browser = context.browser();
  assert.ok(browser);
  const cdp = await browser.newBrowserCDPSession();
  const installed = context.waitForEvent("page");
  const { id } = await cdp.send("Extensions.loadUnpacked", {
    path: resolve("extension"),
  });
  const settings = await installed;
  await settings.getByLabel("What should we call you?").fill("Alex");
  await settings.getByText("Save name").click();
  await settings.getByText("Allowed on all websites").waitFor();
  await page.bringToFront();
  const toolbar = page.locator("html > div");
  // Discovery attaches its pointer listener asynchronously on load and after
  // settings change. Keep moving across the video while it becomes ready.
  async function hoverUntilVisible(video: Locator, bar: Locator) {
    const deadline = Date.now() + 5000;
    let x = 20;
    do {
      await video.hover({ position: { x, y: 40 } });
      if (await bar.isVisible()) return;
      x = x === 20 ? 60 : 20;
    } while (Date.now() < deadline);
    await bar.waitFor({ timeout: 500 });
  }
  const hover = async () => {
    await page.waitForFunction(
      () =>
        (document.querySelector("video")?.duration ?? 0) >= 60 &&
        Number.isFinite(document.querySelector("video")?.duration),
    );
    await page.locator("video").first().hover();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
  };
  await hover();
  assert.equal(await toolbar.count(), 0);
  await page.evaluate(() => {
    const video = document.querySelector("video");
    if (!video) throw Error("Missing player");
    const large = video.cloneNode();
    if (large instanceof HTMLVideoElement) {
      large.width = 640;
      document.body.prepend(large);
    }
  });
  await hoverUntilVisible(page.locator("video").first(), toolbar);
  await toolbar.waitFor({ state: "detached", timeout: 5000 });
  await page.locator("body").evaluate((el) => el.setAttribute("role", "feed"));
  await hover();
  assert.equal(await toolbar.count(), 0);
  await settings.bringToFront();
  await settings.getByText("Customize by site").click();
  await settings.selectOption("#site", new URL(page.url()).origin);
  assert.equal(await settings.inputValue("#popup"), "auto");
  if (process.env.CAPTURES)
    await settings
      .locator("#exceptions")
      .screenshot({ path: resolve(process.env.CAPTURES, "exceptions.png") });
  await settings.selectOption("#popup", "always");
  // The select event returns before Chrome persists the per-site choice.
  await settings.waitForFunction(
    async (key) => (await chrome.storage.local.get(key))[key] === false,
    "hide:" + new URL(page.url()).origin,
  );
  await page.bringToFront();
  await hoverUntilVisible(page.locator("video").first(), toolbar);
  await settings.bringToFront();
  await settings.selectOption("#popup", "never");
  await settings.waitForSelector("#restore");
  await page.bringToFront();
  await page.locator("body").evaluate((el) => el.removeAttribute("role"));
  await hover();
  assert.equal(await toolbar.count(), 0);
  await settings.bringToFront();
  await settings.selectOption("#popup", "auto");
  await settings.waitForSelector("#restore", { state: "hidden" });
  await page.bringToFront();
  await page
    .locator("video")
    .first()
    .evaluate((v) => v.remove());
  await toolbar.waitFor({ state: "detached" });
  await page.locator("video").evaluate((v) => v.setAttribute("width", "640"));
  await hoverUntilVisible(page.locator("video").first(), toolbar);
  const box = await toolbar.boundingBox();
  assert.ok(box);
  await page.mouse.click(box.x + box.width - 10, box.y + 15);
  await toolbar.waitFor({ state: "detached" });
  await settings.bringToFront();
  await settings.getByText("Restore hidden sites").click();
  await page.bringToFront();
  await hoverUntilVisible(page.locator("video").first(), toolbar);
  await page.evaluate((port) => {
    const frame = document.createElement("iframe");
    frame.width = "680";
    frame.height = "400";
    frame.src = `http://localhost:${port}/`;
    document.body.replaceChildren(frame);
  }, address.port);
  const embed = page.frameLocator("iframe");
  await embed.locator("video").evaluate(async (v) => {
    if (!(v instanceof HTMLVideoElement)) throw Error("Missing player");
    v.width = 640;
    if (v.readyState < 2)
      await new Promise((resolve) =>
        v.addEventListener("loadeddata", resolve, { once: true }),
      );
  });
  const embeddedBar = embed.locator("html > div");
  await hoverUntilVisible(embed.locator("video"), embeddedBar);
  const bounds = await embeddedBar.boundingBox();
  assert.ok(bounds);
  await page.mouse.click(bounds.x + bounds.width - 18, bounds.y + 18);
  await settings.waitForSelector("#restore");
  assert.equal(await settings.inputValue("#site"), new URL(page.url()).origin);
  assert.equal(await settings.inputValue("#popup"), "never");
  await settings.bringToFront();
  await settings.getByText("Restore hidden sites").click();
  await settings
    .getByRole("checkbox", { name: "Show “Watch together” on videos" })
    .uncheck();
  await page.bringToFront();
  await embed.locator("video").hover();
  await embeddedBar.waitFor({ state: "detached" });
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${id}/panel.html`);
  await panel.waitForSelector("#create");
  const details = await context.newPage();
  await details.goto(`chrome://extensions/?id=${id}`);
  await details.selectOption("#hostAccess", "ON_CLICK");
  await panel.waitForSelector("#restricted");
  await settings.waitForSelector("#sites");
  assert.ok(await settings.isDisabled("#done"));
  assert.ok(!(await panel.isVisible("#create")));
  await details.selectOption("#hostAccess", "ON_ALL_SITES");
  await panel.waitForSelector("#create");
  await settings.getByText("Allowed on all websites").waitFor();
  assert.ok(await settings.isEnabled("#done"));
});
