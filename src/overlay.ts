declare global {
  interface Window {
    duetPlayer?: boolean;
  }
}

export function inVideo(video: HTMLVideoElement, e: PointerEvent) {
  const rect = video.getBoundingClientRect();
  return (
    e.clientX >= rect.left &&
    e.clientX < rect.right &&
    e.clientY >= rect.top &&
    e.clientY < rect.bottom
  );
}

// The player and discovery scripts share Chrome's isolated world, not the page's.
export function overlay() {
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>
    :host{all:initial!important;position:fixed!important;z-index:2147483647!important;display:flex!important;align-items:center!important;background:#142427f5!important;border:1px solid #ffffff38!important;border-radius:11px!important;padding:3px!important;box-shadow:0 2px 12px #0004!important}
    button{display:flex;align-items:center;gap:6px;justify-content:center;border:0;border-radius:7px;background:none;color:#f4fafa;padding:0 8px;min-width:32px;height:32px;font:600 13px system-ui;cursor:pointer;white-space:nowrap}
    :host{top:var(--duet-top)!important;right:var(--duet-right)!important}
    button:first-of-type{color:#85e4c7}button:last-of-type{color:#bcd0d0}
    button:hover,button:focus-visible{background:#345353;outline:1px solid #85e4c7;outline-offset:-1px}
  </style>`;
  let timer = 0;
  function hide() {
    clearTimeout(timer);
    host.remove();
  }
  function idle() {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (
        !host.matches(":hover") &&
        !root.activeElement?.matches(":focus-visible")
      )
        hide();
    }, 2400);
  }
  host.onpointerleave = idle;
  host.addEventListener("focusout", idle);
  function show(video: HTMLVideoElement) {
    const rect = video.getBoundingClientRect();
    const top = Math.max(0, rect.top),
      right = Math.min(innerWidth, rect.right);
    if (
      document.hidden ||
      document.fullscreenElement === video ||
      right - Math.max(0, rect.left) < 160 ||
      Math.min(innerHeight, rect.bottom) - top < 60
    )
      return hide();
    host.style.setProperty("--duet-top", `${top + 8}px`, "important");
    host.style.setProperty(
      "--duet-right",
      `${innerWidth - right + 8}px`,
      "important",
    );
    const parent = document.fullscreenElement ?? document.documentElement;
    if (host.parentNode !== parent) parent.append(host);
    idle();
  }
  return { root, host, show, hide };
}
