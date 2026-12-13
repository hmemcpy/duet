import { invite, readInvite } from "./signaling";
import { isJoin, linksEnabled } from "./join";
import { localCode, readCode, qrImage, scan } from "./pair";
import { localize, t } from "./language";
import { icon } from "./icons";
import { findVideo } from "./video";
import { videoInTab } from "./selection";
import { BrowserHost } from "effect/ui/html";
import { contacts, Home, HomeMessage } from "./home";
import { openSiteSettings, readSettings, websiteAccess } from "./preferences";
import { typing } from "./presence";
import { Effect, Exit, Option, Schedule, Schema, Scope } from "effect";
import {
  DisplayName,
  VideoLink,
  parseChat,
  parseControl,
  parsePlayerEvent,
  type Control,
  type Command,
  type Frame,
  type Chat,
  type Sample,
} from "./protocol";
import { element as $, field, context2d, chatImage } from "./dom";
import { setupCalls } from "./calls";
import { downloadLog, observe, record, persist } from "./diagnostics";
import {
  contribution,
  friends,
  openInvite,
  remember,
  seal,
  type SavedFriend,
} from "./friends";

record("panel opened");
const more = field("more", HTMLDetailsElement);
document.addEventListener("click", (e) => {
  if (e.target instanceof Node && !more.contains(e.target)) more.open = false;
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") more.open = false;
});
$("settings").onclick = () => chrome.runtime.openOptionsPage();
$("exportLog").onclick = () => {
  more.open = false;
  if (rtt !== undefined) record("latency ms", rtt);
  if (drift !== undefined) record("drift ms", drift);
  void downloadLog().catch(() =>
    notify(t("Log unavailable.", "Журнал недоступен.")),
  );
};

const codeInput = field("code", HTMLTextAreaElement),
  fileInput = field("file", HTMLInputElement),
  accept = field("accept", HTMLButtonElement),
  qr = field("qr", HTMLImageElement);
const historyBox = field("history", HTMLButtonElement),
  scrub = field("scrub", HTMLInputElement),
  message = field("message", HTMLTextAreaElement);
const now = () => performance.now();
const format = (time: number) =>
  `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, "0")}`;
let noticeTimer: ReturnType<typeof setTimeout>;
function notify(text: string) {
  clearTimeout(noticeTimer);
  $("notice").textContent = text;
  $("notice").hidden = false;
  noticeTimer = setTimeout(() => ($("notice").hidden = true), 5000);
}

let host: boolean,
  peer: RTCPeerConnection,
  control: RTCDataChannel,
  chat: RTCDataChannel,
  code: string,
  connected = false;
let calls: ReturnType<typeof setupCalls> | undefined;
let friend: SavedFriend | undefined;
let myName: DisplayName | undefined, sharedName: DisplayName | undefined;
const peerName = () =>
  friend?.name || sharedName || t("Your partner", "Собеседник");
function showPresence() {
  const status = $("status");
  status.title = status.textContent =
    sharedName || friend
      ? peerName()
      : t("Watching together", "Смотрите вместе");
  message.placeholder = t(
    `Message ${peerName()}…`,
    `Сообщение для ${peerName()}…`,
  );
  $("shareHint").textContent = t(
    `Share this tab with ${peerName()}`,
    `Отправить вкладку: ${peerName()}`,
  );
  calls?.draw();
}
const watch = Effect.runSync(Scope.make());
Effect.runPromise(
  Effect.gen(function* () {
    const prefs = yield* readSettings;
    localize(prefs.language);
    icon(
      field("saveFrame", HTMLButtonElement),
      "save",
      t("Save image", "Сохранить"),
    );
    icon(
      field("discard", HTMLButtonElement),
      "close",
      t("Remove preview", "Убрать кадр"),
    );
    function refreshAccess() {
      if (!connected && $("pair").hidden) location.reload();
    }
    chrome.permissions.onAdded.addListener(refreshAccess);
    chrome.permissions.onRemoved.addListener(refreshAccess);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        chrome.permissions.onAdded.removeListener(refreshAccess);
        chrome.permissions.onRemoved.removeListener(refreshAccess);
      }),
    );
    if (!(yield* websiteAccess)) {
      $("restricted").hidden = false;
      $("siteSettings").onclick = openSiteSettings;
      document.body.hidden = false;
      return;
    }
    myName = prefs.name;
    lowData = prefs.lowData ?? false;
    const root = yield* BrowserHost.mountEffect(
      Home,
      { name: myName, people: contacts() },
      $("home"),
      {
        onEmit(event) {
          if (!$("pair").hidden) return;
          switch (event._tag) {
            case "Configure":
              void chrome.runtime.openOptionsPage();
              return;
            case "Join":
              return start(false);
            case "Invite":
              include.checked = event.video;
              if (event.id !== null) {
                friend = friends().find((f) => f.id === event.id);
                if (!friend) return refreshFriends();
              }
              return start(true);
          }
        },
      },
    );
    function refreshFriends() {
      root.send(HomeMessage.UpdatedContacts({ people: contacts() }));
    }
    function checkVideo() {
      if (!connected && $("pair").hidden) root.send(HomeMessage.Focused());
    }
    function settingsChanged(
      changes: Record<string, chrome.storage.StorageChange>,
      area: string,
    ) {
      if (area !== "local") return;
      if (changes.lowData) {
        lowData = changes.lowData.newValue === true;
        calls?.setLowData(lowData);
      }
      if (changes.language && !connected && $("pair").hidden) location.reload();
      if (!changes.name) return;
      const parsed = Schema.decodeUnknownOption(
        Schema.UndefinedOr(DisplayName),
      )(changes.name.newValue);
      if (Option.isNone(parsed)) return;
      myName = parsed.value;
      if (connected && myName) send({ type: "profile", name: myName });
      else if ($("pair").hidden)
        root.send(HomeMessage.ChangedName({ name: myName }));
    }
    function loaded(
      _id: number,
      change: { status?: string },
      tab: chrome.tabs.Tab,
    ) {
      if (tab.active && change.status === "complete") checkVideo();
    }
    chrome.tabs.onUpdated.addListener(loaded);
    chrome.tabs.onActivated.addListener(checkVideo);
    window.addEventListener("focus", checkVideo);
    window.addEventListener("storage", refreshFriends);
    chrome.storage.onChanged.addListener(settingsChanged);
    yield* Effect.addFinalizer(() =>
      Effect.sync(() => {
        chrome.tabs.onUpdated.removeListener(loaded);
        chrome.tabs.onActivated.removeListener(checkVideo);
        window.removeEventListener("focus", checkVideo);
        window.removeEventListener("storage", refreshFriends);
        chrome.storage.onChanged.removeListener(settingsChanged);
      }),
    );
    document.body.hidden = false;
    checkVideo();
    void pendingLinks();
  }).pipe(Scope.provide(watch)),
).catch(() => {
  document.body.hidden = false;
  notify(t("Unable to read settings.", "Не удалось прочитать настройки."));
});
let lowData = false;
let declinedOpening = false;
const InvitePayload = Schema.Struct({
  code: Schema.NonEmptyString.check(Schema.isMaxLength(24000)),
  video: Schema.optionalKey(VideoLink),
});
const lifetime = new AbortController();
window.addEventListener("pagehide", () => lifetime.abort());
let prepared: Awaited<ReturnType<typeof pageInfo>>,
  sharedTab: number | undefined;
