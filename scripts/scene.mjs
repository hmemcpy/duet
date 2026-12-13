// Only the guest join preview shares the homepage footer animation.
import { readFileSync, writeFileSync } from "node:fs";
const page = readFileSync("worker/public/index.html", "utf8");
const styles = readFileSync("worker/public/style.css", "utf8");
const art = page.match(/<svg\s+class="night-img"[\s\S]*?<\/svg>/)?.[0];
const motion = styles.match(
  /@media \(prefers-reduced-motion: no-preference\)[\s\S]*?(?=\.footer-credits)/,
)?.[0];
if (!art || !motion) throw Error("Missing Duet scene or animation");
const svg = art.replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
const join = svg.replace("<defs>", "<style>\n" + motion + "</style>\n<defs>");
writeFileSync("extension/night.svg", svg + "\n");
writeFileSync("extension/join.svg", join + "\n");
