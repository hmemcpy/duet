import { Schema } from "effect";

export const Site = Schema.String.check(
  Schema.makeFilter(
    (value) =>
      /^https?:\/\//.test(value) &&
      URL.canParse(value) &&
      new URL(value).origin === value,
  ),
).pipe(Schema.brand("Site"));

export function socialSite(site: typeof Site.Type) {
  return /(^|\.)(x|twitter|facebook|instagram|threads|tiktok|reddit)\.(com|net)$/.test(
    new URL(site).hostname,
  );
}

export function automaticPopup(video: HTMLVideoElement) {
  if (
    /(^|\.)youtube\.com$/.test(location.hostname) &&
    location.pathname.startsWith("/shorts/")
  )
    return false;
  if (
    video.loop ||
    video.duration < 60 ||
    video.closest('article,[role="feed"],[role="article"]')
  )
    return false;
  const { width, height } = video.getBoundingClientRect();
  const coverage = (width * height) / (innerWidth * innerHeight);
  if (width < Math.min(360, innerWidth * 0.8) || height < 160) return false;
  if (video.muted && video.autoplay && !video.controls) return false;
  for (const other of document.querySelectorAll("video")) {
    if (video === other || !other.readyState) continue;
    const rect = other.getBoundingClientRect();
    if (
      rect.width * rect.height >= width * height * 0.6 &&
      rect.bottom > 0 &&
      rect.top < innerHeight
    )
      return false;
  }
  return (
    coverage >= 0.35 ||
    (video.controls && coverage >= 0.15) ||
    (!video.paused && !video.muted)
  );
}