let respond: ((answer: string) => Promise<void>) | undefined,
  joinedVideo: VideoLink | undefined;
const include = field("includeVideo", HTMLInputElement),
  linkButton = field("inviteLink", HTMLButtonElement);
const submitCode = (value: string) => {
  codeInput.value = value;
  field("input", HTMLFormElement).requestSubmit();
};
function manual() {
  $("quick").hidden = true;
  $("out").hidden = $("input").hidden = false;
  step(
    t("Send your invitation", "Отправьте приглашение"),
    t(
      "Send the code privately and paste the reply below.",
      "Отправьте код в личном чате и вставьте ответ ниже.",
    ),
  );
}
$("manual").onclick = manual;
// The invitation preview is local. Never include its pixels in the link.
async function previewMovie(target: chrome.scripting.InjectionTarget) {
  const [match] = await chrome.scripting.executeScript({
    target,
    func: findVideo,
  });
  if (!match?.result || match.result.index < 0) return;
  const [shot] = await chrome.scripting.executeScript({
    target,
    args: [match.result.index],
    func: (index: number) => {
      const video = document.querySelectorAll("video")[index];
      if (!video?.videoWidth || video.mediaKeys) return;
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = Math.max(
        1,
        Math.min(640, Math.round((640 * video.videoHeight) / video.videoWidth)),
      );
      canvas
        .getContext("2d")
        ?.drawImage(video, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.82);
    },
  });
  if (shot?.result && include.checked && !$("quick").hidden)
    field("moviePreview", HTMLImageElement).src = shot.result;
}
async function quick() {
  $("out").hidden = $("input").hidden = true;
  $("quick").hidden = false;
  step(
    friend
      ? t(`Invite ${friend.name}`, `Пригласить: ${friend.name}`)
      : t("Invite your partner", "Пригласить на просмотр"),
    t(
      "Send a private link. It works once and expires in 5 minutes.",
      "Отправьте личную ссылку. Она действует один раз в течение 5 минут.",
    ),
  );
  linkButton.disabled = true;
  const page = await pageInfo(invitingTab).catch(() => undefined);
  const selected = page && (await Effect.runPromise(videoInTab(page.id)));
  if (page && selected?._tag === "Found") {
    const updatePreview = () => {
      field("moviePreview", HTMLImageElement).src = "night.svg";
      if (include.checked) void previewMovie(selected.target).catch(() => {});
    };
    include.onchange = updatePreview;
    updatePreview();
    prepared = page;
    $("include").hidden = false;
    $("inviteTitle").textContent = page.video.title;
    $("inviteSite").textContent = page.video.url;
  }
  linkButton.disabled = false;
}
let currentLink = "";
linkButton.onclick = async () => {
  linkButton.disabled = true;
  try {
    if (!currentLink) {
      const selected = include.checked ? prepared : undefined;
      if (
        selected &&
        (await pageInfo(selected.id).catch(() => undefined))?.video.url !==
          selected.video.url
      ) {
        include.checked = false;
        $("include").hidden = true;
        prepared = undefined;
        notify(
          t(
            "The tab changed. Start over to include a video.",
            "Вкладка изменилась. Начните заново, чтобы добавить видео.",
          ),
        );
        return;
      }
      sharedTab = selected?.id;
      include.disabled = true;
      $("manual").hidden = true;
      linkButton.textContent = t("Creating link…", "Создаём ссылку…");
      const ticket = await invite(
        JSON.stringify({ code, video: selected?.video }),
        lifetime.signal,
      );
      currentLink = ticket.url;
      void ticket.reply
        .then((answer) => {
          if (!connected && !lifetime.signal.aborted) {
            $("quick").hidden = true;
            submitCode(answer);
          }
        })
        .catch(() => {
          if (!connected && !lifetime.signal.aborted) linkFailed();
        });
    }
    if (lifetime.signal.aborted || connected) return;
    await navigator.clipboard.writeText(currentLink).catch(() => {
      window.prompt(
        t("Copy the invitation link", "Скопируйте ссылку"),
        currentLink,
      );
    });
    linkButton.textContent = t("Copy link again", "Скопировать ещё раз");
    step(
      t("Waiting for your partner…", "Ждём подключения…"),
      t(
        "Send the link in a private chat. Keep Duet open.",
        "Отправьте ссылку в личном чате. Не закрывайте Duet.",
      ),
    );
  } catch {
    linkFailed();
  } finally {
    linkButton.disabled = false;
  }
};
function linkFailed() {
  if (connected || lifetime.signal.aborted) return;
  $("quick").hidden = $("joinPreview").hidden = true;
  if (host && !currentLink) {
    sharedTab = undefined;
    manual();
    notify(
      t(
        "Link unavailable. Use the private code instead.",
        "Ссылка недоступна. Отправьте код в личном чате.",
      ),
    );
    return;
  }
  lost();
  step(
    t("Link unavailable", "Ссылка недоступна"),
    t(
      "It may have expired or been used. Try a new invitation.",
      "Возможно, срок истёк или ссылка использована. Попробуйте новое приглашение.",
    ),
  );
}
let reading = false;
async function previewLink(url: string) {
  if (
    !myName ||
    connected ||
    reading ||
    !isJoin(url) ||
    (!$("pair").hidden && host)
  )
    return;
  reading = true;
  if ($("pair").hidden) start(false);
  $("input").hidden = true;
  step(t("Opening invitation…", "Открываем приглашение…"), "");
  try {
    const ticket = await readInvite(url, lifetime.signal);
    const invitation = await Effect.runPromise(
      Schema.decodeUnknownEffect(Schema.fromJsonString(InvitePayload))(
        ticket.offer,
      ),
    );
    const video = invitation.video;
    step(
      t("Join your partner?", "Присоединиться?"),
      t(
        "Only join someone you trust. A direct connection can reveal your IP address.",
        "Принимайте приглашения только от знакомых. При прямом подключении виден ваш IP-адрес.",
      ),
    );
    $("joinPreview").hidden = false;
    $("joinTitle").textContent = video?.title ?? "";
    $("joinSite").textContent = video?.url ?? "";
    $("joinOnly").hidden = !video;
    $("joinNow").textContent = video
      ? t("Join and open video", "Войти и открыть видео")
      : t("Join", "Войти");
    const join = (open: boolean) => {
      $("joinPreview").hidden = true;
      joinedVideo = open ? video : undefined;
      declinedOpening = !open && !!video;
      respond = ticket.respond;
      submitCode(invitation.code);
    };
    $("joinNow").onclick = () => join(true);
    $("joinOnly").onclick = () => join(false);
  } catch {
    linkFailed();
  }
}
async function pendingLinks() {
  const id = (await chrome.windows.getCurrent()).id;
  if (id === undefined) return;
  const key = "join-" + id;
  const check = () =>
    navigator.locks.request(key, async () => {
      if (!myName || connected || !$("pair").hidden) return;
      const result = Schema.decodeUnknownOption(
        Schema.Struct({ url: Schema.String, expires: Schema.Number }),
      )((await chrome.storage.session.get(key))[key]);
      if (Option.isNone(result)) return;
      await chrome.storage.session.remove(key);
      if (result.value.expires > Date.now()) void previewLink(result.value.url);
    });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (
      (area === "session" && changes[key]) ||
      (area === "local" && changes.name)
    )
      void check();
  });
  await check();
}

