import { clearLog, downloadLog, record } from "./diagnostics";
import { Effect, Layer, Result, Schema } from "effect";
import { BrowserHost } from "effect/ui/html";
import { acquire } from "./device";
import { element as $, field } from "./dom";
import { Profile } from "./profile";
import { Site } from "./popup";
import {
  Language,
  openSiteSettings,
  readSettings,
  saveSettings,
  websiteAccess,
} from "./preferences";
import { localize, t } from "./language";

async function setup() {
  const failed = () => {
    $("logStatus").textContent = t(
      "Couldn’t access the log.",
      "Журнал недоступен.",
    );
  };
  $("download").onclick = () => downloadLog().catch(failed);
  $("clear").onclick = () =>
    clearLog()
      .then(() => {
        $("logStatus").textContent = t("Log cleared.", "Журнал очищен.");
      })
      .catch(failed);
  const prefs = await Effect.runPromise(readSettings);
  localize(prefs.language);
  const request = location.hash.slice(1);
  if (request === "audio" || request === "video") {
    const mic = request === "audio";
    const title = mic
      ? t("Allow microphone access", "Разрешить доступ к микрофону")
      : t("Allow camera access", "Разрешить доступ к камере");
    document.title = title;
    const main = document.createElement("main"),
      heading = document.createElement("h1"),
      detail = document.createElement("p"),
      button = document.createElement("button");
    heading.textContent = title;
    detail.textContent = t(
      "Chrome will ask for permission. Nothing is sent to your friend.",
      "Chrome запросит доступ. Друг ничего не увидит и не услышит.",
    );
    button.textContent = title;
    button.className = "primary";
    main.append(heading, detail, button);
    document.body.replaceChildren(main);
    document.body.hidden = false;
    button.onclick = async () => {
      button.disabled = true;
      const result = await Effect.runPromise(Effect.result(acquire(request)));
      if (Result.isSuccess(result)) {
        for (const track of result.success.getTracks()) track.stop();
        record("permission granted");
        detail.textContent = t(
          "Allowed. Keep this tab open for temporary access. Turn the device on in the call when you’re ready.",
          "Доступ разрешён. Для временного доступа оставьте вкладку открытой. Включите устройство в звонке.",
        );
        button.hidden = true;
      } else {
        record(
          result.failure.blocked ? "permission denied" : "permission failed",
        );
        detail.textContent = result.failure.blocked
          ? t(
              "Allow Duet in Chrome and system settings, then try again.",
              "Разрешите доступ в Chrome и настройках системы.",
            )
          : t(
              "Check your device and try again.",
              "Проверьте устройство и повторите.",
            );
        button.disabled = false;
      }
    };
    return;
  }
  const language = field("language", HTMLSelectElement),
    floating = field("floating", HTMLInputElement);
  const initialName = sessionStorage.getItem("draftName") ?? prefs.name ?? "";
  sessionStorage.removeItem("draftName");
  BrowserHost.mount(Profile, { initialName }, $("profile-root")).pipe(
    Layer.launch,
    Effect.runFork,
  );
  language.value = prefs.language ?? "";
  language.onchange = async () => {
    await Effect.runPromise(
      Schema.decodeUnknownEffect(Language)(language.value).pipe(
        Effect.flatMap((language) => saveSettings({ language })),
      ),
    );
    sessionStorage.setItem("draftName", field("name", HTMLInputElement).value);
    location.reload();
  };
  const lowData = field("lowData", HTMLInputElement);
  lowData.checked = prefs.lowData ?? false;
  lowData.onchange = async () => {
    lowData.disabled = true;
    const saved = await Effect.runPromise(
      Effect.result(saveSettings({ lowData: lowData.checked })),
    );
    if (Result.isFailure(saved)) lowData.checked = !lowData.checked;
    $("qualityError").textContent = Result.isFailure(saved)
      ? t("Couldn’t save this setting.", "Не удалось сохранить настройку.")
      : "";
    lowData.disabled = false;
  };
  floating.checked = prefs.floating !== false;
  floating.onchange = () =>
    Effect.runPromise(saveSettings({ floating: floating.checked }));
  const site = field("site", HTMLSelectElement),
    popup = field("popup", HTMLSelectElement);
  const choices = Schema.Literals(["auto", "always", "never"]);
  async function siteChoices() {
    const saved = new Map<string, boolean>();
    for (const [key, raw] of Object.entries(await chrome.storage.local.get())) {
      if (!key.startsWith("hide:")) continue;
      const value = Schema.decodeUnknownOption(Schema.Boolean)(raw);
      if (value._tag === "Some") saved.set(key.slice(5), value.value);
    }
    const hidden = [...saved]
      .filter(([, hide]) => hide)
      .map(([site]) => "hide:" + site);
    $("restore").hidden = !hidden.length;
    $("restore").onclick = () => chrome.storage.local.remove(hidden);
    if (!field("exceptions", HTMLDetailsElement).open) return;
    const tabs = await chrome.tabs.query({
      currentWindow: true,
      url: ["https://*/*", "http://*/*"],
    });
    const origins = new Set<string>();
    for (const tab of tabs) if (tab.url) origins.add(new URL(tab.url).origin);
    for (const origin of saved.keys()) origins.add(origin);
    const previous = site.value;
    site.replaceChildren();
    for (const value of origins) {
      const origin = Schema.decodeUnknownOption(Site)(value);
      if (origin._tag === "Some")
        site.add(new Option(origin.value, origin.value));
    }
    if (!site.length)
      site.add(new Option(t("Open a website first", "Откройте сайт"), ""));
    else if (origins.has(previous)) site.value = previous;
    function selectSite() {
      const hidden = saved.get(site.value);
      popup.value =
        hidden === true ? "never" : hidden === false ? "always" : "auto";
      popup.disabled = !site.value || !floating.checked;
    }
    site.onchange = selectSite;
    selectSite();
  }
  popup.onchange = () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const origin = yield* Schema.decodeUnknownEffect(Site)(site.value);
        const choice = yield* Schema.decodeUnknownEffect(choices)(popup.value);
        const key = "hide:" + origin;
        yield* Effect.tryPromise(() =>
          choice === "auto"
            ? chrome.storage.local.remove(key)
            : chrome.storage.local.set({ [key]: choice === "never" }),
        );
      }),
    );
  $("exceptions").ontoggle = siteChoices;
  chrome.storage.onChanged.addListener((changes) => {
    if (
      Object.keys(changes).some(
        (k) => k.startsWith("hide:") || k === "floating",
      )
    )
      void siteChoices();
  });
  void siteChoices();
  $("sites").onclick = openSiteSettings;
  async function sites() {
    const allowed = await Effect.runPromise(websiteAccess);
    field("done", HTMLButtonElement).disabled = !allowed;
    $("sites").hidden = allowed;
    $("siteStatus").textContent = allowed
      ? t("Allowed on all websites", "Разрешено на всех сайтах")
      : t(
          "In Chrome, set Site access to “On all sites” to finish setup.",
          "Чтобы завершить настройку, выберите «На всех сайтах» в настройках доступа Chrome.",
        );
  }
  chrome.permissions.onAdded.addListener(sites);
  chrome.permissions.onRemoved.addListener(sites);
  await sites();
  for (const kind of ["audio", "video"] as const) {
    const button = field(kind, HTMLButtonElement),
      status = $(`${kind}Status`),
      settings = $(`${kind}Settings`);
    const device = kind === "audio" ? "microphone" : "camera";
    const permission = await navigator.permissions.query({ name: device });
    function render() {
      settings.hidden = permission.state !== "denied";
      status.textContent = {
        granted: t("Allowed · not tested here", "Разрешено · нет проверки"),
        denied: t(
          "Blocked. Allow Duet in Chrome and check system settings.",
          "Заблокировано. Проверьте разрешения Chrome и системы.",
        ),
        prompt: t("Not yet requested", "Доступ не запрошен"),
      }[permission.state];
    }
    render();
    permission.onchange = () => {
      if (!button.disabled) render();
    };
    settings.onclick = () =>
      chrome.tabs.create({ url: `chrome://settings/content/${device}` });
    button.onclick = async () => {
      button.disabled = true;
      status.textContent = t(
        "Choose Allow if Chrome asks.",
        "Разрешите доступ в Chrome.",
      );
      const result = await Effect.runPromise(Effect.result(acquire(kind)));
      if (Result.isSuccess(result)) {
        for (const track of result.success.getTracks()) track.stop();
        status.textContent = t(
          "Test passed. Capture stopped.",
          "Проверка прошла успешно. Устройство отключено.",
        );
        settings.hidden = true;
      } else {
        settings.hidden = !result.failure.blocked;
        status.textContent = result.failure.blocked
          ? t(
              "Blocked. Check Chrome and system settings, then retry.",
              "Нет доступа. Проверьте настройки Chrome и системы.",
            )
          : t(
              "No device available. Close other apps and try again.",
              "Устройство недоступно. Закройте другие приложения и повторите.",
            );
      }
      button.disabled = false;
    };
  }
  document.body.hidden = false;
}
void setup().catch(() => {
  document.body.hidden = false;
  $("profile-root").textContent = t(
    "Cannot read preferences. Check extension storage.",
    "Не удалось прочитать настройки.",
  );
});
