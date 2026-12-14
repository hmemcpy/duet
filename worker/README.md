# Duet signaling worker

The Cloudflare Worker serves the website, the demo video and one-time invitation links. The invitation service handles encrypted offers and replies for up to five minutes. Playback control, chat and calls go directly between browsers.

It is live at `https://getduet.link`. The protocol, the API and the privacy contract are in [docs/signaling.md](../docs/signaling.md).

## Homepage

The static homepage lives in `worker/public/`. Wrangler serves the static files. The Worker handles byte ranges for `/duet.mp4` and routes for `/join/<id>` and `/inv/<id>`. Keep invitation paths out of the static directory.

The browser button is disabled until launch. Its icon and label come from `public/site.js`. The homepage and invitation page are in English. Language selection lives in the extension.

## Run

```sh
npm ci
npm run dev
```

This serves `http://localhost:8787`. The extension client in `../src/signaling.ts` points at the live relay, so [docs/signaling.md](../docs/signaling.md#run-and-test-locally) explains how to test a local relay through it.

## Test

```sh
npm test
```

It type-checks, runs the relay inside the Workers runtime with Vitest, and runs the extension client and the landing page script on Node with `tsx --test`.

## Deploy

```sh
npx wrangler deploy
```

This publishes `duet-signaling` to `https://getduet.link`. The first deploy applied the Durable Object migration `v1`, which created the `Invitation` class with SQLite storage. Give any new class a new migration tag.

## Isolation

[`wrangler.jsonc`](wrangler.jsonc) declares one worker and one Durable Object namespace. Its only custom domain is `getduet.link`. The workers.dev endpoint remains enabled for previous trial builds. Observability is off. No bindings are shared with other projects.

`wrangler types` generates `worker-configuration.d.ts`. Run it again after changing `wrangler.jsonc`.