let originalOffer = "";
const nameInput = field("friendName", HTMLInputElement);
let mine:
    { readonly name: DisplayName; readonly contribution: string } | undefined,
  theirs = "";
function friendStatus(text: string) {
  $("friendBar").hidden = false;
  $("friendForm").hidden = $("addFriend").hidden = true;
  $("friendStatus").textContent = text;
  $("friendStatus").hidden = false;
}
async function saveFriend() {
  if (!mine || !theirs || friend) return;
  try {
    friend = await Effect.runPromise(
      remember(
        mine.name,
        host ? mine.contribution : theirs,
        host ? theirs : mine.contribution,
      ),
    );
    if (connected) {
      $("friendBar").hidden = true;
      notify(t(`Saved · ${friend.name}`, `Сохранено · ${friend.name}`));
      showPresence();
    }
  } catch {
    friendStatus(
      t(
        "Could not save this contact on this device.",
        "Не удалось сохранить контакт.",
      ),
    );
  }
}
$("addFriend").onclick = () => {
  more.open = false;
  $("friendBar").hidden = false;
  $("addFriend").hidden = true;
  $("friendForm").hidden = false;
  nameInput.value = sharedName ?? "";
  nameInput.focus();
};
$("cancelFriend").onclick = () => {
  $("friendBar").hidden = !theirs;
  $("addFriend").hidden = false;
  $("friendForm").hidden = true;
};
$("friendForm").onsubmit = (e) => {
  e.preventDefault();
  if (!connected || mine) return;
  const name = Schema.decodeUnknownOption(DisplayName)(nameInput.value.trim());
  if (
    Option.isNone(name) ||
    friends().some((f) => f.name.toLowerCase() === name.value.toLowerCase())
  )
    return notify(t("Choose a different name.", "Выберите другое имя."));
  mine = { name: name.value, contribution: contribution() };
  send({ type: "friend", contribution: mine.contribution });
  friendStatus(
    t(
      "Waiting for your partner to save you too.",
      "Ждём взаимного добавления.",
    ),
  );
  void saveFriend();
};
function step(title: string, hint: string) {
  $("step").textContent = title;
  $("hint").textContent = hint;
}
let invitingTab: number | undefined;
let interruption: number, expiry: number;
let validPingAfter = 0;
let started: number | undefined,
  interrupted = false,
  samples = 0;
function finish() {
  const since = started;
  started = undefined;
  return since === undefined
    ? Promise.resolve()
    : persist("session duration s", Math.round((now() - since) / 1000));
}
window.addEventListener("pagehide", finish);

