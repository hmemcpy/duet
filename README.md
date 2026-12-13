# Duet

Watch a video with a friend. When you pause, it pauses for both of you.

Duet uses a private peer-to-peer connection between your browsers.

![Duet chat beside NASA’s Earthrise on YouTube, with the shared frame and player both at 5:21](docs/youtube.jpg)

## Watch together

Open the same video in Chrome and click **Duet**. Choose **Invite someone** and send the invite to your friend in a private chat. Paste their reply into Duet and click **Watch together**.

[Setup](docs/settings.png) · [Invitation](docs/watch.png) · [Incoming call](docs/call.jpg) · [Privacy](PRIVACY.md)

<details>
<summary>Install from a ZIP or source</summary>

Extract the [release ZIP](https://github.com/hmemcpy/duet/releases) or build from source with Node.js 26 and `npm ci && npm run build`.

Open `chrome://extensions`, enable **Developer mode** and choose **Load unpacked**. Select the folder containing `manifest.json` (`extension/` for a source build).

</details>
