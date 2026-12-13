# Watching together

The panel names the person first and gives each step one main action. A quiet background follows Chrome's light or dark theme. Teal marks actions, and text describes the state so color is never the only cue. The player stays on the page. Chat can scroll without moving playback controls or the composer. Timing and logs live under **•••**.

Duet asks for a name before the first invitation. All access choices are separate. A device test stops its tracks immediately. Joining a call starts with both devices off.

While watching together, move over the video to see the toolbar. The camera opens a private preview in chat. The paper plane sends the current frame immediately and leaves your draft alone. Close the toolbar with × and bring it back with **Show video toolbar** in chat. Hover over a shared image to draw, save or delete your copy.

## The invitation still needs a reply

With no signaling server, each browser needs the other person's connection details. Duet hides the raw text behind a copy button and offers a QR image. A saved friendship encrypts the next exchange but cannot deliver it. The local nickname takes precedence over the shared name. Neither identifies the friend cryptographically. The pairing key still requires contributions from both people.

## New messages use the existing control channel

- `profile` carries a trimmed display name of up to 32 UTF-16 units. Effect Schema rejects blank names, controls and directional overrides. The panel renders names as text.
- `typing` carries only `active`. While writing, the sender refreshes at most once every 1.2 seconds. Clearing, sending or staying idle for 2.5 seconds stops the indicator. The receiver clears it after 4.5 seconds without a refresh.
- `leave` distinguishes a deliberate exit from a lost connection. A temporary disconnect gets 12 seconds to recover. A failed connection needs a fresh invitation.

The invitation format, playback messages, chat and separate call negotiation stay compatible. Older readers ignore unknown messages. Without a profile, Duet uses the saved nickname or a generic label. Without a leave message, it reports a disconnect.

## Discovery depends on Chrome access

Duet requires website access at installation so it can reach players embedded from other sites. If Chrome restricts access, the panel directs the user to restore it before pairing. The content script looks for visible, finite videos at least 160 × 90 pixels in each frame. It favors larger, playing videos. A page can contain several frames, and ads or custom players can fool the selection. Discovery alone never opens a session or sends a frame.
