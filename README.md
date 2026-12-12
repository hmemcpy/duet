# Duet

A Chrome extension for two people watching the same web video together.
Playback controls, chat, and shared frames travel **directly between the two
browsers** over an encrypted WebRTC data channel. The video itself never
leaves your machine: each person streams it from the source, with their own
account, audio language, quality, and volume.

No accounts. No server. No relay.

## Install

1. Extract the install ZIP. If building from source instead, use Node.js 26 and run `npm ci && npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
3. Choose the folder containing `manifest.json`: `Duet` from the install ZIP or `extension` from the build. Keep that folder in place.
4. Repeat on your partner's browser.

## Watch together

1. Both of you open the same video page.
2. One clicks the Duet toolbar icon, then **Create an invite** and **Copy invite**. Choose **Show QR code** for the image instead.
3. Send it to your partner over Telegram or any private channel. They press
   **Join with a code**, scan or paste your code, and send their reply back.
4. You paste their reply. When the panel shows **Direct • 2 online**, press
   play on either screen.

The connection is point-to-point. If a network or VPN blocks WebRTC, pairing
fails loudly — Duet never falls back to a relay that could carry your traffic.

Codes contain your network addresses (the same ones any website sees).
Exchange them only with the person you're watching with.

## Watch again with a friend

Once connected, choose **Add friend** and give your partner a local name. They choose **Add back as a friend** and name you too. Both people must save before leaving. Only add someone you trust after exchanging the first codes privately.

Next time, click **Invite** beside the name and send the encrypted invite. Your friend pastes it on the home screen and sends the automatically prepared reply. Paste the reply to connect. Each code expires after ten minutes. Both messages are still needed because no server passes them between you. **Forget** removes the saved pairing on this device. Use the full exchange again if either person loses it.

## What syncs

Play, pause, and seeking stay together within a fraction of a second: every
second the panel exchanges positions and nudges playback rate by up to 2–5%
to absorb drift, with a hard resync past 750 ms. If one side buffers, both
pause until playback resumes. Volume, subtitles, audio language, and quality
stay personal — changing them never interrupts your partner.

## The side panel

- Choose **Start call** and wait for your partner to join. Each person starts with the mic and camera off. Turn on either device separately and allow Chrome access when prompted. **End call** stops both devices without ending playback or chat.
- **Chat** between the two of you, encrypted in transit, kept in memory only.
- **Capture & send** shares the current video frame immediately. Your unfinished message and drawings stay private.
- Hover over or right-click a shared screenshot to draw on a copy, save it, or delete it from your own chat. Deleting leaves any caption intact.
- **Preview** grabs the current frame; annotate it by dragging on the
  canvas and send it to the chat. A timestamp button under each message pauses
  both players at that exact moment of the film.
- **Keep last 15 seconds of stills** builds a local, on-device filmstrip of
  recent frames — scrub back to the moment you missed without rewinding.
- Connection line shows round-trip latency and playback drift.

Videos that use DRM or forbid canvas access can't be captured; Duet tells you
instead of sharing a black frame.

## How it's built

- `src/protocol.ts` uses Effect Schema to parse unknown messages and derive their TypeScript types.
- `src/pair.ts` handles QR codes and limits pairing to data channels. `src/calls.ts` negotiates a separate WebRTC connection after acceptance.
- `src/panel.ts`, `src/player.ts`, `src/access.ts` and `src/worker.ts` build into the scripts Chrome loads from `extension/`.

`npm run check` runs strict TypeScript checks. For `npm test`, install FFmpeg and set `CHROME` to the path of a recent Chrome executable. Tests cover malformed input and two isolated Chrome profiles using a generated video, fake media devices and controlled permission denials and grants. They open the panel HTML in a tab and do not test native prompts or the browser's side panel frame.

## Device access

If Chrome blocks capture, choose **Set up device access** in the call or right-click Duet and choose **Options**. Test each device separately and allow access when prompted. Tests stop capture immediately and never share media. Return to your call and click Mic or Camera to start sharing.

## Limitations

- Both people need access to the page — Duet syncs state, it doesn't stream.
- For an embedded player, start the video first and grant access only to its listed site. Restricted pages, protected playback and nonstandard players may not work.
- Strict VPNs or carrier NATs that block WebRTC will prevent pairing.
