import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { invite, joinOrigin, readInvite } from "../../src/signaling";

type Row = { offer?: string; reply?: string };
type Route = { method: string; reply: boolean };
const id = "a".repeat(22);
const key = "b".repeat(43);
const link = `${joinOrigin}/join/${id}#${key}`;
const field = (body: string | null) => {
  const value: unknown = JSON.parse(body ?? "null");
  return typeof value === "object" &&
    value !== null &&
    "data" in value &&
    typeof value.data === "string"
    ? value.data
    : undefined;
};
const tagged = (tag: string) => (error: unknown) =>
  error instanceof Error && "_tag" in error && error._tag === tag;
const code = () => "duet1:offer:" + btoa("a private offer");
const status = (code: number) => new Response(null, { status: code });
const carrying = (data: string) =>
  new Response(JSON.stringify({ data }), {
    headers: { "content-type": "application/json" },
  });

// A stand-in for the relay with the routes and status codes of worker/src.
class Relay {
  rows = new Map<string, Row>();
  seen: { method: string; url: string; body: string | null }[] = [];
  // A reply poll with no reply yet waits for one instead of answering 404.
  hold = false;
  // Requests never complete until the caller aborts them.
  hang = false;
  aborted = false;
  interference: ((request: Route) => Response | Error | undefined) | undefined;
  private waiters: (() => void)[] = [];
  private arrived: (() => void)[] = [];
  private answered: (() => void)[] = [];
  // Resolve once a request reaches the relay, and once a reply poll is answered.
  readonly arrival = new Promise<void>((resolve) => this.arrived.push(resolve));
  readonly firstPoll = new Promise<void>((resolve) =>
    this.answered.push(resolve),
  );

  fetch = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? init.body : null;
    // Like fetch, nothing is sent once the caller has aborted.
    if (init?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    this.seen.push({ method, url: url.href, body });
    this.arrived.shift()?.();
    if (this.hang)
      await new Promise<never>((_, reject) =>
        init?.signal?.addEventListener(
          "abort",
          () => {
            this.aborted = true;
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true },
        ),
      );
    const [, name, reply] =
      /^\/inv\/([A-Za-z0-9_-]{22})(\/reply)?$/.exec(url.pathname) ?? [];
    if (!name) return status(404);
    const route = { method, reply: reply === "/reply" };
    const custom = this.interference?.(route);
    if (custom instanceof Error) throw custom;
    if (custom) return custom;
    const row = this.rows.get(name);
    if (method === "PUT") {
      const data = field(body);
      if (data === undefined) return status(400);
      if (!route.reply) {
        if (row) return status(409);
        this.rows.set(name, { offer: data });
        return status(201);
      }
      if (!row || row.offer || row.reply) return status(row ? 409 : 410);
      row.reply = data;
      for (const wake of this.waiters.splice(0)) wake();
      return status(204);
    }
    if (method !== "GET") return status(405);
    if (!route.reply) {
      if (!row?.offer) return status(410);
      const data = row.offer;
      delete row.offer;
      return carrying(data);
    }
    if (!row) return status(410);
    while (!row.reply && this.hold)
      await new Promise<void>((resolve) => {
        this.waiters.push(resolve);
        init?.signal?.addEventListener("abort", () => resolve(), {
          once: true,
        });
      });
    if (!row.reply) {
      this.answered.shift()?.();
      return status(404);
    }
    this.rows.delete(name);
    return carrying(row.reply);
  };
}

const original = globalThis.fetch;
function setup(t: TestContext) {
  const relay = new Relay();
  const controller = new AbortController();
  globalThis.fetch = relay.fetch;
  t.after(() => {
    globalThis.fetch = original;
    // Stops the poll for a reply, so the test process can exit.
    controller.abort();
  });
  return { relay, controller, signal: controller.signal };
}

