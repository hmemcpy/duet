# Duet privacy policy

Duet is a Chrome extension that synchronizes video playback between two people. It does not require an account or use a Duet-operated server.

## What Duet handles

- **Profile and typing.** Duet stores your display name and language choice in this browser. It shares your display name with the person you connect to. While you write, Duet sends a typing indicator. It does not send draft text or unsent frames and drawings.
- **Website access.** Duet requires access to all HTTP and HTTPS sites at installation. It looks for video players locally to show a Watch together button. **Customize by site** lists open websites in this window and saved choices. Always show and Never show store the address bar’s site origin in this browser, even for embedded players. Automatic removes that choice. These settings affect only the button. If you restrict site access in Chrome, you must restore it before starting a new session.
- **Friends.** If both people opt in, Duet stores a nickname and a shared pairing key in the local extension profile until you forget the friend or remove the extension. The nickname stays local. Encrypted return codes include a stable pairing identifier and creation time. Anyone with access to the saved key can read that pair’s codes, so keep sharing them privately. Forgetting a friend does not erase the other person’s copy.
- **Optional calls.** Joining a call does not start capture. Turning on the mic or camera requests access to that device and shares its stream directly with your partner over encrypted WebRTC. Turning it off stops that device. Ending the call stops both. Duet does not record calls. Your partner could record independently.
- **Embedded players.** Duet checks the addresses of frames in the selected tab to locate the player. Access to all sites lets Duet sync and capture frames from a player hosted on a different site without asking for each site separately.
- **Playback information.** Duet accesses the video player in the tab you choose to sync. It exchanges playback state and timing with your watch partner so the two players can stay in sync.
- **Chat and still frames.** The messages and annotated still frames you send go directly to your watch partner over an encrypted WebRTC connection. If you enable the recent-stills feature, Duet keeps the most recent stills in memory in your browser. The underlying video streams separately from its original website in each browser.
- **Network information.** Duet uses Google and Cloudflare STUN servers to help the two browsers establish the direct connection. These services receive the network information needed to respond to the connection request. The invite and reply codes can contain IP addresses and connection details. You choose how and with whom to share those codes.

## Retention and use

Duet keeps the latest 500 connection events in panel memory. Export log saves a local text file with UTC times, extension version, connection states, network error numbers, device and player access events, and timing measurements. It excludes addresses, pairing codes, page URLs, media and messages. Nothing uploads automatically. Leaving, starting over or closing the panel clears the in-memory log. Files you download remain until you delete them.

Duet keeps chat and recent stills in memory during the session. Closing the panel ends the session. Copies you or your partner save, and codes you send through another app, are handled separately by you or that app.

Duet uses this information to provide the shared watch session. The developer does not receive session data or sell user data.

For privacy questions, contact hmemcpy@gmail.com.
