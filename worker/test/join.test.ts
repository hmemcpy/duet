import { test } from "node:test";
import assert from "node:assert/strict";
import { page } from "../src/join";

test("the landing page carries JavaScript the browser can run", async () => {
  const html = await (await page()).text();
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  assert.doesNotThrow(() => new Function(script));
});
