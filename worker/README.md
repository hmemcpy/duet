# Duet signaling worker

A Cloudflare Worker that carries one encrypted invitation between two browsers for up to five minutes. It replaces the copy-and-paste step of pairing with a link. Signaling only: no accounts, no media, no logging, and it cannot read what it holds.

It is live at `https://duet-signaling.hmemcpy.workers.dev`. The protocol, the API and the privacy contract are in [docs/signaling.md](../docs/signaling.md).

## Run

```sh
npm ci
npm run dev
```

This serves `http://localhost:8787`. The extension client in `src/signaling.ts` points at the live relay, so [docs/signaling.md](../docs/signaling.md#run-and-test-locally) explains how to test a local relay through it.

## Test

```sh
npm test
```

It type-checks, runs the relay inside the Workers runtime with Vitest, and runs the extension client and the landing page script on Node with `tsx --test`.

## Deploy

```sh
npx wrangler deploy
```

This publishes `duet-signaling` to `https://duet-signaling.hmemcpy.workers.dev`. The first deploy applied the Durable Object migration `v1`, which created the `Invitation` class with SQLite storage. Give any new class a new migration tag.

## Isolation

[`wrangler.jsonc`](wrangler.jsonc) declares one worker and one Durable Object namespace. It has no routes, zones, variables, secrets, KV, R2, D1 or service bindings, and observability is off, so the worker shares nothing with any other project on the account.

`wrangler types` generates `worker-configuration.d.ts`. Run it again after changing `wrangler.jsonc`.
