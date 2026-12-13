import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({ wrangler: { configPath: "./wrangler.jsonc" } }),
  ],
  // test/signaling.test.ts is the extension client's suite. It runs on Node.
  test: { include: ["test/relay.test.ts"] },
});