function start(creator: boolean) {
  record(creator ? "host started" : "guest started");
  host = creator;
  $("home").hidden = true;
  $("pair").hidden = false;
  peer = new RTCPeerConnection({
    iceServers: [
      {
        urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"],
      },
    ],
  });
  observe(peer, "sync");
  control = peer.createDataChannel("controls", { negotiated: true, id: 0 });
  chat = peer.createDataChannel("chat", { negotiated: true, id: 1 });
  for (const [name, channel] of [
    ["control", control],
    ["chat", chat],
  ] as const)
    for (const event of ["open", "close", "error"] as const)
      channel.addEventListener(event, () => record(`${name} ${event}`));
  control.onmessage = (e: MessageEvent<unknown>) =>
    Option.map(parseControl(e.data), receive);
  chat.onmessage = (e: MessageEvent<unknown>) =>
    Option.map(parseChat(e.data), (m) => showMessage(m, false));
  control.onopen = () => {
    clearTimeout(noticeTimer);
    $("notice").hidden = true;
    connected = true;
    started = now();
    $("another").hidden = $("react").hidden = $("leave").hidden = false;
    field("moviePreview", HTMLImageElement).src = "night.svg";
    $("setup").hidden = true;
    $("metrics").before($("settings"));
    $("watch").hidden = false;
    $("room").hidden = false;
    window.clearTimeout(expiry);
    showPresence();
    if (myName) send({ type: "profile", name: myName });
    if (!friend) send({ type: "friendsAvailable" });
    calls = setupCalls(
      send,
      host,
      peer.getConfiguration().iceServers ?? [],
      peerName,
      lowData,
    );
    Effect.runFork(
      Effect.sync(pulse).pipe(
        Effect.repeat(Schedule.spaced(1000)),
        Effect.forkIn(watch),
      ),
    );
    refreshSharing();
    if (declinedOpening) send({ type: "videoDeclined" });
    if (joinedVideo) {
      const chosen = joinedVideo;
      void chrome.tabs
        .create({ url: chosen.url, active: true })
        .then((tab) => {
          if (tab.id !== undefined && connected) void follow(tab.id);
        })
        .catch(() => receiveVideo(chosen));
    } else if (sharedTab !== undefined && prepared) void followOffer(prepared);
    else if (!respond || !declinedOpening) void attach(invitingTab);
  };
  control.onclose = () => lost();
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "failed") lost();
    else if (connected && peer.connectionState === "disconnected") {
      if (interrupted) return;
      interrupted = true;
      record("reconnecting");
      $("status").removeAttribute("title");
      $("status").textContent = t(
        "Connection interrupted…",
        "Связь прервалась…",
      );
      presence.close();
      interruption = window.setTimeout(() => lost(), 12000);
    } else if (connected && peer.connectionState === "connected") {
      window.clearTimeout(interruption);
      if (interrupted) {
        interrupted = false;
        record("reconnected");
        offset = undefined;
        rtt = undefined;
        validPingAfter = now();
        send({ type: "ready", ready: !!local });
        pulse();
      }
      showPresence();
    }
  };
  if (host) {
    void chrome.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        invitingTab = tab?.url?.startsWith("http") ? tab.id : undefined;
      })
      .catch(() => {})
      .then(() => offer());
  } else {
    if (!linksEnabled)
      codeInput.placeholder = t(
        "Paste invitation or QR image",
        "Вставьте приглашение или QR-код",
      );
    step(
      t("Join your partner", "Присоединиться"),
      !linksEnabled
        ? t("Paste the invitation code.", "Вставьте код приглашения.")
        : t(
            "Paste the link or code your partner sent you.",
            "Вставьте ссылку или код приглашения.",
          ),
    );
    $("input").hidden = false;
  }
}
function lost(left = false) {
  window.clearTimeout(interruption);
  window.clearTimeout(expiry);
  control.onclose = null;
  peer.onconnectionstatechange = null;
  lifetime.abort();
  $("quick").hidden = $("joinPreview").hidden = true;
  record("connection lost");
  finish();
  for (const id of [
    "another",
    "react",
    "chooseTab",
    "received",
    "shareCard",
    "sendPage",
    "shareStatus",
  ])
    $(id).hidden = true;
  if (connected) {
    presence.close();
    Effect.runFork(Scope.close(watch, Exit.void));
    calls?.close();
    connected = false;
    $("friendBar").hidden = $("addFriend").hidden = true;
    apply(true);
    $("status").removeAttribute("title");
    $("status").textContent = left
      ? t(`${peerName()} left`, `${peerName()} вышел(-ла)`)
      : t("Disconnected", "Связь потеряна");
    $("sync").textContent = t(
      "Start again with a fresh invitation.",
      "Начните заново с новым приглашением.",
    );
    const leave = $("leave");
    $("watch").append(leave);
    leave.removeAttribute("aria-label");
    leave.removeAttribute("title");
    leave.textContent = t("Home", "Домой");
    $("transport").hidden = $("shareRow").hidden = true;
    $("attach").hidden = $("controls").hidden = $("composer").hidden = true;
    port?.disconnect();
    port = null;
    peer.close();
  } else if (!$("setup").hidden) {
    step(
      t("Couldn’t bring you together", "Не удалось подключиться"),
      t(
        "Try a new invitation. If that fails, check your network or VPN.",
        "Попробуйте новое приглашение. Если не получится, проверьте сеть или VPN.",
      ),
    );
    $("out").hidden = $("input").hidden = true;
    peer.close();
  }
}
async function offer() {
  step(
    host
      ? t("Preparing your invitation…", "Готовим приглашение…")
      : t("Preparing your reply…", "Готовим ответ…"),
    t("This can take a few seconds.", "Это займёт несколько секунд."),
  );
  try {
    code = await localCode(peer, !!friend);
    if (friend) code = await seal(friend, code, originalOffer);
    record("code generated");
  } catch {
    record("generation failed");
    step(
      t("Couldn’t get ready", "Не удалось начать"),
      t("Check your network and try again.", "Проверьте сеть и повторите."),
    );
    return;
  }
  if (connected || peer.connectionState === "closed") return;
  if (respond) {
    step(
      t("Connecting you…", "Соединяем вас…"),
      t("Keep Duet open.", "Не закрывайте Duet."),
    );
    expiry = window.setTimeout(() => {
      if (!connected) lost();
    }, 30000);
    try {
      await respond(code);
    } catch {
      linkFailed();
    }
    return;
  }
  const image = qrImage(code);
  $("qrDetails").hidden = !image;
  $("copy").textContent = host
    ? t("Copy invite", "Скопировать приглашение")
    : t("Copy reply", "Скопировать ответ");
  $("waiting").textContent = host
    ? t("Waiting for their reply", "Ждём ответа")
    : t("Waiting for them to paste your reply…", "Ждём подтверждения ответа…");
  expiry = window.setTimeout(() => {
    if (!connected) {
      lost();
      step(
        t("Time for a fresh invite", "Нужно новое приглашение"),
        t(
          "Start over and exchange both messages again.",
          "Начните заново и обменяйтесь сообщениями.",
        ),
      );
    }
  }, 600000);
  if (friend)
    $("privacyHint").textContent = t(
      "Encrypted for your partner · Expires in 10 minutes",
      "Личное приглашение · Действует 10 минут",
    );
  $("qr").hidden = $("save").hidden = !image;
  if (image) qr.src = image;
  $("out").hidden = false;
  if (host) {
    step(
      friend
        ? t(`Invite ${friend.name}`, `Пригласить: ${friend.name}`)
        : t("Send your invitation", "Отправьте приглашение"),
      t(
        "Send this in a private chat. Keep Duet open for their reply.",
        "Отправьте приглашение в личном чате. Не закрывайте Duet до ответа.",
      ),
    );
    $("input").hidden = false;
    codeInput.placeholder = t(
      "Paste their reply or QR image",
      "Вставьте ответ или QR-код",
    );
    codeInput.setAttribute("aria-label", codeInput.placeholder);
    $("accept").textContent = t("Watch together", "Смотреть вместе");
    if (linksEnabled) await quick();
  } else
    step(
      friend
        ? t(`Reply to ${friend.name}`, `Ответ для ${friend.name}`)
        : t("Send your reply", "Отправьте ответ"),
      t(
        "Send this back in the same private chat. Keep Duet open.",
        "Отправьте ответ в тот же личный чат. Не закрывайте Duet.",
      ),
    );
}
$("back").onclick = $("leave").onclick = async () => {
  if (connected) send({ type: "leave" });
  await finish();
  peer?.close();
  location.reload();
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(code);
    notify(
      t(
        "Copied. Paste into your private chat.",
        "Скопировано. Вставьте в личный чат.",
      ),
    );
  } catch {
    window.prompt(t("Copy this code", "Скопируйте код"), code);
  }
};
$("save").onclick = () => {
  const a = document.createElement("a");
  a.href = qr.src;
  a.download = `duet-${host ? "invite" : "reply"}.png`;
  a.click();
};
async function loadQR(file: File) {
  try {
    const text = await scan(file);
    if (!text) throw Error();
    codeInput.value = text;
    if (text.startsWith("df1:"))
      field("input", HTMLFormElement).requestSubmit();
    else
      notify(
        t("QR read. Confirm below.", "QR-код прочитан. Подтвердите ниже."),
      );
  } catch {
    record("QR unreadable");
    notify(
      t(
        "Can’t read this QR. Try the original PNG or paste the text.",
        "Попробуйте исходный PNG или вставьте текст.",
      ),
    );
  }
}
fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (file) loadQR(file);
};
document.onpaste = (e) => {
  if (!myName || connected || $("setup").hidden || accept.disabled) return;
  const file = e.clipboardData?.files[0];
  const text = e.clipboardData?.getData("text/plain").trim();
  if (reading) return;
  if (text && isJoin(text) && ($("pair").hidden || !host)) {
    e.preventDefault();
    void previewLink(text);
    return;
  }
  if (
    !$("home").hidden &&
    (file || text?.startsWith("duet1:offer:") || text?.startsWith("df1:"))
  )
    start(false);
  if (!$("input").hidden && text?.startsWith("df1:")) {
    e.preventDefault();
    codeInput.value = text;
    field("input", HTMLFormElement).requestSubmit();
    return;
  }
  if (!$("input").hidden && text?.startsWith("duet1:")) {
    e.preventDefault();
    codeInput.value = text;
    accept.focus();
    return;
  }
  if (!$("input").hidden && !connected && file) {
    e.preventDefault();
    loadQR(file);
  }
};
$("input").onsubmit = async (e) => {
  e.preventDefault();
  if (accept.disabled) return;
  accept.disabled = true;
  const input = codeInput.value.trim();
  if (!host && isJoin(input)) {
    accept.disabled = false;
    void previewLink(input);
    return;
  }
  let raw = input;
  let sender: SavedFriend | undefined;
  if (friend || input.startsWith("df1:")) {
    try {
      if (host && !friend) throw Error();
      const opened = await openInvite(
        input,
        friend ? [friend] : friends(),
        host ? code : "",
      );
      raw = opened.code;
      sender = opened.friend;
    } catch {
      if (respond || currentLink) return linkFailed();
      accept.disabled = false;
      codeInput.value = "";
      notify(
        t(
          "Expired or not a match. Ask for a fresh invitation.",
          "Код устарел или не подходит. Попросите новое приглашение.",
        ),
      );
      return;
    }
  }
  const paired = await Effect.runPromise(
    readCode(raw, host ? "answer" : "offer", !!sender).pipe(
      Effect.tapError(() => Effect.sync(() => record("invalid code"))),
      Effect.flatMap((description) =>
        Effect.tryPromise(() => peer.setRemoteDescription(description)).pipe(
          Effect.tapError(() =>
            Effect.sync(() => record("remote description rejected")),
          ),
        ),
      ),
      Effect.isSuccess,
    ),
  );
  if (!paired) {
    if (respond || currentLink) return linkFailed();
    accept.disabled = false;
    codeInput.value = "";
    notify(
      host
        ? t("Paste the full reply.", "Вставьте ответ целиком.")
        : t("Paste the full invitation.", "Вставьте приглашение целиком."),
    );
    return;
  }
  record("remote description accepted");
  if (sender && !host) {
    friend = sender;
    originalOffer = input;
  }
  $("input").hidden = $("out").hidden = true;
  if (host) {
    if (!connected)
      step(
        t("Connecting you…", "Соединяем вас…"),
        t("Keep this panel open.", "Не закрывайте панель."),
      );
  } else await offer();
};

