import { Effect, Result, Schema } from "effect";
import { acquire } from "./device";
import { element as $, field } from "./dom";
import { DisplayName } from "./protocol";
import { Language, readSettings, saveSettings } from "./preferences";
import { localize, t } from "./language";

async function setup() {
  const prefs = await Effect.runPromise(readSettings);
  localize(prefs.language);
  const name = field("name", HTMLInputElement),
    language = field("language", HTMLSelectElement),
    floating = field("floating", HTMLInputElement);
  name.value = prefs.name ?? "";
  language.value = prefs.language ?? "";
  language.onchange = async () => {
    await Effect.runPromise(
      Schema.decodeUnknownEffect(Language)(language.value).pipe(
        Effect.flatMap((language) => saveSettings({ language })),
      ),
    );
    sessionStorage.setItem("draftName", name.value);
    location.reload();
  };
  name.value = sessionStorage.getItem("draftName") ?? name.value;
  sessionStorage.removeItem("draftName");
  name.oninput = () => {
    name.setCustomValidity("");
    $("saved").textContent = "";
  };
  async function save() {
    const result = await Effect.runPromise(
      Schema.decodeUnknownEffect(DisplayName)(name.value.trim()).pipe(
        Effect.flatMap((name) => saveSettings({ name })),
        Effect.result,
      ),
    );
    if (Result.isFailure(result)) {
      if (result.failure._tag === "StorageError") {
        $("saved").textContent = t(
          "Could not save. Try again.",
          "Не удалось сохранить. Повторите.",
        );
        return false;
      }
      name.setCustomValidity(
        t("Enter a name up to 32 characters.", "Введите имя до 32 символов."),
      );
      name.reportValidity();
      return false;
    }
    $("saved").textContent = t(
      "Saved on this device. Open a video and click Duet in Chrome.",
      "Сохранено на этом устройстве. Откройте видео и нажмите Duet в Chrome.",
    );
    return true;
  }
  $("profile").onsubmit = (e) => {
    e.preventDefault();
    void save();
  };
  $("done").onclick = async () => {
    if (await save()) window.close();
  };
  floating.checked = prefs.floating !== false;
  floating.onchange = () =>
    Effect.runPromise(saveSettings({ floating: floating.checked }));
  async function hiddenSites() {
    const keys = Object.keys(await chrome.storage.local.get()).filter((k) =>
      k.startsWith("hide:"),
    );
    $("restore").hidden = !keys.length;
    $("restore").onclick = () => chrome.storage.local.remove(keys);
  }
  chrome.storage.onChanged.addListener(hiddenSites);
  void hiddenSites();
  const broad = { origins: ["https://*/*", "http://*/*"] };
  async function sites() {
    const allowed = await chrome.permissions.contains(broad);
    const { origins = [] } = await chrome.permissions.getAll();
    $("siteStatus").textContent = allowed
      ? t("Allowed on all websites", "Разрешено на всех сайтах")
      : origins.length
        ? t("Allowed on selected websites", "Разрешено на выбранных сайтах")
        : t("Only when you click Duet", "Только при нажатии Duet");
    $("sites").textContent = allowed
      ? t("Remove access", "Отозвать доступ")
      : t("Allow all sites", "Разрешить все сайты");
    $("sites").onclick = async () => {
      if (allowed) await chrome.permissions.remove(broad);
      else await chrome.permissions.request(broad);
      await sites();
    };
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
  $("saved").textContent = t(
    "Cannot read preferences. Check extension storage.",
    "Не удалось прочитать настройки.",
  );
});