test("an invitation and its reply cross the relay encrypted, with the key in the link only", async (t) => {
  const { relay, signal } = setup(t);
  relay.hold = true;
  const offer = code();
  const answer = "duet1:answer:" + btoa("a private answer");
  const sent = await invite(offer, signal);
  const url = new URL(sent.url);
  const secret = url.hash.slice(1);
  assert.equal(url.origin, joinOrigin);
  assert.match(url.pathname, /^\/join\/[A-Za-z0-9_-]{22}$/);
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  const joined = await readInvite(sent.url, signal);
  assert.equal(joined.offer, offer);
  await joined.respond(answer);
  assert.equal(await sent.reply, answer);
  // Every request carried an id and ciphertext, and nothing else. The first
  // request for a reply leaves before the friend has even opened the link.
  const id = url.pathname.slice("/join/".length);
  const wire = relay.seen
    .map(({ method, url, body }) => `${method} ${url} ${body}`)
    .join("\n");
  for (const value of [
    secret,
    "a private offer",
    "a private answer",
    btoa(offer),
  ])
    assert.ok(!wire.includes(value), `the relay saw ${value}`);
  assert.deepEqual(
    relay.seen.map(({ method, url }) => [method, url.slice(joinOrigin.length)]),
    [
      ["PUT", `/inv/${id}`],
      ["GET", `/inv/${id}/reply`],
      ["GET", `/inv/${id}`],
      ["PUT", `/inv/${id}/reply`],
    ],
  );
});

test("a payload over 64 KiB is refused before it leaves the browser", async (t) => {
  const { relay, signal } = setup(t);
  relay.hold = true;
  const tooLarge = "x".repeat(65537);
  await assert.rejects(invite(tooLarge, signal), tagged("Signaling.TooLarge"));
  assert.equal(relay.seen.length, 0);
  const sent = await invite("x".repeat(65536), signal);
  const joined = await readInvite(sent.url, signal);
  assert.equal(joined.offer, "x".repeat(65536));
  const before = relay.seen.length;
  await assert.rejects(joined.respond(tooLarge), tagged("Signaling.TooLarge"));
  assert.equal(relay.seen.length, before);
  await joined.respond("x".repeat(65536));
  assert.equal(await sent.reply, "x".repeat(65536));
  // The limit counts bytes, so a Cyrillic letter takes two of them.
  await assert.rejects(
    invite("д".repeat(32769), signal),
    tagged("Signaling.TooLarge"),
  );
  const exact = await invite("д".repeat(32768), signal);
  assert.equal((await readInvite(exact.url, signal)).offer, "д".repeat(32768));
});

test("aborting cancels a request in flight, and an aborted signal sends nothing", async (t) => {
  const { relay, controller } = setup(t);
  relay.hang = true;
  const pending = invite(code(), controller.signal);
  await relay.arrival;
  controller.abort();
  await assert.rejects(pending, tagged("Signaling.Aborted"));
  // The request itself was told to stop.
  assert.equal(relay.aborted, true);
  await assert.rejects(
    invite(code(), controller.signal),
    tagged("Signaling.Aborted"),
  );
  await assert.rejects(
    readInvite(link, controller.signal),
    tagged("Signaling.Aborted"),
  );
  assert.equal(relay.seen.length, 1);
});

test("aborting cancels reading in flight", async (t) => {
  const { relay, controller } = setup(t);
  relay.hang = true;
  const pending = readInvite(link, controller.signal);
  await relay.arrival;
  controller.abort();
  await assert.rejects(pending, tagged("Signaling.Aborted"));
  assert.equal(relay.aborted, true);
});

test("one signal also stops a reply and the wait for an answer", async (t) => {
  const { relay, controller, signal } = setup(t);
  const sent = await invite(code(), signal);
  const joined = await readInvite(sent.url, signal);
  relay.hang = true;
  const responding = joined.respond(code());
  await relay.arrival;
  controller.abort();
  await assert.rejects(responding, tagged("Signaling.Aborted"));
  await assert.rejects(sent.reply, tagged("Signaling.Aborted"));
});

