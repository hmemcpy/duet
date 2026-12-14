import { env, exports } from "cloudflare:workers";
import {
  evictDurableObject,
  runDurableObjectAlarm,
  runInDurableObject,
} from "cloudflare:test";
import { afterEach, assert, describe, expect, it, vi } from "vitest";
import { invite, joinOrigin, readInvite } from "../../src/signaling";

// Lets the tests call the worker the way the runtime does.
declare global {
  namespace Cloudflare {
    interface GlobalProps {
      mainModule: typeof import("../src/index");
    }
  }
}

const extension = "chrome-extension://dkafpfehocnaafipnkcmemkfpkfjkghp";
const minute = 60 * 1000;
// 64 KiB of payload, a 12-byte IV and a 16-byte tag, as unpadded base64url.
const largest = Math.ceil(((65536 + 28) * 4) / 3);
// The relay routes on the path alone, so any host works.
const send = (path: string, init?: RequestInit) =>
  exports.default.fetch(`https://relay.example${path}`, init);
const put = (path: string, data: unknown) =>
  send(path, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data }),
  });
const invitation = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
const object = (id: string) =>
  env.INVITATIONS.get(env.INVITATIONS.idFromName(id));
// Everything the object still holds: its rows and a pending alarm.
const kept = (id: string) =>
  runInDurableObject(object(id), async (_instance, state) => ({
    rows: [...(await state.storage.list()).values()],
    alarm: await state.storage.getAlarm(),
  }));
const json = async (path: string, init?: RequestInit) =>
  JSON.parse(await (await send(path, init)).text()) as unknown;
const sha256 = async (text: string) => {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
  );
  return btoa(String.fromCharCode(...digest));
};

