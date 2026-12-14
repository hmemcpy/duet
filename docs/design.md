# Watching together

The [homepage](https://getduet.link/) and [store listing](store/README.md) use the mint double-play mark and the moonlit lake. The store uses original kitten art throughout. The homepage and repository use the movie example. The profile page keeps the smiling portrait. Only the homepage footer and guest join preview animate the lake.

Run `npm run build` to sync the lake artwork from the homepage into the extension. Run `node scripts/social.mjs` with `CHROME` pointing to Chrome for Testing to regenerate the website cards and [repository preview](github-preview.jpg). The repository preview also serves as the README banner.

The panel names the person first and gives each step one main action. The side panel uses Inter on a dark background with the kitten illustrations on entry and invitation screens. The playback card shows the video title, sync state and time. Dragging previews a position locally. Releasing the slider seeks once for both people, preserving play or pause. Arrow keys step one second and the skip buttons move ten seconds. The player stays on the page. Chat can scroll without moving playback controls or the composer. Timing and logs live under **•••**.

Duet asks for a name before the first invitation. All access choices are separate. A device test stops its tracks immediately. Joining a call starts with both devices off.

Share frame opens a local preview. Clicking a shared frame pauses both players at its timestamp. While watching together, move over the video to see the toolbar. The camera opens a private preview in chat. The paper plane sends the current frame immediately and leaves your draft alone. Close the toolbar with × and bring it back with **Show video toolbar** in chat. Hover over a shared image to draw, save or delete your copy.

## Invitations and video links

Each invitation link works once. The sender can include the current video after reviewing its address. The recipient chooses whether to open it. Once connected, either person can offer a new link from **•••**. A received link never navigates a tab without a click.

**Use a code or QR instead** keeps the original offer and reply exchange. Saved friends can use either method. Their pairing key protects the connection details in both cases.

## Calls and diagnostics

The microphone and camera buttons in the header start a call. Both devices start off. The red phone button ends the call without leaving the movie. Settings controls camera data use. The first request for each device opens a dedicated permission page if Chrome needs to ask. Allowing access never starts broadcasting on its own. Temporary access can expire, so each attempt checks again. The lower data setting targets 320 × 180 at 12 fps and caps the camera sender at 180 kbps. Normal mode targets 640 × 360 at 20 fps with an 800 kbps cap. These limits apply to your camera only.

Both connections allow 12 seconds to recover after a temporary disconnect. Each panel logs a short session ID, periodic round-trip estimates, playback drift and available call statistics. Settings lets you export or clear the local log after closing the panel.

## New messages use the existing control channel

- `profile` carries a trimmed display name of up to 32 UTF-16 units. Effect Schema rejects blank names, controls and directional overrides. The panel renders names as text.
- `typing` carries only `active`. While writing, the sender refreshes at most once every 1.2 seconds. Clearing, sending or staying idle for 2.5 seconds stops the indicator. The receiver clears it after 4.5 seconds without a refresh.
- `leave` distinguishes a deliberate exit from a lost connection. A temporary disconnect gets 12 seconds to recover. A failed connection needs a fresh invitation.

The invitation format, playback messages, chat and separate call negotiation stay compatible. Older readers ignore unknown messages. Without a profile, Duet uses the saved nickname or a generic label. Without a leave message, it reports a disconnect.

## Discovery depends on Chrome access

Duet requires website access at installation so it can reach players embedded from other sites. If Chrome restricts access, the panel directs the user to restore it before pairing. The content script looks for visible, finite videos at least 160 × 90 pixels in each frame. It favors larger, playing videos. A page can contain several frames, and ads or custom players can fool the selection. Discovery alone never opens a session or sends a frame.

## Reproducing the connection tests

Run `DUET_NETWORK=1 npm test` with Chrome for Testing and FFmpeg. The two profiles exchange messages under 700 ms and 1,400 ms of simulated latency. The test drops all packets until Chrome detects a disconnect, restores the network and checks playback.

For a local invitation test, use a disposable copy of the extension. In that copy, set `joinOrigin` in `src/signaling.ts` to `http://localhost:8787` and use `http://localhost/join/*` in both the invitation content script and the externally connectable matches in the extension manifest. Run `npm ci && npm test && npm run dev -- --local --ip 127.0.0.1 --port 8787` in `worker/`. From the project root, run `DUET_LINK_TEST=1 npm test` for clipboard pairing and `DUET_LINK_TEST=1 DUET_BRIDGE_TEST=1 npm test` for the native panel. The second test clicks Join on the real invitation page with an unpacked extension and accepts the preview in the native side panel.

Keep localhost out of the packaged manifest. Enable public invitations only when the client origin and the manifest match the deployed HTTPS host.
