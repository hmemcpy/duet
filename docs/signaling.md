# Invitation relay

`worker/` is a Cloudflare Worker that carries one encrypted invitation between two browsers. It replaces the copy-and-paste step of pairing with a link. Manual pairing with a code or QR stays available as the alternative.

The relay carries encrypted connection details. It deletes each message on collection and schedules cleanup for expired invitations. Chat, calls and shared frames go directly between browsers.

The worker is `duet-signaling` and is live at `https://getduet.link`. New invitations use this domain.

## What the relay can see

- The browser picks a random 256-bit key and seals each payload with AES-GCM before anything leaves. The relay stores ciphertext only.
- The link is `<origin>/join/<id>#<key>`. Browsers omit the fragment from HTTP requests.
- Cloudflare sees request times, sizes and network metadata such as IP addresses. The link key stays in the URL fragment. Connection details and any included video address are encrypted.
- Tampering can only break an invitation. The role and the id are authenticated with each payload, so an offer cannot come back as a reply and a payload cannot move to another link.

The `/join` page is code served by the relay, and a browser runs it with the key in its address bar. Clicking **Join** passes the complete link to the extension without making a network request. Its content security policy allows hashed inline scripts and styles plus an embedded icon. Pasting a link into Duet without opening it avoids the page.

## The life of an invitation

1. The inviter seals the offer and stores it with `PUT /inv/<id>`.
2. The friend opens the link or pastes it into Duet. `GET /inv/<id>` hands out the offer once and deletes it.
3. The friend seals the reply and stores it with `PUT /inv/<id>/reply`.
4. The inviter asks for the reply every two seconds. `GET /inv/<id>/reply` hands it out once and deletes the whole invitation.

An alarm deletes whatever is left five minutes after the offer was stored. Every call also checks that deadline, because alarms can fire late. The invitation lives in the object's storage, not its memory, so the object may be evicted at any time.

## HTTP API

An id is 22 base64url characters that the inviter picks at random. Any other path answers `404`. A known path with another method answers `405`.

| Route                 | Does                                                    | Answers                                                              |
| --------------------- | ------------------------------------------------------- | -------------------------------------------------------------------- |
| `PUT /inv/<id>`       | Stores the sealed offer.                                | `201` stored, `409` id already in use, `410` expired                 |
| `GET /inv/<id>`       | Hands out the offer once.                               | `200 {"data":"…"}`, `410` gone                                       |
| `PUT /inv/<id>/reply` | Stores the one reply, after the offer was read.         | `204` stored, `409` offer unread or reply already stored, `410` gone |
| `GET /inv/<id>/reply` | Hands out the reply once, then deletes everything.      | `200 {"data":"…"}`, `404` no reply yet, `410` gone                   |
| `GET /join/<id>`      | Serves the landing page. It never wakes the invitation. | `200`                                                                |
| `GET /`               | Serves the Duet homepage.                       | `200`                                                                |

A `PUT` body that is not `{"data":"<string>"}` answers `400`. One over 87,430 bytes answers `413` and is not kept. `410` means the invitation expired, was completed or never existed. The relay keeps no record of finished invitations, so it cannot tell these apart.

Invitation responses carry `Cache-Control: no-store`. Only the extension's origin gets CORS headers. The extension normally calls the relay with its host permission and needs none.

## Wire format

```
id    = 16 random bytes as base64url, 22 characters
key   = 32 random bytes as base64url, 43 characters, in the link fragment
data  = base64url( IV ‖ ciphertext ), with a 12-byte IV and a 16-byte tag
AAD   = "offer:<id>" for the offer and "reply:<id>" for the reply
```

A payload is a string of at most 65,536 UTF-8 bytes, the 64 KB cap. Sealed, it is at most 87,419 characters of `data`.

## Landing page

`/join/<id>` is an English page with the same dark theme as the extension. It does nothing until the reader clicks **Join**. For an unpacked build, the invitation content script handles a trusted click on **Join** before the page handler runs. It sends the current URL to its own extension without exposing the installation ID. Both handlers use the same sender and URL checks in the service worker.

For the store build, the page sends the message to the published ID:

```js
chrome.runtime.sendMessage("dkafpfehocnaafipnkcmemkfpkfjkghp", {
  type: "duetJoin",
  url: location.href,
});
```

The page then reports that Duet has the invitation. It shows **Copy this link** instead when the extension is missing, rejects, answers `false`, or stays silent for ten seconds. A chat app previewing the link loads the same page and cannot use up the invitation.

The manifest lists the relay so that the message can leave the page:

```json
"externally_connectable": {
  "matches": ["https://getduet.link/join/*"]
}
```