let port: chrome.runtime.Port | null = null,
  tabId: number | undefined,
  local: (Sample & { at: number }) | null = null,
  partnerReady = false,
  remoteStall = false,
  offset: number | undefined,
  rtt: number | undefined,
  drift: number | undefined;
const send = (m: Control) => {
  if (control.readyState === "open") control.send(JSON.stringify(m));
};
const presence = Effect.runSync(
  typing(send, peerName).pipe(Scope.provide(watch)),
);
const command = (m: Command) => port?.postMessage(m);
function apply(paused: boolean, time: number | null = null, rate = 1) {
  command({ type: "apply", paused, time, rate });
}
function action(paused: boolean, time: number) {
  if (!connected || !local || !local.duration) return;
  time = Math.min(time, local.duration);
  local = { ...local, paused, time, at: now() };
  renderPosition(time, local.duration);
  apply(paused, time);
  send({ type: "action", paused, time, at: now() });
}
function sendSample(
  { time, paused, stalled, at }: Sample & { at: number },
  type: "action" | "buffer" | "timeline",
) {
  send({ time, paused, stalled, at, type });
}
function pulse() {
  if (!connected || interrupted || control.bufferedAmount > 16384) return;
  if (++samples % 10 === 0) {
    if (rtt !== undefined) record("latency ms", rtt);
    if (drift !== undefined) record("drift ms", drift);
    calls?.sample();
  }
  send({ type: "ping", at: now() });
  if (local && partnerReady && host && !remoteStall && !local.stalled)
    sendSample(local, "timeline");
}
function receive(m: Control) {
  if (!connected) return;
  if (m.type === "shareVideo") {
    receiveVideo(m.video);
    return;
  }
  if (m.type === "videoAccepted") {
    const offered = outgoing;
    if (offered?.video.url === m.url) {
      outgoing = undefined;
      if (tabId !== offered.id || !local) void followOffer(offered);
    }
    return;
  }
  if (m.type === "videoDeclined") {
    outgoing = undefined;
    shareStatus(
      t(
        "Maybe later. You can keep chatting.",
        "Позже. Можно продолжить общение.",
      ),
    );
    return;
  }
  if (m.type === "leave") return lost(true);
  if (m.type === "profile") {
    sharedName = m.name;
    showPresence();
    return;
  }
  if (m.type === "typing") return presence.receive(m.active);
  if (m.type === "friendsAvailable" || m.type === "friend") {
    if (friend) return;
    if (m.type === "friendsAvailable" && !theirs && !mine) {
      $("metrics").before($("addFriend"));
      return;
    }
    $("friendBar").hidden = false;
    if (m.type === "friend" && !theirs) {
      $("friendBar").prepend($("addFriend"));
      theirs = m.contribution;
      $("addFriend").textContent = t("Save them too", "Добавить в ответ");
      void saveFriend();
    }
    return;
  }
  if (m.type === "call") {
    void calls?.receive(m);
    return;
  }
  if (m.type === "ping") return send({ type: "pong", start: m.at, at: now() });
  if (m.type === "pong") {
    if (interrupted || m.start < validPingAfter) return;
    const elapsed = now() - m.start;
    if (rtt == null || elapsed < rtt * 1.5 + 10)
      offset = m.at - (m.start + elapsed / 2);
    rtt = Math.round(rtt == null ? elapsed : rtt * 0.8 + elapsed * 0.2);
    return;
  }
  if (m.type === "ready") {
    partnerReady = m.ready;
    if (partnerReady) shareStatus("");
    refreshSharing();
    record(partnerReady ? "partner ready" : "partner not ready");
    remoteStall = false;
    if (!partnerReady) apply(true);
    if (partnerReady && host && local) sendSample(local, "timeline");
    return;
  }
  if (!local || !partnerReady || interrupted) return;
  if (m.type === "buffer") {
    remoteStall = m.stalled;
    if (m.stalled) record("remote buffering");
    if (!local.stalled) apply(remoteStall || m.paused, m.time);
  }
  if (
    m.type === "action" ||
    (m.type === "timeline" && !host && !remoteStall && !local.stalled)
  ) {
    const delay =
      offset == null
        ? 0
        : Math.max(0, Math.min(2, (now() + offset - m.at) / 1000));
    // Avoid applying stale sync packets buffered during a network outage.
    if (
      m.type === "timeline" &&
      offset !== undefined &&
      now() + offset - m.at > 4000
    )
      return;
    const target = m.time + (m.paused ? 0 : delay);
    const delta =
      target -
      local.time -
      (local.paused || local.stalled ? 0 : (now() - local.at) / 1000);
    drift = Math.round(Math.abs(delta) * 1000);
    const jump = m.type === "action" || drift > 750 || m.paused || local.paused;
    const adjust =
      jump || drift < 80 ? 0 : Math.sign(delta) * (drift > 250 ? 0.05 : 0.02);
    apply(m.paused, jump ? target : null, 1 + adjust);
  }
}
type PageChoice = { id: number; video: VideoLink };
let outgoing: PageChoice | undefined;
async function followOffer(offer: PageChoice) {
  const page = await pageInfo(offer.id).catch(() => undefined);
  if (!connected) return;
  if (page?.video.url === offer.video.url) await follow(offer.id);
  else {
    if (port) {
      port.disconnect();
      detach();
    }
    shareStatus(
      t(
        "The video tab changed. Choose it again.",
        "Вкладка изменилась. Выберите видео снова.",
      ),
    );
  }
}
let incoming: VideoLink | undefined,
  sharePreview: PageChoice | undefined,
  opening = 0;
