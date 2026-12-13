# Duet

A Chrome extension for two people watching the same web video together.
Playback controls, chat, and shared frames travel **directly between the two
browsers** over an encrypted WebRTC data channel. The video itself never
leaves your machine: each person streams it from the source, with their own
account, audio language, quality, and volume.

No Duet account, pairing server or relay.

![Alex invites a friend, waits for a reply and calls while watching together](docs/watch.png)

## Install

1. Extract the install ZIP. If building from source instead, use Node.js 26 and run `npm ci && npm run build`.
2. Open `chrome://extensions`, enable **Developer mode**, and click **Load unpacked**.
3. Choose the folder containing `manifest.json`: `Duet` from the install ZIP or `extension` from the build. Keep that folder in place.
4. Repeat on your partner's browser.

Duet requires **On all sites** access because a video player can come from a different website than the page you’re watching. If Chrome restricts access, open Duet’s extension settings and change **Site access** to **On all sites**. Camera and microphone access stay separate and optional.

Choose the name your friend will see, then click **Done**. You can change it in **Settings**. Duet follows your browser language or lets you choose English or Russian.

![Duet asks for a name and offers separate website, microphone and camera controls](docs/settings.png)

## Watch together

1. Both of you open the same video and click Duet in Chrome or **Watch together** on the video. Use × to hide that button on this site or turn it off in Settings.
2. Choose **Invite someone**, then **Copy invite**. Send it in a private chat. Keep the panel open.
3. Your friend chooses **I have an invitation**, pastes the invite, creates a reply and sends it back. Either of you can use a QR image instead of text.
4. Paste their reply and choose **Watch together**. Either of you can press play. **Leave** or close the panel to end the session.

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
- Press Enter to send, Shift+Enter for a new line, or **React** for a quick response. Your friend can see when you're typing, never your draft.
- Open **•••** for timing details and a local log export.

Videos that use DRM or forbid canvas access can't be captured; Duet tells you
instead of sharing a black frame.

## How it's built

- `src/home.ts` and `src/profile.ts` use Effect UI for the welcome screen, invitations, saved friends and display name form.
- `src/protocol.ts` uses Effect Schema to parse unknown messages and derive their TypeScript types.
- `src/pair.ts` handles QR codes and limits pairing to data channels. `src/calls.ts` negotiates a separate WebRTC connection after acceptance.
- `src/panel.ts`, `src/player.ts`, `src/access.ts` and `src/worker.ts` build into the scripts Chrome loads from `extension/`.

See [design and protocol notes](docs/design.md) for the interaction rules and compatibility details.

`npm run check` runs strict TypeScript checks. For `npm test`, install FFmpeg and set `CHROME` to Chrome for Testing. The journey uses two isolated profiles, a local video, real WebRTC and browser permission controls. It opens the panel HTML in tabs. Set `DUET_TEST_DEVICES=1` only on a machine where you want the test to use a real microphone and camera.

After building, run `npx tsx --test test/discovery.ts` on a desktop. The test adds, removes and resizes videos, hides and restores the button, then restricts and restores site access in Chrome.

## Release Duet

Use [Release Duet](https://github.com/hmemcpy/duet/actions/workflows/release.yml) on `main`. Pushes and pull requests only run tests. For a new package, enter a higher version such as `1.2` or `1.2.1`.

| Action | Result |
| --- | --- |
| `build-only` (default) | Download the tested ZIP from the run. No repository or store changes. |
| `status` | Check the published and submitted revisions. No version needed. |
| `stage-for-review` | Submit for review and hold the approved update for a separate release. |
| `publish-on-approval` | Submit for review and let Google publish when approved. |
| `publish-approved` | Publish the specified staged version without rebuilding or uploading it. |

Both submission modes record the version on `main`, tag it and attach the tested ZIP to a GitHub Release after the store accepts the submission. A GitHub Release does not mean Google has approved the update. If submission stops midway, check `status` and the dashboard before retrying. The workflow never cancels a submission.

Store actions use [Google Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) and a [publisher service account](https://developer.chrome.com/docs/webstore/service-accounts). Set the repository variables `CWS_PROVIDER` (full provider resource name), `CWS_SERVICE_ACCOUNT` (email) and `CWS_PUBLISHER_ID`. Limit the Google trust rule to this repository, the release workflow on `main` and manual dispatches. Do not store a Google private key.

## Device access

If Chrome blocks capture, choose **Set up device access** in the call or right-click Duet and choose **Options**. Test each device separately and allow access when prompted. Tests stop capture immediately and never share media. Return to your call and click Mic or Camera to start sharing.

## Limitations

- Both people need access to the page — Duet syncs state, it doesn't stream.
- For an embedded player, start the video first. Restricted pages, protected playback and nonstandard players may not work.
- Strict VPNs or carrier NATs that block WebRTC will prevent pairing.
