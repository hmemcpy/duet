# Duet

Watch a video with a friend. Pause to talk about a scene and it pauses for both of you. Rewind a few seconds and your friend sees the bit you meant.

Chat, draw on a still frame or start a call beside the video. Your mic and camera stay off until you turn them on.

![Duet chat beside NASA’s Earthrise on YouTube, with the shared frame and player both at 5:21](docs/youtube.jpg)

## Get started

Both of you need Duet in Chrome and access to the same video. You each stream it from the original site and choose your own subtitles, volume and picture quality.

1. Enter the name your friend will see, click **Save name**, then **Done**.
2. Open the same video and click **Duet** in Chrome’s toolbar.
3. Choose **Invite someone** → **Copy invite** and send it in a private chat.
4. Your friend chooses **I have an invitation**, pastes it, clicks **Create reply** and sends the reply back.
5. Paste their reply and click **Watch together**. Keep both side panels open while you watch.

Move over the video to share a frame. The camera lets you preview it first. The paper plane sends it immediately.

Duet connects your browsers directly over encrypted WebRTC. No Duet account needed. Invitations and replies can contain IP addresses, so share them privately. [Privacy policy](PRIVACY.md)

## Install from a ZIP or source

Extract the [release ZIP](https://github.com/hmemcpy/duet/releases) or build from source with Node.js 26 and `npm ci && npm run build`.

Open `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select the folder containing `manifest.json` (`extension/` for a source build).

Duet needs **Site access → On all sites** because the player can load from a different site than the page you’re watching.

[Setup](docs/settings.png) · [Invitation](docs/watch.png) · [Incoming call](docs/call.jpg) · [Design notes](docs/design.md) · [Store listing and releases](docs/store/README.md)