async function pageInfo(id?: number) {
  const tab =
    id === undefined
      ? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]
      : await chrome.tabs.get(id);
  if (tab?.id === undefined || !tab.url) return;
  const result = Schema.decodeUnknownOption(VideoLink)({
    url: tab.url,
    title: (tab.title ?? "")
      .replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, "")
      .slice(0, 160),
  });
  if (Option.isSome(result)) return { id: tab.id, video: result.value };
  return undefined;
}
function shareStatus(message: string) {
  $("shareStatus").textContent = message;
  $("shareStatus").hidden = !message;
}
function refreshSharing() {
  const busy = !!incoming || !!sharePreview || !connected;
  $("chooseTab").hidden = busy || !!local;
  $("attach").hidden = busy || !!local;
  $("shareRow").hidden = busy || !local || partnerReady;
  $("shareHeading").textContent = t("Share this video", "Поделиться видео");
  $("shareCard").hidden = !connected || !sharePreview;
  $("received").hidden = !connected || !incoming;
}
function receiveVideo(video: VideoLink) {
  incoming = video;
  sharePreview = undefined;
  $("sentBy").textContent = t(
    `${peerName()} wants to watch`,
    `${peerName()} предлагает посмотреть`,
  );
  $("receivedTitle").textContent = video.title;
  $("receivedSite").textContent = video.url;
  shareStatus("");
  refreshSharing();
  $("bar").scrollTop = 0;
}
async function showShare(id?: number) {
  const page = await pageInfo(id).catch(() => undefined);
  if (
    !page ||
    !connected ||
    incoming ||
    (await Effect.runPromise(videoInTab(page.id)))._tag !== "Found"
  )
    return notify(
      t("Choose a video tab first.", "Сначала выберите вкладку с видео."),
    );
  sharePreview = page;
  $("shareTitle").textContent = page.video.title;
  $("shareSite").textContent = page.video.url;
  $("shareVideo").textContent = t(
    `Share with ${peerName()}`,
    `Отправить: ${peerName()}`,
  );
  refreshSharing();
  $("bar").scrollTop = 0;
}
$("another").onclick = () => {
  more.open = false;
  void showShare();
};
$("sendPage").onclick = () => showShare(partnerReady ? undefined : tabId);
$("dismissShare").onclick = () => {
  sharePreview = undefined;
  refreshSharing();
};
$("shareVideo").onclick = async () => {
  const page = sharePreview;
  if (!page) return;
  const current = await pageInfo(page.id).catch(() => undefined);
  if (
    !current ||
    current.video.url !== page.video.url ||
    sharePreview !== page ||
    !connected
  ) {
    sharePreview = undefined;
    refreshSharing();
    return notify(
      t(
        "Page changed. Select the video again.",
        "Страница изменилась. Выберите видео снова.",
      ),
    );
  }
  outgoing = page;
  send({ type: "shareVideo", video: page.video });
  sharePreview = undefined;
  refreshSharing();
  shareStatus(
    t(
      `Waiting for ${peerName()} to open the video…`,
      `Ждём, пока ${peerName()} откроет видео…`,
    ),
  );
};
$("later").onclick = () => {
  send({ type: "videoDeclined" });
  incoming = undefined;
  refreshSharing();
};
$("openVideo").onclick = async () => {
  const video = incoming;
  if (!video) return;
  incoming = undefined;
  refreshSharing();
  try {
    const tab = await chrome.tabs.create({ url: video.url, active: true });
    if (tab.id === undefined) throw Error();
    send({ type: "videoAccepted", url: video.url });
    await follow(tab.id);
  } catch {
    if (connected) receiveVideo(video);
  }
};
async function follow(id: number) {
  const task = ++opening;
  if (port) {
    port.disconnect();
    detach();
  }
  tabId = id;
  shareStatus(t("Looking for the video…", "Ищем видео…"));
  await Effect.runPromise(
    Effect.promise(async () => {
      if (connected && task === opening && !port) await attach(id, true);
    }).pipe(
      Effect.repeat({
        schedule: Schedule.spaced(500),
        times: 29,
        while: () => connected && task === opening && !port,
      }),
    ),
  );
  if (task === opening && connected)
    shareStatus(
      port
        ? partnerReady
          ? ""
          : t("Waiting for your partner…", "Ждём подключения…")
        : t(
            "Start the video, then choose Use this tab.",
            "Запустите видео и выберите вкладку.",
          ),
    );
}

