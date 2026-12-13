import { Duration, Effect, Option, Schema as S, Schedule } from "effect";

// Not deployed yet, so this is the `wrangler dev` origin. Change it to the
// relay's workers.dev origin after the first deploy.
export const joinOrigin = "http://localhost:8787";

const limit = 65536;
const ttl = 5 * 60 * 1000;
const utf8 = new TextEncoder();

class TooLarge extends S.TaggedError<TooLarge>()("Signaling.TooLarge", {}) {}
class InvalidLink extends S.TaggedError<InvalidLink>()(
  "Signaling.InvalidLink",
  {},
) {}
class Tampered extends S.TaggedError<Tampered>()("Signaling.Tampered", {}) {}
class Expired extends S.TaggedError<Expired>()("Signaling.Expired", {}) {}
class Unavailable extends S.TaggedError<Unavailable>()(
  "Signaling.Unavailable",
  {
    status: S.optionalKey(S.Number),
    cause: S.optionalKey(S.Defect()),
  },
) {}
class Aborted extends S.TaggedError<Aborted>()("Signaling.Aborted", {}) {}

const Payload = S.String.check(
  S.makeFilter((text) => utf8.encode(text).length <= limit),
);
const Id = S.String.check(S.isPattern(/^[A-Za-z0-9_-]{22}$/)).pipe(
  S.brand("InvitationId"),
);
type Id = typeof Id.Type;
const Key = S.String.check(S.isPattern(/^[A-Za-z0-9_-]{43}$/)).pipe(
  S.brand("InvitationKey"),
);
type Key = typeof Key.Type;
const Envelope = S.Struct({ data: S.String });
const Link = /^\/join\/([A-Za-z0-9_-]{22})#([A-Za-z0-9_-]{43})$/;

// String.fromCharCode takes a bounded number of arguments, so long input goes in chunks.
const base64url = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
};
// atob outside the browser does not accept the URL alphabet or missing padding.
const unbase64 = (text: string) =>
  Uint8Array.from(
    atob(
      text
        .replaceAll("-", "+")
        .replaceAll("_", "/")
        .padEnd(Math.ceil(text.length / 4) * 4, "="),
    ),
    (c) => c.charCodeAt(0),
  );

// The role and the invitation id are authenticated with the payload, so the
// relay cannot pass an offer off as a reply or move either to another link.
const context = (role: "offer" | "reply", id: Id) =>
  ({
    name: "AES-GCM",
    additionalData: utf8.encode(`${role}:${id}`),
  }) as const;
const seal = async (
  key: Key,
  role: "offer" | "reply",
  id: Id,
  text: string,
) => {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt(
      { ...context(role, id), iv },
      await importKey(key),
      utf8.encode(text),
    ),
  );
  const bytes = new Uint8Array(iv.length + cipher.length);
  bytes.set(iv);
  bytes.set(cipher, iv.length);
  return base64url(bytes);
};
const open = async (
  key: Key,
  role: "offer" | "reply",
  id: Id,
  data: string,
) => {
  const bytes = unbase64(data);
  const plain = await crypto.subtle.decrypt(
    { ...context(role, id), iv: bytes.subarray(0, 12) },
    await importKey(key),
    bytes.subarray(12),
  );
  return new TextDecoder().decode(plain);
};
const importKey = (key: Key) =>
  crypto.subtle.importKey("raw", unbase64(key), "AES-GCM", false, [
    "encrypt",
    "decrypt",
  ]);

// A promise that fails as Unavailable, unless the caller aborted it. Stopping
// the effect aborts the request through its own signal.
const attempt = <A>(
  signal: AbortSignal,
  run: (own: AbortSignal) => Promise<A>,
) =>
  Effect.tryPromise({
    try: (own) => run(own),
    catch: (cause) =>
      signal.aborted ? new Aborted() : new Unavailable({ cause }),
  });

// Ends the work as soon as the caller aborts, including between two requests.
const untilAborted =
  (signal: AbortSignal) =>
  <A, E>(work: Effect.Effect<A, E>): Effect.Effect<A, E | Aborted> =>
    Effect.raceFirst(
      work,
      Effect.callback<never, Aborted>((resume) => {
        const abort = () => resume(Effect.fail(new Aborted()));
        if (signal.aborted) abort();
        else signal.addEventListener("abort", abort, { once: true });
        return Effect.sync(() => signal.removeEventListener("abort", abort));
      }),
    );