`src/join.ts` turns link invitations on only when that list contains `<protocol>//<hostname>/join/*` for the `joinOrigin` below.

## Client

[`src/signaling.ts`](../src/signaling.ts) adds no dependency to the extension beyond Effect, which it already uses.

```ts
export const joinOrigin: string;
export async function invite(
  offer: string,
  signal: AbortSignal,
): Promise<{ url: string; reply: Promise<string> }>;
export async function readInvite(
  url: string,
  signal: AbortSignal,
): Promise<{ offer: string; respond: (reply: string) => Promise<void> }>;
```

- `joinOrigin` is `https://getduet.link`, so a build from `main` uses the live relay.
- `invite` seals the offer, stores it and returns the link. `reply` resolves with the friend's reply.
- `readInvite` accepts only a complete link from `joinOrigin`. It consumes the offer, so keep the returned `offer` if creating an answer can fail.
- `respond` stores the reply once. It uses the signal passed to `readInvite`.
- Aborting the signal rejects every pending promise at once, cancels the request in flight and stops the poll for a reply.
- A rejected `reply` that nobody awaits is not reported as unhandled.

A rejected promise carries an Error whose `_tag` names the cause:

| `_tag`                  | Meaning                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------- |
| `Signaling.TooLarge`    | The payload is over 64 KiB. Nothing was sent.                                      |
| `Signaling.InvalidLink` | Not a complete link from `joinOrigin`. Nothing was sent.                           |
| `Signaling.Expired`     | The relay answered `410`, or five minutes passed without a reply.                  |
| `Signaling.Tampered`    | Data from the relay did not decrypt with the key in the link.                      |
| `Signaling.Unavailable` | The relay could not be reached or answered with an error. Has `status` or `cause`. |
| `Signaling.Aborted`     | The signal aborted.                                                                |

## Limits

- One reader and one reply for each invitation.
- The inviter sends about 150 requests while it waits, one every two seconds.
- A reply stored in the last two seconds before expiry can be deleted before the inviter collects it. The friend then sees `respond` succeed while the inviter gets `Signaling.Expired`.
- The relay is public and unauthenticated. Anyone can store 64 KiB for five minutes.
- A request that fails to reach the relay during the wait is asked again, so a relay that stays unreachable ends as `Signaling.Expired` after about five minutes.

## Run and test locally

```sh
cd worker
npm ci
npm run dev
```

This serves the relay on `http://localhost:8787`. With it running, the next commands are a full invitation. The payloads here are plain only to show the route behavior:

```sh
ID=$(openssl rand -base64 16 | tr '+/' '-_' | tr -d '=')
curl -s -o /dev/null -w '%{http_code}\n' -X PUT "http://localhost:8787/inv/$ID" \
  -H 'content-type: application/json' -d '{"data":"sealed-offer"}'      # 201
curl -s "http://localhost:8787/inv/$ID"                                 # {"data":"sealed-offer"}
curl -s -o /dev/null -w '%{http_code}\n' "http://localhost:8787/inv/$ID"      # 410, read once
curl -s -o /dev/null -w '%{http_code}\n' -X PUT "http://localhost:8787/inv/$ID/reply" \
  -H 'content-type: application/json' -d '{"data":"sealed-reply"}'     # 204
curl -s "http://localhost:8787/inv/$ID/reply"                           # {"data":"sealed-reply"}, then everything is deleted
```

The same invitation through the real client, from the repository root, uses whichever origin `joinOrigin` names. That is the live relay:

```sh
npx tsx -e '
  import("./src/signaling").then(async ({ invite, readInvite }) => {
    const signal = new AbortController().signal;
    const { url, reply } = await invite("duet1:offer:example", signal);
    const joined = await readInvite(url, signal);
    await joined.respond("duet1:answer:example");
    console.log(joined.offer, await reply);
  });
'
```

To try a local relay through the client or the extension, set `joinOrigin` to `http://localhost:8787` and set both the invitation content script and `externally_connectable.matches` to use `"http://localhost/join/*"`. Match patterns carry no port. Do not ship either change.

The tests run with `npm test` in `worker/`.

## Deploy and isolation

```sh
cd worker && npm ci && npx wrangler deploy
```

This publishes `duet-signaling` to `https://getduet.link`. The first deploy applied the Durable Object migration `v1`, which created the `Invitation` class with SQLite storage (`new_sqlite_classes`). Leave an applied migration as it is and give any new class a new tag.

`wrangler.jsonc` declares one worker and one Durable Object namespace. Its only custom domain is `getduet.link`. The workers.dev endpoint remains enabled for previous trial builds. Observability is off. No bindings are shared with other projects.
