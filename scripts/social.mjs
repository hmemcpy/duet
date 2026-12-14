// Run with CHROME pointing to Chrome for Testing after npm run build.
import { chromium } from "playwright-core";
import { readFileSync } from "node:fs";
const art = readFileSync("extension/night.svg", "utf8");
const mark = readFileSync("extension/mark.svg", "utf8");
const font = readFileSync("worker/public/manrope2.woff2").toString("base64");
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  for (const [path, width, height] of [
    ["worker/public/og-wide.jpg", 1200, 630],
    ["worker/public/og-square.jpg", 1200, 1200],
    ["docs/github-preview.jpg", 1280, 640],
  ]) {
    const square = width === height;
    const page = await browser.newPage({
      viewport: { width, height },
    });
    await page.setContent(`<!doctype html><style>
 @font-face{font-family:Manrope;src:url(data:font/woff2;base64,${font})}
 body{background:#102827;margin:0;color:#f7faf3;font-family:Manrope,sans-serif}
 #night-img{position:absolute;inset:0;width:100%;height:100%}
 main{position:absolute;inset:0;background:${square ? "linear-gradient(#0b2029 0%,#0b202900 43%)" : "linear-gradient(90deg,#091d26 0%,#091d26dd 22%,#091d2600 57%)"}}
 header{display:flex;align-items:center;gap:14px;font:700 66px/1 system-ui;letter-spacing:-3px}
 header svg{width:74px}
 h1{font-size:111px;line-height:1.03;letter-spacing:-6px;font-weight:300;margin:60px 0 0}
 span{color:#a0f4da}
 section{position:absolute;top:84px;left:79px}
 ${square ? "section{top:80px;left:0;width:100%;text-align:center}header{justify-content:center;font-size:88px}header svg{width:98px}h1{margin-top:28px;font-size:105px;word-spacing:16px}" : ""}
 </style>${art}<main><section><header>${mark}duet</header><h1>Watch${square ? " " : "<br>"}<span>Together</span></h1></section></main>`);
    await page.evaluate(async (square) => {
      const svg = document.querySelector("#night-img");
      if (square) {
        svg.setAttribute("viewBox", "58 -55 255 255");
        svg.querySelector(".stars").remove();
        svg.querySelectorAll("use").forEach((e, i) => {
          e.setAttribute("x", [91, 173, 290][i]);
          e.setAttribute("y", [55, 38, 24][i]);
        });
      } else {
        svg.setAttribute("viewBox", "0 0 360 189");
        for (const e of svg.querySelectorAll(".large-kitten,.small-kitten"))
          e.setAttribute("transform", "translate(77 0)");
        for (const e of svg.querySelectorAll('circle[cx="232"], .glint'))
          e.setAttribute("transform", "translate(47 0)");
        svg.querySelector("ellipse").setAttribute("cx", 278);
        svg.querySelectorAll("use").forEach((e, i) => {
          e.setAttribute("x", [168, 226, 329][i]);
          e.setAttribute("y", [68, 31, 54][i]);
        });
      }
      await document.fonts.ready;
    }, square);
    await page.screenshot({
      path,
      quality: 94,
    });
    await page.close();
  }
} finally {
  await browser.close();
}
