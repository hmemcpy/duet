import { Effect, Schema } from "effect";
import { Language } from "./preferences";
import { automaticPopup, Site, socialSite } from "./popup";
import { inVideo, overlay } from "./overlay";
import { findVideo } from "./video";

declare global {
  interface Window {
    duetDiscovery?: () => void;
  }
}

const ancestors = location.ancestorOrigins;
const site = Schema.decodeUnknownOption(Site)(
  ancestors[ancestors.length - 1] ?? location.origin,
);
if (!window.duetDiscovery && site._tag === "Some") discover(site.value);

function discover(site: typeof Site.Type) {
  const key = "hide:" + site;
  const bar = overlay();
  let pending = 0;
  function dismiss() {
    cancelAnimationFrame(pending);
    bar.hide();
  }
  window.duetDiscovery = dismiss;
  const open = document.createElement("button"),
    hide = document.createElement("button");
  hide.textContent = "×";
  bar.root.append(open, hide);
  let russian = false,
    always = false;
  function hover(e: PointerEvent) {
    if (!e.isTrusted || window.duetPlayer || e.target === bar.host) return;
    cancelAnimationFrame(pending);
    pending = requestAnimationFrame(() => {
      const video = document.querySelectorAll("video")[findVideo().index];
      if (!video || !inVideo(video, e) || (!always && !automaticPopup(video)))
        return bar.hide();
      bar.show(video);
    });
  }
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
      ...prefs,
      allowed: yield* Schema.decodeUnknownEffect(Schema.Boolean)(allowed),
    };
  });
  let revision = 0;
  async function refresh() {
    const current = ++revision;
    const result = await Effect.runPromise(Effect.option(read()));
    if (current !== revision) return;
    window.removeEventListener("pointermove", hover, true);
    dismiss();
    if (result._tag === "None") return;
    const prefs = result.value;
    if (!prefs.allowed || prefs.hidden || prefs.floating === false) return;
    always = prefs.hidden === false;
    if (!always && socialSite(site)) return;
    russian = (prefs.language || navigator.language).startsWith("ru");
    open.textContent = russian ? "▶ Смотреть вместе" : "▶ Watch together";
    hide.title = russian ? "Скрыть на этом сайте" : "Hide on this site";
    hide.setAttribute("aria-label", hide.title);
    window.addEventListener("pointermove", hover, true);
  }
  open.onclick = async (e) => {
    if (!e.isTrusted) return;
    if (await chrome.runtime.sendMessage("watch")) bar.hide();
    else
      open.textContent = russian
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
  for (const event of [
    "scroll",
    "resize",
    "visibilitychange",
    "fullscreenchange",
  ])
    window.addEventListener(event, dismiss, true);
  void refresh();
}
