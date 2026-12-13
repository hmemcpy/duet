# Duet • Watch together

[Existing store item](https://chromewebstore.google.com/detail/dkafpfehocnaafipnkcmemkfpkfjkghp) · [Privacy policy](https://github.com/hmemcpy/duet/blob/main/PRIVACY.md)

Use the **Entertainment** category. Chrome reads the title and short description from [manifest.json](../../extension/manifest.json). Use the English description and screenshots for the global listing. The Russian translation and images are ready for a localized slot when available. Keep the same item ID.

## English

Movie night with your partner, even when you’re miles apart. Pause to talk or rewind ten seconds to see that scene again. The video moves with you both.

Choose “Use current tab”, check the video address and send your partner the private link. They decide whether to open the video when they join. Keep both panels open while you watch.

Chat, react or draw on a still frame right beside the video. You can start a call whenever you like. Your microphone and camera stay off until you turn each one on.

You each stream the video from the original site, so you both need access to it. Choose your own subtitles, volume and picture quality. Some sites block frame capture.

Duet needs access to all sites because a page can load its player from another site. It finds players locally in your browser. You can hide the “Watch together” button in Settings.

Cloudflare handles encrypted invitations for up to five minutes. Chat and calls travel directly between your browsers. Share invitations and replies privately because they can include IP addresses. Some networks block direct connections.

## Русский

Смотрите видео вдвоём, даже если вы далеко друг от друга. Хотите обсудить сцену или ещё раз посмотреть момент, который пропустили? Поставьте видео на паузу или отмотайте назад. Видео остановится или перемотается у вас обоих.

Нажмите «Использовать текущую вкладку», проверьте адрес видео и отправьте ссылку любимому человеку. При подключении можно выбрать, открывать ли видео. Оставьте обе боковые панели открытыми.

В чате рядом с видео можно переписываться, отправлять реакции и рисовать на кадрах. Можно и созвониться. Микрофон и камера выключены, пока вы сами их не включите по отдельности.

Каждый смотрит видео на исходном сайте, поэтому доступ к нему нужен обоим. Субтитры, громкость и качество каждый выбирает для себя. Некоторые сайты не разрешают сохранять кадры.

Плеер может загружаться с другого сайта, поэтому Duet нужен доступ ко всем сайтам. Поиск плееров происходит в вашем браузере. Кнопку «Смотреть вместе» можно скрыть в настройках.

Cloudflare хранит зашифрованные приглашения до пяти минут. Сообщения и звонки передаются напрямую между браузерами. В приглашении и ответе могут быть IP-адреса, поэтому отправляйте их только в личной переписке. Некоторые сети блокируют прямые соединения.

## Review instructions

Use two browser profiles with Duet installed. Keep site access set to “On all sites”. Enter a different display name in each profile and click Done. Skip device tests. Open the same ordinary HTML5 video in each profile and click Duet in both toolbars. Keep both panels open.

To test a link, choose Use current tab, review the video address, then Copy invite link. Open the link in the second profile and click Join. In the panel, choose Join and open video. Both store and unpacked installations support this flow.

To test manual pairing, start over in both panels.

1. In the first profile, choose Use current tab, then Use a code or QR instead and Copy invite.
2. In the second, choose I have an invitation, paste it and select Create reply. Copy the reply.
3. In the first, paste the reply and click Watch together.
4. Play, pause and seek from either side. Send a chat message. Choose Leave to end the session.

No Duet login or subscription is required. Microphone and camera access are optional.

## Permission justifications

- **Single purpose** - Two people watch the same web video in sync, with chat, reactions, still frames and optional calls alongside the video.
- **sidePanel** - Keeps the invitation, reply, playback controls, chat and optional call controls beside the selected video.
- **Host permissions** - A page can embed a video from a different origin. Duet needs HTTP and HTTPS access to discover players across sites and frames, show the Watch together button and control the selected player. Discovery runs locally. Link invitations send encrypted connection details to the Duet Worker on Cloudflare. A user can hide the button per site or disable it in Settings.
- **scripting** - Runs packaged scripts to detect players, apply playback controls and capture supported frames when the user requests a still or enables recent stills.
- **webNavigation** - Locates frames within the selected tab so Duet can find an embedded player.
- **storage** - Saves the display name, language, button preferences, hidden sites and mutually saved friendships locally, including pairing keys for encrypted return invitations. A pending link stays in session storage until the panel reads it or the browser exits.

Remove the old activeTab justification. The extension uses packaged code. Check the [privacy policy](../../PRIVACY.md) against the submitted version before certifying disclosures. It covers shared names, communications, website content and network information including IP addresses.

## Artwork

Use [128.png](../../extension/icons/128.png) for the store icon, [tile.png](tile.png) for the 440 × 280 promotion and [marquee.png](marquee.png) for the 1400 × 560 promotion. Upload the 1280 × 800 screenshots in order.

| Language | Watch together | Exchange an invitation | Chat during playback |
| --- | --- | --- | --- |
| English | [1](en-1.png) | [2](en-2.png) | [3](en-3.png) |
| Russian | [1](ru-1.png) | [2](ru-2.png) | [3](ru-3.png) |

## Release Duet

Use [Release Duet](https://github.com/hmemcpy/duet/actions/workflows/release.yml) on `main`. Pushes and pull requests only run tests. For a new package, enter a higher version such as `1.2` or `1.2.1`.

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
