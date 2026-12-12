# Duet

A Chrome extension for two people watching the same web video together.
Playback controls, chat, and shared frames travel **directly between the two
browsers** over an encrypted WebRTC data channel. The video itself never
leaves your machine: each person streams it from the source, with their own
account, audio language, quality, and volume.

No accounts. No server. No relay.

## Install

1. Install [Node.js](https://nodejs.org) 18+.
2. `npm ci && npm run build`
3. Open `chrome://extensions`, enable **Developer mode**, click **Load
   unpacked**, and select this folder (`duet/extension` is inside the clone).
4. Do the same on your partner's browser.

## Watch together

1. Both of you open the same video page.
2. One clicks the Duet toolbar icon, then **Create an invite** — a QR code and
   text code appear in the side panel.
3. Send it to your partner over Telegram or any private channel. They press
   **Join with a code**, scan or paste your code, and send their reply back.
4. You paste their reply. When the panel shows **Direct • 2 online**, press
   play on either screen.

The connection is point-to-point. If a network or VPN blocks WebRTC, pairing
fails loudly — Duet never falls back to a relay that could carry your traffic.

Codes contain your network addresses (the same ones any website sees).
Exchange them only with the person you're watching with.

## What syncs

Play, pause, and seeking stay together within a fraction of a second: every
second the panel exchanges positions and nudges playback rate by up to 2–5%
to absorb drift, with a hard resync past 750 ms. If one side buffers, both
pause until playback resumes. Volume, subtitles, audio language, and quality
stay personal — changing them never interrupts your partner.

## The side panel

- **Chat** between the two of you, encrypted in transit, kept in memory only.
- **Capture frame** grabs the current frame; annotate it by dragging on the
  canvas and send it to the chat. A timestamp button under each message pauses
  both players at that exact moment of the film.
- **Keep last 15 seconds of stills** builds a local, on-device filmstrip of
  recent frames — scrub back to the moment you missed without rewinding.
- Connection line shows round-trip latency and playback drift.

Videos that use DRM or forbid canvas access can't be captured; Duet tells you
instead of sharing a black frame.

## How it's built

- `extension/` — manifest, worker, side panel (HTML/CSS), landing illustration
- `src/panel.js` — pairing UI, WebRTC session, sync loop, chat
- `src/player.js` — content-script half that attaches to the page's `<video>`
- `src/pair.js` — invite/answer codes (deflate + base64) and QR encode/decode
- `test/duet.test.js` — end-to-end: two isolated Chrome profiles pair by QR,
  sync a real video, exchange an annotated frame

`npm test` runs the full flow against headless Chrome. Only STUN
(Google/Cloudflare public servers) is used to find a direct route.

## Limitations

- Both people need access to the page — Duet syncs state, it doesn't stream.
- Cross-origin `<iframe>` players can't be reached (browser security).
- Strict VPNs or carrier NATs that block WebRTC will prevent pairing.