describe("invitation relay", () => {
  afterEach(() => vi.restoreAllMocks());

  it("hands out an invitation once, then it is gone", async () => {
    const id = invitation();
    expect((await put(`/inv/${id}`, "ciphertext")).status).toBe(201);
    expect(await json(`/inv/${id}`)).toEqual({ data: "ciphertext" });
    // A second reader cannot return for it and nobody can replace it.
    expect((await send(`/inv/${id}`)).status).toBe(410);
    expect((await put(`/inv/${id}`, "replacement")).status).toBe(409);
    // Only the deadline stays behind, so one reply can still arrive.
    expect(await kept(id)).toEqual({
      rows: [{ expires: expect.any(Number) }],
      alarm: expect.any(Number),
    });
  });

  it("keeps one reply until it is picked up, then destroys everything", async () => {
    const id = invitation();
    await put(`/inv/${id}`, "ciphertext");
    await send(`/inv/${id}`);
    expect((await send(`/inv/${id}/reply`)).status).toBe(404);
    expect((await put(`/inv/${id}/reply`, "answer")).status).toBe(204);
    expect((await put(`/inv/${id}/reply`, "second answer")).status).toBe(409);
    expect(await json(`/inv/${id}/reply`)).toEqual({ data: "answer" });
    expect((await send(`/inv/${id}`)).status).toBe(410);
    expect((await send(`/inv/${id}/reply`)).status).toBe(410);
    expect((await put(`/inv/${id}/reply`, "late")).status).toBe(410);
    expect(await kept(id)).toEqual({ rows: [], alarm: null });
  });

  it("refuses a reply until the invitation has been read", async () => {
    const id = invitation();
    await put(`/inv/${id}`, "ciphertext");
    expect((await put(`/inv/${id}/reply`, "answer")).status).toBe(409);
    await send(`/inv/${id}`);
    expect((await put(`/inv/${id}/reply`, "answer")).status).toBe(204);
  });

  it("keeps an invitation in storage, not in the memory of its object", async () => {
    const id = invitation();
    await put(`/inv/${id}`, "ciphertext");
    await evictDurableObject(object(id));
    expect(await json(`/inv/${id}`)).toEqual({ data: "ciphertext" });
  });

  it("destroys an unread invitation five minutes after it was stored", async () => {
    const id = invitation();
    const before = Date.now();
    expect((await put(`/inv/${id}`, "ciphertext")).status).toBe(201);
    const alarm = (await kept(id)).alarm;
    expect(alarm).toBeGreaterThanOrEqual(before + 5 * minute);
    expect(alarm).toBeLessThanOrEqual(Date.now() + 5 * minute);
    expect(await runDurableObjectAlarm(object(id))).toBe(true);
    expect((await send(`/inv/${id}`)).status).toBe(410);
    expect((await put(`/inv/${id}/reply`, "answer")).status).toBe(410);
    expect((await send(`/inv/${id}/reply`)).status).toBe(410);
    expect(await kept(id)).toEqual({ rows: [], alarm: null });
    expect(await runDurableObjectAlarm(object(id))).toBe(false);
  });

  it("destroys a reply that was never picked up at the same five minutes", async () => {
    const id = invitation();
    await put(`/inv/${id}`, "ciphertext");
    await send(`/inv/${id}`);
    expect((await put(`/inv/${id}/reply`, "answer")).status).toBe(204);
    expect(await runDurableObjectAlarm(object(id))).toBe(true);
    expect((await send(`/inv/${id}/reply`)).status).toBe(410);
    expect(await kept(id)).toEqual({ rows: [], alarm: null });
  });

  it("expires on its own when the alarm is late", async () => {
    const id = invitation();
    await put(`/inv/${id}`, "ciphertext");
    await send(`/inv/${id}`);
    await put(`/inv/${id}/reply`, "answer");
    // Five minutes pass without the alarm firing.
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 5 * minute + 1000);
      expect((await send(`/inv/${id}/reply`)).status).toBe(410);
      expect(await kept(id)).toEqual({ rows: [], alarm: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a payload over 64 KiB and keeps nothing from it", async () => {
    const exact = invitation(),
      over = invitation();
    const init = {
      method: "PUT",
      headers: { "content-type": "application/json" },
    } as const;
    expect(
      (
        await send(`/inv/${exact}`, {
          ...init,
          body: JSON.stringify({ data: "A".repeat(largest) }),
        })
      ).status,
    ).toBe(201);
    expect(
      (
        await send(`/inv/${over}`, {
          ...init,
          body: JSON.stringify({ data: "A".repeat(largest + 1) }),
        })
      ).status,
    ).toBe(413);
    // The same request streamed in chunks, with no Content-Length to check.
    const chunk = new TextEncoder().encode("A".repeat(70000));
    expect(
      (
        await send(`/inv/${over}`, {
          method: "PUT",
          body: new ReadableStream({
            start(controller) {
              controller.enqueue(chunk);
              controller.enqueue(chunk);
              controller.close();
            },
          }),
        })
      ).status,
    ).toBe(413);
    expect((await send(`/inv/${over}`)).status).toBe(410);
    expect(await kept(over)).toEqual({ rows: [], alarm: null });
  });

  it("accepts only well-formed routes, methods and bodies", async () => {
    const id = invitation();
    for (const path of ["/inv/short", `/inv/${id}/other`, "/join", "/inv"])
      expect((await send(path)).status).toBe(404);
    for (const method of ["DELETE", "POST", "PATCH"])
      expect((await send(`/inv/${id}`, { method })).status).toBe(405);
    expect((await send(`/join/${id}`, { method: "POST" })).status).toBe(404);
    expect((await send(`/inv/${id}/reply`, { method: "POST" })).status).toBe(
      405,
    );
    expect(
      (
        await send(`/inv/${id}`, {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ data: "ok" }),
        })
      ).status,
    ).toBe(201);
    for (const body of [
      "not json",
      '{"data":5}',
      "[]",
      '{"other":"stray-marker"}',
    ]) {
      const response = await send(`/inv/${id}/reply`, {
        method: "PUT",
        body,
      });
      expect(response.status).toBe(400);
    }
    expect(await kept(id)).toEqual({
      rows: [{ expires: expect.any(Number), offer: "ok" }],
      alarm: expect.any(Number),
    });
  });

  it("lets only the extension call it from a browser page", async () => {
    const path = `/inv/${invitation()}`;
    const preflight = await send(path, {
      method: "OPTIONS",
      headers: { origin: extension },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(
      extension,
    );
    expect(preflight.headers.get("access-control-allow-methods")).toContain(
      "PUT",
    );
    expect(
      (
        await send(path, {
          method: "OPTIONS",
          headers: { origin: "https://example.com" },
        })
      ).headers.get("access-control-allow-origin"),
    ).toBeNull();
  });

  it("serves a landing page that only hands the link to the extension", async () => {
    const id = invitation();
    await put(`/inv/${id}`, "ciphertext");
    const response = await send(`/join/${id}`, {
      headers: { origin: "https://example.com" },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const html = await response.text();
    const script = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
    const style = /<style>([\s\S]*?)<\/style>/.exec(html)?.[1];
    assert(script && style, "the page carries its code and styles");
    // Nothing happens until the reader clicks Join.
    expect(script).toContain('addEventListener("click"');
    expect(
      script.slice(0, script.indexOf('addEventListener("click"')),
    ).not.toMatch(/sendMessage|writeText/);
    expect(script).toContain(
      `chrome.runtime.sendMessage("${extension.slice("chrome-extension://".length)}", { type: "duetJoin", url: location.href })`,
    );
    // Without the extension, the same click offers the link to copy instead.
    expect(script).toMatch(/fallback = \(\) => \{[^}]*copy\.hidden = false/);
    expect(script).toMatch(/catch \{[^}]*fallback\(\)/);
    expect(script).toMatch(/if \(accepted === false\) return fallback\(\)/);
    expect(html).toMatch(/<button[^>]*id="join"[^>]*>\s*Join\s*</);
    expect(html).not.toContain("data-ru");
    expect(html).toContain('href="data:image/svg+xml,');
    // The page never reads the key and makes no request of its own.
    expect(script).not.toContain("hash");
    expect(script).not.toMatch(/\bfetch\(|XMLHttpRequest|sendBeacon/);
    expect(html).not.toContain("http://localhost");
    // The policy admits only the page's inline code and embedded images.
    const policy = response.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("default-src 'none'");
    expect(policy).toContain(`script-src 'sha256-${await sha256(script)}'`);
    expect(policy).toContain(`style-src 'sha256-${await sha256(style)}'`);
    expect(policy).not.toContain("unsafe-inline");
    // A chat app previewing the link cannot use up the invitation.
    expect(await json(`/inv/${id}`)).toEqual({ data: "ciphertext" });
  });
});

describe("extension client", () => {
  afterEach(() => vi.restoreAllMocks());

  it("completes an invitation without the relay ever seeing the key or a payload", async () => {
    // The relay must stay silent: it has nothing worth logging.
    const console_ = ["log", "info", "warn", "error", "debug"] as const;
    const silence = console_.map((method) =>
      vi.spyOn(console, method).mockImplementation(() => {}),
    );
    const seen: { method: string; path: string; body: string }[] = [];
    // Holds the first request for a reply to one invitation until its reply is stored.
    const arrivals = new Map<
      string,
      { arrived: Promise<void>; store: () => void }
    >();
    const arrival = (path: string) => {
      let store = () => {};
      const arrived = new Promise<void>((resolve) => (store = resolve));
      const entry = { arrived, store };
      arrivals.set(path, entry);
      return entry;
    };
    const original = globalThis.fetch;
    // The client calls its own origin. Hand each request to this worker.
    globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      const path = new URL(request.url).pathname;
      const replying = path.endsWith("/reply");
      if (replying && request.method === "GET")
        await (arrivals.get(path) ?? arrival(path)).arrived;
      seen.push({
        method: request.method,
        path,
        body: await request.clone().text(),
      });
      const response = await exports.default.fetch(request);
      if (replying && request.method === "PUT")
        (arrivals.get(path) ?? arrival(path)).store();
      return response;
    };
    try {
      const signal = new AbortController().signal;
      const offer = "duet1:offer:" + btoa("a private offer");
      const answer = "duet1:answer:" + btoa("a private answer");
      const sent = await invite(offer, signal);
      const url = new URL(sent.url);
      expect(url.origin).toBe(joinOrigin);
      const key = url.hash.slice(1);
      const joined = await readInvite(sent.url, signal);
      expect(joined.offer).toBe(offer);
      await joined.respond(answer);
      expect(await sent.reply).toBe(answer);
      // The largest payload passes through the real relay in both directions.
      const largest = "x".repeat(65536);
      const edge = await invite(largest, signal);
      const ready = await readInvite(edge.url, signal);
      expect(ready.offer).toBe(largest);
      await ready.respond(largest);
      expect(await edge.reply).toBe(largest);
      await expect(invite("x".repeat(65537), signal)).rejects.toMatchObject({
        _tag: "Signaling.TooLarge",
      });
      const wire = seen.map(({ path, body }) => `${path} ${body}`).join("\n");
      for (const secret of [key, "a private offer", "a private answer"])
        expect(wire).not.toContain(secret);
      const first = url.pathname.slice("/join/".length);
      const second = new URL(edge.url).pathname.slice("/join/".length);
      expect(seen.map(({ method, path }) => [method, path])).toEqual(
        [first, second].flatMap((name) => [
          ["PUT", `/inv/${name}`],
          ["GET", `/inv/${name}`],
          ["PUT", `/inv/${name}/reply`],
          ["GET", `/inv/${name}/reply`],
        ]),
      );
      for (const output of silence) expect(output).not.toHaveBeenCalled();
      for (const name of [first, second])
        expect(await kept(name)).toEqual({ rows: [], alarm: null });
    } finally {
      globalThis.fetch = original;
    }
  });
});

it("serves the promo in seekable ranges", async () => {
  const get = (range: string) => send("/duet.mp4", { headers: { range } });
  const header = await get("bytes=4-7");
  expect(header.status).toBe(206);
  expect(new TextDecoder().decode(await header.arrayBuffer())).toBe("ftyp");
  expect(header.headers.get("Content-Range")).toMatch(/^bytes 4-7\/[0-9]+$/);
  const tail = await get("bytes=-9");
  expect((await tail.arrayBuffer()).byteLength).toBe(9);
  expect((await get("bytes=999999999-")).status).toBe(416);
});
