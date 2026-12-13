import { test } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";

test("Watch together follows video, dismissal and display preferences", async (t) => {
  const video = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=640x360:rate=8",
    "-t",
    "3",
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
  await page.evaluate(() => {
    const video = document.querySelector("video");
    if (!video) throw Error("Missing player");
    const large = video.cloneNode();
    if (large instanceof HTMLVideoElement) {
      large.width = 640;
      document.body.prepend(large);
    }
  });
  await toolbar.waitFor();
  await page
    .locator("video")
    .first()
    .evaluate((v) => v.remove());
  await toolbar.waitFor({ state: "detached" });
  await page.locator("video").evaluate((v) => v.setAttribute("width", "640"));
  await toolbar.waitFor();
  const box = await toolbar.boundingBox();
  assert.ok(box);
  await page.mouse.click(box.x + box.width - 10, box.y + 15);
  await toolbar.waitFor({ state: "detached" });
  await settings.bringToFront();
  await settings.getByText("Restore hidden sites").click();
  await page.bringToFront();
  await toolbar.waitFor();
  await settings.bringToFront();
  await settings.getByRole("checkbox").uncheck();
  await page.bringToFront();
  await toolbar.waitFor({ state: "detached" });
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