let attaching = false;
async function attach(id?: number, quiet = false) {
  if (port || !connected || attaching) return;
  attaching = true;
  try {
    const selection = await Effect.runPromise(videoInTab(id));
    if (!connected) return;
    if (quiet && selection._tag !== "Found") return;
    if (selection._tag === "Unavailable")
      return notify(
        t(
          "Open a video on a website, then choose Use this tab.",
          "Откройте видео на сайте и выберите эту вкладку.",
        ),
      );
    if (selection._tag === "Found") {
      tabId = selection.target.tabId;
      await chrome.scripting.executeScript({
        target: selection.target,
        files: ["player.js"],
      });
      return;
    }
    record("no video");
    notify(
      t(
        "Start a video on this page, then try again.",
        "Запустите видео и повторите.",
      ),
    );
  } catch {
    record("attach failed");
    notify(
      t(
        "Click the Duet icon on your video tab, then Use this tab.",
        "Нажмите Duet на вкладке с видео и выберите эту вкладку.",
      ),
    );
  } finally {
    attaching = false;
  }
}
$("attach").onclick = () => {
  ++opening;
  shareStatus("");
  void attach();
};
function detach() {
  record("player detached");
  port = null;
  local = null;
  dragging = false;
  send({ type: "ready", ready: false });
  $("sync").textContent = t(
    "Video closed. Choose another video.",
    "Видео закрыто. Выберите другое.",
  );
  $("metrics").textContent = "";
  $("transport").hidden = $("controls").hidden = true;
  refreshSharing();
  historyBox.setAttribute("aria-pressed", "false");
}
chrome.runtime?.onConnect.addListener((p) => {
  if (
    p.name !== "player" ||
    tabId === undefined ||
    p.sender?.tab?.id !== tabId ||
    port ||
    !connected
  )
    return;
  port = p;
  $("filmTitle").title = $("filmTitle").textContent =
    p.sender?.tab?.title?.replace(/ - YouTube$/, "") || t("Video", "Видео");
  toolbar(false);
  p.onDisconnect.addListener(() => {
    if (p === port) detach();
  });
  p.onMessage.addListener((raw: unknown) => {
    if (p !== port || !connected) return;
    const parsed = parsePlayerEvent(raw);
    if (Option.isNone(parsed)) return;
    const m = parsed.value;
    if (m.type === "gone") {
      p.disconnect();
      detach();
      return;
    }
    if (m.type === "quickFrame") {
      post("", m.frame);
      return;
    }
    if (m.type === "frames") {
      editFrames(m.frames);
      return;
    }
    if (m.type === "blocked") {
      historyBox.setAttribute("aria-pressed", "false");
      notify(
        t(
          "This video blocks frame capture. No image was shared.",
          "Снимки запрещены. Ничего не отправлено.",
        ),
      );
      return;
    }
    if (m.type === "autoplay") {
      record("autoplay blocked");
      if (local) action(true, local.time);
      notify(
        t(
          "Press play on the video to allow playback.",
          "Нажмите воспроизведение на самом видео.",
        ),
      );
      return;
    }
    if (m.type === "buffer" && m.stalled) record("local buffering");
    const first = !local;
    local = { ...m, at: now() };
    if (first) {
      record("player attached");
      send({ type: "ready", ready: true });
      $("transport").hidden = $("controls").hidden = false;
      refreshSharing();
    }
    if (partnerReady && (m.type === "action" || m.type === "buffer"))
      sendSample(local, m.type);
    if (!dragging) renderPosition(m.time, m.duration);
    const badge = interrupted
      ? t("Reconnecting", "Связь прервана")
      : !partnerReady
        ? t("Waiting", "Ожидание")
        : m.stalled || remoteStall
          ? t("Buffering", "Загрузка")
          : t("In sync", "Синхронно");
    if ($("together").textContent !== badge) $("together").textContent = badge;
    const play = field("play", HTMLButtonElement);
    const label = m.paused ? t("Play", "Смотреть") : t("Pause", "Пауза");
    if (play.title !== label) {
      icon(play, m.paused ? "play" : "pause", label);
      play.classList.toggle("playing", !m.paused);
    }
    const sync = !partnerReady
      ? t(
          `Waiting for ${peerName()} to open the video`,
          `Ждём видео: ${peerName()}`,
        )
      : remoteStall
        ? t(`${peerName()} is buffering`, `Загрузка у ${peerName()}`)
        : m.stalled
          ? t("Buffering", "Загрузка")
          : m.paused
            ? t("Paused", "Пауза")
            : t("Playing", "Идёт видео");
    if (!interrupted && $("sync").textContent !== sync)
      $("sync").textContent = sync;
    $("metrics").textContent = [
      format(m.time),
      rtt != null ? `${rtt} ms round trip` : "",
      drift != null ? `${drift} ms drift` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  });
});
const timeline = field("timeline", HTMLInputElement);
let dragging = false;
function renderPosition(time: number, duration: number) {
  const value = Math.min(time, duration);
  timeline.disabled = duration <= 0;
  timeline.max = String(duration);
  if (!dragging) timeline.value = String(value);
  timeline.style.setProperty(
    "--played",
    duration ? `${(100 * value) / duration}%` : "0%",
  );
  const label = `${format(value)} / ${format(duration)}`;
  timeline.setAttribute("aria-valuetext", label);
  if ($("timeReadout").textContent !== label)
    $("timeReadout").textContent = label;
}
function position(s: Sample & { at: number }) {
  return Math.min(
    s.duration,
    s.time +
      (s.paused || s.stalled ? 0 : Math.min(0.25, (now() - s.at) / 1000)),
  );
}
function seek(time: number) {
  if (local && connected && local.duration > 0)
    action(local.paused, Math.max(0, Math.min(time, local.duration)));
}
timeline.oninput = () => {
  if (!local) return;
  dragging = true;
  renderPosition(timeline.valueAsNumber, local.duration);
};
timeline.onchange = () => {
  dragging = false;
  seek(timeline.valueAsNumber);
};
timeline.onpointercancel = timeline.onblur = () => {
  dragging = false;
  if (local) renderPosition(local.time, local.duration);
};
const steps = new Map([
  ["ArrowLeft", -1],
  ["ArrowRight", 1],
  ["ArrowDown", -1],
  ["ArrowUp", 1],
  ["PageDown", -10],
  ["PageUp", 10],
]);
timeline.onkeydown = (e) => {
  if (!local) return;
  const delta = steps.get(e.key);
  if (delta !== undefined) {
    e.preventDefault();
    seek(position(local) + delta);
  }
};
$("rewBtn").onclick = () => {
  if (local) seek(position(local) - 10);
};
$("fwdBtn").onclick = () => {
  if (local) seek(position(local) + 10);
};
$("captureFrameBtn").onclick = () => command({ type: "capture" });
$("play").onclick = () => {
  if (local)
    action(
      !local.paused,
      local.paused && local.time >= local.duration ? 0 : position(local),
    );
};
function toolbar(reveal: boolean) {
  command({
    type: "toolbar",
    russian: document.documentElement.lang === "ru",
    reveal,
  });
}
$("showTools").onclick = () => {
  more.open = false;
  toolbar(true);
};
historyBox.onclick = () => {
  more.open = false;
  const keep = historyBox.getAttribute("aria-pressed") !== "true";
  historyBox.setAttribute("aria-pressed", String(keep));
  command({ type: "history", keep });
};

let frames: readonly Frame[] = [],
  selected: Frame | null = null;
const canvas = field("frame", HTMLCanvasElement),
  ctx = context2d(canvas);
const saveFrame = field("saveFrame", HTMLButtonElement);
function saveImage(src: string, time: number | undefined) {
  const link = document.createElement("a");
  const stamp = time === undefined ? "" : `-${format(time).replace(":", "-")}`;
  link.download = `Duet${stamp}.${src.startsWith("data:image/png;") ? "png" : "jpg"}`;
  link.href = src;
  link.click();
}
saveFrame.onclick = () => {
  if (selected) saveImage(canvas.toDataURL(), selected.time);
};
function editFrames(images: readonly Frame[]) {
  if (frames.length) {
    notify(
      t(
        "Send or remove your current drawing first.",
        "Сначала отправьте или удалите рисунок.",
      ),
    );
    return;
  }
  frames = images;
  scrub.value = scrub.max = String(frames.length - 1);
  scrub.hidden = frames.length === 1;
  void preview();
}
async function preview() {
  const frame = frames[scrub.valueAsNumber];
  selected = null;
  saveFrame.disabled = true;
  if (!frame) return;
  const img = new Image();
  img.src = frame.image;
  await img.decode();
  if (frames[scrub.valueAsNumber] !== frame) return;
  selected = frame;
  canvas.width = img.width;
  canvas.height = img.height;
  ctx.drawImage(img, 0, 0);
  saveFrame.disabled = false;
  $("stamp").textContent =
    `${format(frame.time)} · ${t("Drag to draw", "Рисуйте")}`;
  $("preview").hidden = false;
}
$("scrub").oninput = preview;
$("discard").onclick = () => {
  frames = [];
  selected = null;
  canvas.width = 0;
  $("preview").hidden = true;
};
canvas.onpointerdown = (e) => {
  canvas.setPointerCapture(e.pointerId);
  ctx.beginPath();
  ctx.strokeStyle = "#ffdc47";
  ctx.lineWidth = canvas.width / 120;
  ctx.lineCap = "round";
  ctx.moveTo(
    (e.offsetX * canvas.width) / canvas.clientWidth,
    (e.offsetY * canvas.height) / canvas.clientHeight,
  );
};
canvas.onpointermove = (e) => {
  if (!canvas.hasPointerCapture(e.pointerId)) return;
  ctx.lineTo(
    (e.offsetX * canvas.width) / canvas.clientWidth,
    (e.offsetY * canvas.height) / canvas.clientHeight,
  );
  ctx.stroke();
};
const log = $("log");
const nearEnd = () => log.scrollHeight - log.scrollTop - log.clientHeight < 28;
function latest() {
  log.scrollTop = log.scrollHeight;
  $("latest").hidden = true;
}
$("latest").onclick = latest;
log.onscroll = () => {
  $("latest").hidden = nearEnd();
};
let lastMessage = -Infinity;
function showMessage(m: Chat, mine: boolean) {
  const follow = mine || nearEnd();
  const grouped =
    now() - lastMessage < 60000 &&
    log.lastElementChild?.matches(mine ? "article.mine" : "article:not(.mine)");
  lastMessage = now();
  const item = document.createElement("article"),
    meta = document.createElement("small");
  if (mine) item.className = "mine";
  if (grouped) item.classList.add("group");
  else
    meta.textContent = `${mine ? t("You", "Вы") : peerName()} · ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  item.append(meta);
  const time = m.time;
  if (time !== undefined) {
    const jump = document.createElement("button");
    jump.className = "link";
    jump.textContent = format(time);
    jump.title = t("Pause both here", "Остановить обоих на этом моменте");
    jump.onclick = () => {
      if (local && connected) action(true, time);
    };
    meta.append(jump);
  }
  if (m.image) {
    const img = new Image();
    img.src = m.image;
    img.alt = t("Shared video frame", "Кадр из видео");
    img.onload = () => {
      if (follow && $("latest").hidden) latest();
    };
    const shot = document.createElement("div");
    shot.className = "shot";
    shot.tabIndex = 0;
    shot.setAttribute(
      "aria-label",
      t("Screenshot actions", "Действия с кадром"),
    );
    const tools = document.createElement("div");
    tools.className = "tools";
    function tool(
      name: "draw" | "save" | "trash",
      label: string,
      action: () => void,
    ) {
      const button = document.createElement("button");
      icon(button, name, label);
      button.onclick = action;
      tools.append(button);
    }
    if (time !== undefined)
      tool("draw", t("Draw", "Рисовать"), () =>
        editFrames([{ image: img.src, time }]),
      );
    tool("save", t("Save image", "Сохранить"), () => saveImage(img.src, time));
    tool(
      "trash",
      t("Delete screenshot for me only", "Удалить только у меня"),
      () => {
        if (m.text) shot.remove();
        else item.remove();
      },
    );
    shot.oncontextmenu = (event) => {
      event.preventDefault();
      shot.focus({ preventScroll: true });
    };
    const media = document.createElement("button");
    media.className = "frameJump";
    media.append(img);
    if (time !== undefined) {
      const stamp = document.createElement("span");
      stamp.textContent = format(time);
      media.append(stamp);
      media.title = t("Pause both here", "Остановить обоих на этом моменте");
      media.onclick = () => action(true, time);
    } else media.disabled = true;
    shot.append(media, tools);
    item.append(shot);
  }
  if (m.text) {
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = m.text;
    item.append(bubble);
  }
  log.append(item);
  if (log.children.length > 100) log.firstElementChild?.remove();
  if (follow) latest();
  else $("latest").hidden = false;
}
function post(text: string, frame: Frame | null = null) {
  if (!text && !frame) return false;
  if (chat.readyState !== "open" || chat.bufferedAmount > 64000) {
    notify(
      t("Chat is busy. Try again shortly.", "Попробуйте отправить чуть позже."),
    );
    return false;
  }
  const m: Chat = {
    text,
    time: frame?.time ?? local?.time,
    image: frame?.image,
  };
  const data = JSON.stringify(m);
  if (
    new TextEncoder().encode(data).length >
    Math.min(64000, peer.sctp?.maxMessageSize ?? 64000)
  ) {
    notify(
      t(
        "Frame too large. Try a different frame.",
        "Слишком большой кадр. Выберите другой.",
      ),
    );
    return false;
  }
  chat.send(data);
  showMessage(m, true);
  return true;
}
$("composer").onsubmit = (e) => {
  e.preventDefault();
  if (
    post(
      message.value.trim(),
      selected && { time: selected.time, image: chatImage(canvas) },
    )
  ) {
    message.value = "";
    message.style.height = "";
    presence.stop();
    $("discard").click();
  }
};
message.oninput = () => {
  message.style.height = "auto";
  message.style.height = `${message.scrollHeight + 2}px`;
  presence.update(!!message.value.trim());
};
message.onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    message.form?.requestSubmit();
  }
};
$("react").onclick = () => {
  more.open = false;
  $("reactions").hidden = !$("reactions").hidden;
  $("react").setAttribute("aria-expanded", String(!$("reactions").hidden));
};
$("reactions").onclick = (e) => {
  if (e.target instanceof HTMLButtonElement && post(e.target.textContent)) {
    $("react").click();
    message.focus();
  }
};
