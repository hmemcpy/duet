# Duet privacy policy

Duet keeps two video players in sync. Each browser loads the movie from the original website. The browsers exchange playback commands and timing directly. It does not rebroadcast the movie.

## When you invite someone

Duet encrypts the invitation and reply in your browser. A Cloudflare service at getduet.link holds each encrypted message until the other browser collects it. Invitations expire after five minutes. The service rejects expired requests and schedules deletion of any unclaimed data.

The part of the link after `#` contains the decryption key. Browsers omit that part from the web request. Clicking **Join** passes the full link to the extension. Chrome can keep a pending link in session storage until the panel reads it or the browser closes. Duet ignores expired links.

**Send the link privately.** Anyone with the complete link can try to use it. Your browser history, clipboard or messaging app may keep a copy. Manual codes and QR images bypass the invitation service and can contain connection details, including IP addresses. Keep those private too.

If you include a movie or share a different one later, your partner receives the page title and full URL. Check it for private information before sharing. Duet can capture a still for your invitation preview. That still stays on your device. Your partner chooses whether to open the link.

## While you watch

- **Connection.** Duet contacts Google and Cloudflare STUN servers to find a direct route between your browsers. Those servers receive network information including your IP address. Your partner’s browser can also learn your IP address.
- **Chat and frames.** Your display name, typing indicator, messages and frames you send go directly to your partner over encrypted WebRTC. Drafts and unsent drawings stay local. If you enable recent frames, Duet temporarily keeps stills in memory. Closing the panel ends the session. Your partner can save what you send.
- **Calls.** Your microphone and camera start off. You choose when to share your microphone or camera. Chrome may ask for permission. Duet sends the audio and video directly to your partner over encrypted WebRTC. Turning off a device stops its stream. Ending the call stops both. Testing a device in Settings stays local. Duet does not record calls, but your partner could.

## Website access

Duet requests access to HTTP and HTTPS sites because a video can be embedded from another domain. It checks pages and frames locally to find players, display **Watch together**, control the selected video and capture stills. Restricting site access in Chrome prevents new sessions until you restore access.

**Customize by site** lists sites open in the current window and saved choices. **Always show** and **Never show** save the top-level site’s origin in this browser. **Automatic** removes that choice. These choices affect the button only.

Cloudflare serves getduet.link, including the demo and invitation pages. It receives request metadata such as IP addresses, request paths and times. The homepage checks your browser locally to display the appropriate extension button. The site has no analytics scripts or advertising cookies.

## What stays in your browser

- **Settings.** Duet saves your display name, language, camera data preference and button settings in your local browser profile. You can change them in Settings.
- **Saved friends.** If you both agree to save a pairing, Duet stores a local nickname and a shared key. Encrypted return codes include a pairing identifier and creation time. Anyone with the saved key can read that pair’s codes. Forgetting a friend removes your copy of the key. It does not remove theirs.
- **Diagnostics.** Duet keeps up to 5,000 events locally across sessions. The next log write or export removes entries older than 24 hours. Events include UTC times, a short session ID, connection states, network error numbers, device and player access events, and timing measurements. They exclude IP addresses, page URLs, pairing codes, media and messages. **Clear log** deletes the local log. **Export log** saves a text file with the extension version and events. Duet does not upload it.

Removing the extension clears its local data. Downloaded files and copies saved elsewhere remain until you delete them.

Duet uses this information to provide the shared session and does not sell user data. For questions, email [hmemcpy@gmail.com](mailto:hmemcpy@gmail.com).
