// Also passed to executeScript. Keep this function self-contained.
export function findVideo() {
  let score = 0,
    index = -1;
  document.querySelectorAll("video").forEach((video, i) => {
    if (
      !video.readyState ||
      !Number.isFinite(video.duration) ||
      video.duration <= 0 ||
      video.error ||
      (video.loop && video.muted && !video.controls) ||
      video.closest(
        '[hidden],[aria-hidden="true"],.ad-showing,[data-ad-slot],.video-ad',
      )
    )
      return;
    const rect = video.getBoundingClientRect();
    const width = Math.min(innerWidth, rect.right) - Math.max(0, rect.left);
    const height = Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top);
    if (
      width < 160 ||
      height < 90 ||
      getComputedStyle(video).visibility !== "visible"
    )
      return;
    for (let el: HTMLElement | null = video; el; el = el.parentElement)
      if (getComputedStyle(el).opacity === "0") return;
    const area = width * height * (video.paused ? 1 : 1.5);
    if (area > score) {
      score = area;
      index = i;
    }
  });
  return { index, score };
}