test("aborting ends the wait for a reply at once, even between two requests", async (t) => {
  const { relay, controller, signal } = setup(t);
  const { reply } = await invite(code(), signal);
  // The relay answered 404, so the next request is two seconds away.
  await relay.firstPoll;
  const start = performance.now();
  controller.abort();
  await assert.rejects(reply, tagged("Signaling.Aborted"));
  assert.ok(performance.now() - start < 1000);
});

test("an invitation that expired or was used ends as Expired", async (t) => {
  const { relay, signal } = setup(t);
  relay.interference = () => status(410);
  await assert.rejects(invite(code(), signal), tagged("Signaling.Expired"));
  await assert.rejects(readInvite(link, signal), tagged("Signaling.Expired"));
  relay.interference = undefined;
  const sent = await invite(code(), signal);
  relay.interference = ({ reply }) => (reply ? status(410) : undefined);
  await assert.rejects(sent.reply, tagged("Signaling.Expired"));
});

test("only a complete link from the relay's own origin is read", async (t) => {
  const { relay, signal } = setup(t);
  for (const url of [
    `https://evil.example/join/${id}#${key}`,
    `http://localhost:8788/join/${id}#${key}`,
    `${joinOrigin}/join/${id}`,
    `${joinOrigin}/join/${id}#${key}x`,
    `${joinOrigin}/join/short#${key}`,
    `${joinOrigin}/join/${id}#${key}/more`,
    `${joinOrigin}/join/${id}?${key}`,
    "duet1:offer:abc",
    "",
  ])
    await assert.rejects(
      readInvite(url, signal),
      tagged("Signaling.InvalidLink"),
      url,
    );
  assert.equal(relay.seen.length, 0);
  // Spaces around a link pasted from a chat are fine.
  relay.interference = () => status(410);
  await assert.rejects(
    readInvite(`  ${link}\n`, signal),
    tagged("Signaling.Expired"),
  );
});

test("data that does not decrypt is refused, including an offer served back as a reply", async (t) => {
  const { relay, signal } = setup(t);
  relay.interference = ({ method, reply }) =>
    method === "GET" && !reply ? carrying("A".repeat(64)) : undefined;
  await assert.rejects(readInvite(link, signal), tagged("Signaling.Tampered"));
  relay.interference = undefined;
  // The right id with another key opens nothing.
  const other = await invite(code(), signal);
  await assert.rejects(
    readInvite(
      other.url.replace(/#.*$/, () => `#${key}`),
      signal,
    ),
    tagged("Signaling.Tampered"),
  );
  const sent = await invite(code(), signal);
  const stored = relay.seen.findLast(({ method }) => method === "PUT")?.body;
  assert.ok(field(stored ?? null));
  await readInvite(sent.url, signal);
  relay.interference = ({ reply }) =>
    reply ? carrying(field(stored ?? null) ?? "") : undefined;
  await assert.rejects(sent.reply, tagged("Signaling.Tampered"));
});

test("a relay that cannot be reached fails, and a dropped poll is asked again", async (t) => {
  const { relay, signal } = setup(t);
  relay.hold = true;
  relay.interference = () => new TypeError("fetch failed");
  await assert.rejects(invite(code(), signal), tagged("Signaling.Unavailable"));
  await assert.rejects(
    readInvite(link, signal),
    tagged("Signaling.Unavailable"),
  );
  relay.interference = () => status(500);
  await assert.rejects(invite(code(), signal), tagged("Signaling.Unavailable"));
  let polls = 0;
  relay.interference = ({ method, reply }) =>
    method === "GET" && reply && ++polls === 1
      ? new TypeError("fetch failed")
      : undefined;
  const sent = await invite(code(), signal);
  await (await readInvite(sent.url, signal)).respond(code());
  assert.equal(await sent.reply, code());
  assert.equal(polls, 2);
});