// One request to the relay. A 410 means the invitation has expired or was used.
const request = Effect.fn("Signaling.request")(function* (
  path: string,
  init: RequestInit,
  signal: AbortSignal,
) {
  const response = yield* attempt(signal, (own) =>
    fetch(joinOrigin + path, {
      ...init,
      cache: "no-store",
      signal: AbortSignal.any([signal, own]),
    }),
  );
  if (response.status === 410) return yield* new Expired();
  if (response.status === 413) return yield* new TooLarge();
  if (!response.ok) return yield* new Unavailable({ status: response.status });
  return response;
});

const put = Effect.fn("Signaling.put")(function* (
  path: string,
  data: string,
  signal: AbortSignal,
) {
  yield* request(
    path,
    {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data }),
    },
    signal,
  );
});

const get = Effect.fn("Signaling.get")(function* (
  path: string,
  signal: AbortSignal,
) {
  const response = yield* request(path, { method: "GET" }, signal);
  const text = yield* attempt(signal, () => response.text());
  const envelope = yield* S.decodeUnknownEffect(S.fromJsonString(Envelope))(
    text,
  ).pipe(Effect.mapError(() => new Tampered()));
  return envelope.data;
});

const link = Effect.fn("Signaling.link")(function* (text: string) {
  const url = yield* Effect.try({
    try: () => new URL(text),
    catch: () => new InvalidLink(),
  });
  if (url.origin !== joinOrigin) return yield* new InvalidLink();
  const [, id, key] = Link.exec(url.pathname + url.hash) ?? [];
  const invalid = () => new InvalidLink();
  return {
    id: yield* S.decodeUnknownEffect(Id)(id).pipe(Effect.mapError(invalid)),
    key: yield* S.decodeUnknownEffect(Key)(key).pipe(Effect.mapError(invalid)),
  };
});

const awaitReply = Effect.fn("Signaling.awaitReply")(function* (
  id: Id,
  key: Key,
  signal: AbortSignal,
) {
  const found = yield* get(`/inv/${id}/reply`, signal).pipe(
    // A 404 means no reply yet, and a request that failed to reach the relay is
    // not an answer either. Keep asking until one arrives or the relay says 410.
    Effect.retry({
      schedule: Schedule.spaced("2 seconds"),
      while: (error) => error._tag === "Signaling.Unavailable",
    }),
    // The relay drops everything at five minutes. Ask a little longer, so a
    // reply stored just in time is still collected when the relay is unreachable.
    Effect.timeoutOption(Duration.millis(ttl + 10_000)),
  );
  if (Option.isNone(found)) return yield* new Expired();
  return yield* Effect.tryPromise({
    try: () => open(key, "reply", id, found.value),
    catch: () => new Tampered(),
  });
});

export function invite(offer: string, signal: AbortSignal) {
  return Effect.runPromise(
    Effect.fn("Signaling.invite")(function* () {
      const text = yield* Payload.makeEffect(offer).pipe(
        Effect.mapError(() => new TooLarge()),
      );
      const id = Id.make(base64url(crypto.getRandomValues(new Uint8Array(16))));
      const key = Key.make(
        base64url(crypto.getRandomValues(new Uint8Array(32))),
      );
      const data = yield* Effect.promise(() => seal(key, "offer", id, text));
      yield* put(`/inv/${id}`, data, signal);
      const reply = Effect.runPromise(
        awaitReply(id, key, signal).pipe(untilAborted(signal)),
      );
      // Whoever drops the invitation need not be told that it later expired.
      reply.catch(() => {});
      // The key travels in the fragment only, which browsers never send.
      return { url: `${joinOrigin}/join/${id}#${key}`, reply };
    })().pipe(untilAborted(signal)),
  );
}

export function readInvite(url: string, signal: AbortSignal) {
  return Effect.runPromise(
    Effect.fn("Signaling.readInvite")(function* (text: string) {
      const { id, key } = yield* link(text);
      const data = yield* get(`/inv/${id}`, signal);
      return {
        offer: yield* Effect.tryPromise({
          try: () => open(key, "offer", id, data),
          catch: () => new Tampered(),
        }),
        // One signal covers the whole visit, so the reply stops with it too.
        respond: (answer: string) =>
          Effect.runPromise(
            Effect.fn("Signaling.respond")(function* (reply: string) {
              const text = yield* Payload.makeEffect(reply).pipe(
                Effect.mapError(() => new TooLarge()),
              );
              const sealed = yield* Effect.promise(() =>
                seal(key, "reply", id, text),
              );
              yield* put(`/inv/${id}/reply`, sealed, signal);
            })(answer).pipe(untilAborted(signal)),
          ),
      };
    })(url).pipe(untilAborted(signal)),
  );
}
