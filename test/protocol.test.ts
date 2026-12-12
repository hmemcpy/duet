import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { Effect, Option, Result } from "effect";
import { pack, readCode } from "../src/pair";
import { contribution, openInvite, seal } from "../src/friends";

test("friend replies are locked to one offer and one friend", async () => {
  const friend = { name: "Sam", id: "abcdefghijkl", secret: contribution() };
  const raw = "duet1:offer:" + btoa("test");
  const invite = await seal(friend, raw);
  assert.equal((await openInvite(invite, [friend])).code, raw);
  const reply = await seal(friend, raw.replace("offer", "answer"), invite);
  assert.equal(
    (await openInvite(reply, [friend], invite)).code,
    "duet1:answer:" + btoa("test"),
  );
  await assert.rejects(openInvite(invite, []));
  await assert.rejects(
    openInvite(invite, [{ ...friend, secret: contribution() }]),
  );
  await assert.rejects(openInvite(reply, [friend], await seal(friend, raw)));
  await assert.rejects(openInvite(reply, [friend]));
});
import {
  parseChat,
  parseCommand,
  parseControl,
  parsePlayerEvent,
} from "../src/protocol";

test("only typed, bounded messages reach chat and playback", () => {
  for (const raw of [
    null,
    "{",
    "{}",
    '{"type":"ping","at":1e400}',
    JSON.stringify({ type: "ping", at: 0 }) + " ".repeat(64000),
  ]) {
    assert.ok(Option.isNone(parseControl(raw)));
  }
  const action = { type: "action", time: 0, paused: false, at: 1 };
  assert.deepEqual(
    Option.getOrNull(parseControl(JSON.stringify(action))),
    action,
  );
  assert.ok(
    Option.isNone(parseControl(JSON.stringify({ ...action, time: -1 }))),
  );
  assert.ok(
    Option.isNone(parseChat(JSON.stringify({ text: "x".repeat(1501) }))),
  );
  assert.ok(
    Option.isNone(
      parseChat(
        JSON.stringify({ text: "", image: "https://example.org/image" }),
      ),
    ),
  );
  assert.ok(Option.isNone(parsePlayerEvent({ type: "frames", frames: [] })));
  assert.ok(
    Option.isNone(parsePlayerEvent({ ...action, stalled: false, time: NaN })),
  );
  const command = { type: "apply", time: null, paused: true, rate: 1 };
  assert.ok(Option.isSome(parseCommand(command)));
  for (const rate of [0, 2.01, Infinity, "1"])
    assert.ok(Option.isNone(parseCommand({ ...command, rate })));
});

test("call messages require a known device, boolean state and call ID", () => {
  const device = {
    type: "call",
    event: "device",
    id: crypto.randomUUID(),
    kind: "audio",
    on: false,
  };
  assert.ok(Option.isSome(parseControl(JSON.stringify(device))));
  for (const bad of [
    { kind: "screen" },
    { on: "false" },
    { id: "bad" },
    { event: "offer", sdp: "" },
    { event: "ice", candidate: {} },
  ]) {
    assert.ok(
      Option.isNone(parseControl(JSON.stringify({ ...device, ...bad }))),
    );
  }
});

test("pairing accepts data only and bounds decompressed input", async () => {
  const code = (s: string) =>
    "duet1:offer:" + deflateSync(s).toString("base64");
  const data = "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
  const example =
    data +
    "a=setup:actpass\r\na=mid:0\r\na=unknown:42\r\na=sctp-port:5000\r\na=max-message-size:262144\r\n";
  assert.ok(code(pack(example)).length < code(example).length);
  assert.equal(
    (await Effect.runPromise(readCode(code(pack(example)), "offer", true))).sdp,
    example,
  );
  const decode = (raw: unknown) =>
    Effect.runPromise(Effect.result(readCode(raw, "offer")));
  assert.ok(Result.isSuccess(await decode(code(data))));
  for (const raw of [
    null,
    "duet1:offer:###",
    code(data).replace("offer", "answer"),
    code(data + "m=audio 9 RTP/AVP 0\r\n"),
    code(data + "x".repeat(32000)),
  ]) {
    assert.ok(Result.isFailure(await decode(raw)));
  }
});
