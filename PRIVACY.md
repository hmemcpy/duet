# Duet privacy policy

Duet is a Chrome extension that synchronizes video playback between two people. No account is required. Link invitations use a temporary connection service on Cloudflare. Manual invitations work without that service.

## What Duet handles

- **Invitations.** If you create a link, Duet encrypts the connection details in your browser. The service handles encrypted invitations and replies for up to five minutes. Cloudflare receives request metadata including IP addresses. The decryption key is in the link fragment. Anyone with the full link can try to join, so send it privately. The link may remain in browser history, clipboard or the app you send it through. Duet can hold a pending invitation in Chrome session storage until the panel reads it or the browser exits. It ignores expired links.
- **Video sharing.** If you include a video in an invitation or share one in the panel, the recipient receives the title and full page address, which can contain private parameters. Check the address before sharing. Opening a shared video contacts the destination site.
- **Profile and typing.** Duet stores your display name and language choice in this browser. It shares your display name with the person you connect to. While you write, Duet sends a typing indicator. It does not send draft text or unsent frames and drawings.
- **Website access.** Duet requires access to all HTTP and HTTPS sites at installation. It looks for video players locally to show a Watch together button. **Customize by site** lists open websites in this window and saved choices. Always show and Never show store the address bar’s site origin in this browser, even for embedded players. Automatic removes that choice. These settings affect only the button. If you restrict site access in Chrome, you must restore it before starting a new session.
- **Friends.** If both people opt in, Duet stores a nickname and a shared pairing key in the local extension profile until you forget the friend or remove the extension. The nickname stays local. Encrypted return codes include a stable pairing identifier and creation time. Anyone with access to the saved key can read that pair’s codes, so keep sharing them privately. Forgetting a friend does not erase the other person’s copy.
- **Optional calls.** Duet saves your camera data preference locally. Joining a call does not start capture. Turning on the mic or camera requests access to that device and shares its stream directly with your partner over encrypted WebRTC. Turning it off stops that device. Ending the call stops both. Duet does not record calls. Your partner could record independently.
- **Embedded players.** Duet checks the addresses of frames in the selected tab to locate the player. Access to all sites lets Duet sync and capture frames from a player hosted on a different site without asking for each site separately.
- **Playback information.** Duet accesses the video player in the tab you choose to sync. The invitation preview stays in your browser. It exchanges playback state and timing with your watch partner so the two players can stay in sync.
- **Chat and still frames.** The messages and annotated still frames you send go directly to your watch partner over an encrypted WebRTC connection. If you enable the recent-stills feature, Duet keeps the most recent stills in memory in your browser. The underlying video streams separately from its original website in each browser.
- **Network information.** Duet uses Google and Cloudflare STUN servers to help the two browsers establish the direct connection. These services receive the network information needed to respond to the connection request. The invite and reply codes can contain IP addresses and connection details. You choose how and with whom to share those codes.

## Retention and use

Duet keeps up to 5,000 diagnostic events locally across sessions. Events older than 24 hours are removed on the next log write or export. You can clear the log in Settings. Export log saves a local text file with UTC times, extension version, connection states, network error numbers, device and player access events, and timing measurements. It excludes addresses, pairing codes, page URLs, media and messages. Duet never uploads these logs. Files you download remain until you delete them.

Duet keeps chat and recent stills in memory during the session. Closing the panel ends the session. Copies you or your partner save, and codes you send through another app, are handled separately by you or that app.

Duet uses this information to provide the shared watch session. The connection service does not carry chat or call media. Duet does not sell user data.

For privacy questions, contact hmemcpy@gmail.com.
