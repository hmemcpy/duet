import { Effect, Schema } from "effect";
import { Language } from "./preferences";
import { findVideo } from "./video";

declare global {
  interface Window {
    duetDiscovery?: boolean;
  }
}
if (!window.duetDiscovery) {
  window.duetDiscovery = true;
  void discover();
}

async function discover() {
  const key = "hide:" + location.origin;
  const host = document.createElement("div");
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `<style>:host{all:initial;position:fixed!important;z-index:2147483647!important;display:flex!important;background:#18201f!important;border:1px solid #63706d!important;border-radius:7px!important;overflow:hidden!important}button{font:600 13px system-ui;color:#eaf6f2;background:none;border:none;padding:7px;cursor:pointer}button:hover,button:focus-visible{background:#324b44;outline:1px solid #85e5ca;outline-offset:-2px}b{color:#85e5ca}</style><button><b aria-hidden="true">▶</b> <span></span></button><button>×</button>`;
  const [open, hide] = root.querySelectorAll("button");
  const text = root.querySelector("span");
  if (!open || !hide || !text) return;
  let pending = false,
    enabled = false,
    russian = false;
  const observer = new MutationObserver(schedule);
  const resize = new ResizeObserver(schedule);
  function schedule() {
    if (!enabled || pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (!enabled || document.fullscreenElement || document.hidden)
        return host.remove();
      const videos = document.querySelectorAll("video");
      for (const candidate of videos) resize.observe(candidate);
      const video = videos[findVideo().index];
      if (!video) return host.remove();
      const rect = video.getBoundingClientRect();
      host.style.setProperty(
        "top",
        Math.max(4, rect.top + 10) + "px",
        "important",
      );
      host.style.setProperty(
        "right",
        Math.max(4, innerWidth - rect.right + 10) + "px",
        "important",
      );
      if (!host.isConnected) document.documentElement.append(host);
    });
  }
  const events = [
    "resize",
    "scroll",
    "loadedmetadata",
    "play",
    "pause",
    "emptied",
    "fullscreenchange",
    "visibilitychange",
  ];
  const settings = Schema.Struct({
    hidden: Schema.optional(Schema.Boolean),
    floating: Schema.optional(Schema.Boolean),
    language: Schema.optional(Language),
  });
  const read = Effect.fn("Discovery.read")(function* () {
    const raw = yield* Effect.tryPromise(() =>
      chrome.storage.local.get([key, "floating", "language"]),
    );
    const prefs = yield* Schema.decodeUnknownEffect(settings)({
      ...raw,
      hidden: raw[key],
    });
    const allowed = yield* Effect.tryPromise(() =>
      chrome.runtime.sendMessage<unknown, unknown>("allowed"),
    );
    return {
      language: prefs.language,
      enabled: !prefs.hidden && prefs.floating !== false && allowed === true,
    };
  });
  let revision = 0;
  const refresh = async () => {
    const current = ++revision;
    const prefs = await Effect.runPromise(
      read().pipe(
        Effect.orElseSucceed(() => ({ language: undefined, enabled: false })),
      ),
    );
    if (current !== revision) return;
    russian =
      prefs.language === "ru" ||
      (!prefs.language && navigator.language.startsWith("ru"));
    text.textContent = russian ? "Смотреть вместе" : "Watch together";
    hide.title = russian ? "Скрыть на этом сайте" : "Hide on this site";
    hide.setAttribute("aria-label", hide.title);
    enabled = prefs.enabled;
    for (const event of events) {
      if (enabled) window.addEventListener(event, schedule, true);
      else window.removeEventListener(event, schedule, true);
    }
    if (!enabled) {
      observer.disconnect();
      resize.disconnect();
      host.remove();
      return;
    }
    observer.observe(document.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["hidden", "class", "src", "aria-hidden"],
    });
    resize.observe(document.documentElement);
    schedule();
  };
  open.onclick = async (e) => {
    if (!e.isTrusted) return;
    if (await chrome.runtime.sendMessage("watch")) {
      enabled = false;
      host.remove();
    } else
      text.textContent = russian
        ? "Нажмите Duet в Chrome"
        : "Click Duet in Chrome";
  };
  hide.onclick = (e) => {
    if (e.isTrusted) void chrome.storage.local.set({ [key]: true });
  };
  chrome.storage.onChanged.addListener((changes) => {
    if (
      [key, "floating", "language", "accessChanged"].some((k) => k in changes)
    )
      void refresh();
  });
  await refresh();
}
