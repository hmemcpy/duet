// Render the site's closing line and illustration as the final store slide.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
const read = (path) => readFileSync(path, "utf8");
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  const font = readFileSync("worker/public/manrope2.woff2").toString("base64");
  await page.setContent(`<!doctype html><style>
  @font-face {font-family:Manrope;src:url(data:font/woff2;base64,${font});font-weight:300}
  body {margin:0;background:#102827;color:#f1f3e9}
  #night-img {position:absolute;bottom:-56px;width:100%;height:auto}
  h1 {position:relative;display:flex;align-items:center;justify-content:center;gap:.28em;margin:0;padding-top:58px;font:300 104px/1.15 Manrope}
  h1 svg {width:1.18em}
  </style>${read("extension/night.svg")}<h1>${read("extension/mark.svg")}Watch Together</h1>`);
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.screenshot({ path: "docs/store/en-3.png" });
} finally {
  await browser.close();
}
