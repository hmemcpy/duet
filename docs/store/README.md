# Duet • Watch Together

[Existing store item](https://chromewebstore.google.com/detail/dkafpfehocnaafipnkcmemkfpkfjkghp) · [Privacy policy](https://github.com/hmemcpy/duet/blob/main/PRIVACY.md)

Use the **Entertainment** category. Chrome reads the title and short description from [manifest.json](../../extension/manifest.json). Use the English description and screenshots for the global listing. Keep the same item ID.

## Store description

Send a private link and press play. When either of you pauses or rewinds, both players follow.

Each browser plays the movie from the original site. Chat and calls go directly between you over an encrypted connection.

## Review instructions

Install Duet in two Chrome profiles. Allow access to all sites, enter a name in each profile and click Done. Keep both side panels open.

1. Open a video in the first profile. Click **Watch together** on the video, then **Use current tab** in the panel. Check the address and click Copy invite link.
2. Open the link in the second profile. Click **Join**, then **Join and open video**.
3. Pause or rewind in either profile. Both players should follow. Send a message, then open the three-dot menu and choose Leave watch.

No account, microphone or camera is required.

## Permission justifications

- **Single purpose** - Duet keeps the same video in sync for two people watching in separate browsers.
- **sidePanel** - Shows invitations, playback controls, chat and calls beside the video.
- **Host permissions** - A video player can load from a different site than the page. Duet needs HTTP and HTTPS access to find players locally, show the Watch together button and control the selected video. It sends encrypted invitations and replies to getduet.link.
- **scripting** - Runs bundled scripts to find and control the player. Duet previews the selected video locally and captures frames on request or when the viewer enables recent stills.
- **webNavigation** - Finds the frame that contains the video player in the selected tab.
- **storage** - Saves names, language, camera quality, site preferences, pairing keys and diagnostic logs locally. Pending links stay in session storage until the panel reads them or Chrome closes.
- **Remote code** - All executable code ships with the extension. The invitation service exchanges encrypted data.

Check the [privacy policy](../../PRIVACY.md) before certifying disclosures.

## Artwork

Use [128.png](../../extension/icons/128.png) for the store icon, [tile.png](tile.png) for the 440 × 280 promotion and [marquee.png](marquee.png) for the 1400 × 560 promotion. Upload the 1280 × 800 screenshots in order.

1. [Send an invite link](en-1.png)
2. [Press play](en-2.png)
3. [Watch Together](en-3.png)

## Release Duet

Use [Release Duet](https://github.com/hmemcpy/duet/actions/workflows/release.yml) on `main`. Pushes and pull requests only run tests. For a new package, enter a version higher than the current package.

| Action | Result |
| --- | --- |
| `build-only` (default) | Download the tested ZIP from the run. No repository or store changes. |
| `status` | Check the published and submitted revisions. No version needed. |
| `stage-for-review` | Submit for review and hold the approved update for a separate release. |
| `publish-on-approval` | Submit for review and let Google publish when approved. |
| `publish-approved` | Publish the specified staged version without rebuilding or uploading it. |

Both submission modes record the version on `main`, tag it and attach the tested ZIP to a GitHub Release after the store accepts the submission. A GitHub Release does not mean Google has approved the update. If submission stops midway, check `status` and the dashboard before retrying.

Leave `replace_pending` blank to protect an existing submission. Enter the exact pending version only to withdraw it after the new build passes. This loses its place in review even if the replacement upload fails.

Store actions use [Google Workload Identity Federation](https://cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines) and a [publisher service account](https://developer.chrome.com/docs/webstore/service-accounts). Set the repository variables `CWS_PROVIDER` (full provider resource name), `CWS_SERVICE_ACCOUNT` (email) and `CWS_PUBLISHER_ID`. Limit the Google trust rule to this repository, the release workflow on `main` and manual dispatches. Do not store a Google private key.
