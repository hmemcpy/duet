import { localCode, readCode, qrImage, scan } from "./pair";
import { localize, t } from "./language";
import { selectVideo, Selection } from "./selection";
import { readSettings } from "./preferences";
import { typing } from "./presence";
import { Effect, Exit, Option, Schedule, Schema, Scope } from "effect";
import {
  DisplayName,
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
import { downloadLog, observe, record } from "./diagnostics";
import {
  contribution,
  forget,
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
$("settings").onclick = $("configure").onclick = () =>
  chrome.runtime.openOptionsPage();
$("exportLog").onclick = () => {
  more.open = false;
  if (rtt !== undefined) record("latency ms", rtt);
  if (drift !== undefined) record("drift ms", drift);
  downloadLog();
};

const codeInput = field("code", HTMLTextAreaElement),
  fileInput = field("file", HTMLInputElement),
  accept = field("accept", HTMLButtonElement),
  qr = field("qr", HTMLImageElement);
const historyBox = field("history", HTMLInputElement),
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
  friend?.name || sharedName || t("Your friend", "Собеседник");
function showPresence() {
  $("status").textContent =
    sharedName || friend
      ? t(`Watching with ${peerName()}`, `Смотрите вместе: ${peerName()}`)
      : t("Watching together", "Смотрите вместе");
  calls?.draw();
}
function profile(name: DisplayName | undefined) {
  myName = name;
  $("identity").textContent = t(`Hi, ${myName}`, `Привет, ${myName}`);
  if (connected && myName) send({ type: "profile", name: myName });
  if ($("pair").hidden && !connected) {
    $("welcome").hidden = !!myName;
    $("intro").hidden = !myName;
  }
}
Effect.runPromise(readSettings)
  .then((prefs) => {
    localize(prefs.language);
    profile(prefs.name);
    listFriends();
    document.body.hidden = false;
    void home();
  })
  .catch(() => {
    document.body.hidden = false;
    notify(t("Unable to read settings.", "Не удалось прочитать настройки."));
  });
chrome.storage.onChanged.addListener((changes) => {
  if (changes.name)
    void Effect.runPromise(readSettings).then((prefs) => profile(prefs.name));
  if (changes.language && !connected && $("pair").hidden) location.reload();
});
let originalOffer = "";
const nameInput = field("friendName", HTMLInputElement);
let mine:
    { readonly name: DisplayName; readonly contribution: string } | undefined,
  theirs = "";
function listFriends() {
  const people = $("people");
  people.replaceChildren();
  const saved = friends();
  $("returnCode").hidden = $("friends").hidden = !saved.length;
  for (const entry of saved) {
    const row = document.createElement("div");
    row.className = "row";
    const name = document.createElement("span");
    name.textContent = entry.name;
    const invite = document.createElement("button");
    invite.className = "link";
    invite.textContent = t("Invite", "Пригласить");
    invite.onclick = () => {
      friend = entry;
      start(true);
    };
    const remove = document.createElement("button");
    remove.className = "link";
    remove.textContent = t("Forget", "Забыть");
    remove.onclick = () => {
      if (
        confirm(
          t(
            `Forget ${entry.name}? You’ll need a full exchange to add them again.`,
            `Забыть ${entry.name}? В следующий раз потребуется новое приглашение.`,
          ),
        )
      ) {
        forget(entry.id);
        listFriends();
      }
    };
    row.append(name, invite, remove);
    people.append(row);
  }
}
window.addEventListener("storage", listFriends);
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
      friendStatus(t(`Friends · ${friend.name}`, `Друзья · ${friend.name}`));
      showPresence();
    }
  } catch {
    friendStatus(
      t(
        "Could not save this friend on this device.",
        "Не удалось сохранить друга.",
      ),
    );
  }
}
$("addFriend").onclick = () => {
  $("addFriend").hidden = true;
  $("friendForm").hidden = false;
  nameInput.value = sharedName ?? "";
  nameInput.focus();
};
$("cancelFriend").onclick = () => {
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
    return notify(
      t("Choose a new name for this friend.", "Выберите другое имя."),
    );
  mine = { name: name.value, contribution: contribution() };
  send({ type: "friend", contribution: mine.contribution });
  friendStatus(
    t("Waiting for your friend to add you too.", "Ждём взаимного добавления."),
  );
  void saveFriend();
};
function step(title: string, hint: string) {
  $("step").textContent = title;
  $("hint").textContent = hint;
}
let interruption: number, expiry: number;
function start(creator: boolean) {
  record(creator ? "host started" : "guest started");
  host = creator;
  $("intro").hidden = true;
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
    $("setup").hidden = true;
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
    );
    Effect.runFork(
      Effect.sync(pulse).pipe(
        Effect.repeat(Schedule.spaced(1000)),
        Effect.forkIn(watch),
      ),
    );
    attach();
  };
  control.onclose = () => lost();
  peer.onconnectionstatechange = () => {
    if (peer.connectionState === "failed") lost();
    else if (connected && peer.connectionState === "disconnected") {
      $("status").textContent = t(
        "Connection interrupted…",
        "Связь прервалась…",
      );
      presence.close();
      interruption = window.setTimeout(() => lost(), 12000);
    } else if (connected && peer.connectionState === "connected") {
      window.clearTimeout(interruption);
      showPresence();
    }
  };
  if (host) offer();
  else {
    step(
      t("Join a friend", "Присоединиться"),
      t(
        "Paste their invitation. You’ll send a reply back in the same private chat.",
        "Вставьте приглашение. Отправьте ответ в тот же личный чат.",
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
  record("connection lost");
  if (connected) {
    presence.close();
    Effect.runFork(Scope.close(watch, Exit.void));
    calls?.close();
    $("player-access").replaceChildren();
    connected = false;
    $("friendBar").hidden = true;
    apply(true);
    $("status").textContent = left
      ? t(`${peerName()} left`, `${peerName()} вышел(-ла)`)
      : t("Disconnected", "Связь потеряна");
    $("sync").textContent = t(
      "Start again with a fresh invitation.",
      "Начните заново с новым приглашением.",
    );
    $("leave").textContent = t("Home", "Домой");
    $("play").hidden = true;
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
  const image = qrImage(code);
  $("qrDetails").hidden = !image;
  $("copy").textContent = host
    ? t("Copy invite", "Скопировать приглашение")
    : t("Copy reply", "Скопировать ответ");
  $("waiting").textContent = host
    ? t("Waiting for their reply", "Ждём ответа")
    : t(
        "Waiting for them to paste your reply…",
        "Ждём, пока друг вставит ваш ответ…",
      );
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
      "Encrypted for this friend · Expires in 10 minutes",
      "Только для этого друга · Действует 10 минут",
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
$("create").onclick = () => start(true);
$("join").onclick = () => start(false);
$("back").onclick = $("leave").onclick = () => {
  if (connected) send({ type: "leave" });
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
  if (
    !$("intro").hidden &&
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
const watch = Effect.runSync(Scope.make());
const presence = Effect.runSync(
  typing(send, peerName).pipe(Scope.provide(watch)),
);
const command = (m: Command) => port?.postMessage(m);
function apply(paused: boolean, time: number | null = null, rate = 1) {
  command({ type: "apply", paused, time, rate });
}
function action(paused: boolean, time: number) {
  apply(paused, time);
  send({ type: "action", paused, time, at: now() });
}
function pulse() {
  if (!connected) return;
  send({ type: "ping", at: now() });
  if (local && partnerReady && host && !remoteStall && !local.stalled)
    send({ ...local, type: "timeline" });
}
function receive(m: Control) {
  if (!connected) return;
  if (m.type === "leave") return lost(true);
  if (m.type === "profile") {
    sharedName = m.name;
    showPresence();
    return;
  }
  if (m.type === "typing") return presence.receive(m.active);
  if (m.type === "friendsAvailable" || m.type === "friend") {
    if (friend) return;
    $("friendBar").hidden = false;
    if (m.type === "friend" && !theirs) {
      theirs = m.contribution;
      $("addFriend").textContent = t(
        "Add back as a friend",
        "Добавить в ответ",
      );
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
    const elapsed = now() - m.start;
    if (rtt == null || elapsed < rtt * 1.5 + 10)
      offset = m.at - (m.start + elapsed / 2);
    rtt = Math.round(rtt == null ? elapsed : rtt * 0.8 + elapsed * 0.2);
    return;
  }
  if (m.type === "ready") {
    partnerReady = m.ready;
    record(partnerReady ? "partner ready" : "partner not ready");
    remoteStall = false;
    if (!partnerReady) apply(true);
    if (partnerReady && host && local) send({ ...local, type: "timeline" });
    return;
  }
  if (!local || !partnerReady) return;
  if (m.type === "buffer") {
    remoteStall = m.stalled;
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
async function home() {
  if (connected || !$("pair").hidden) return;
  const selection = await Effect.runPromise(selectVideo);
  const found = Selection.$is("Found")(selection);
  $("title").textContent = found
    ? t("Watch this together", "Смотрите вместе")
    : t("Open a video", "Откройте видео");
  $("context").textContent = found
    ? t(
        "Open the same video on both screens. Either of you can pause or skip ahead.",
        "Откройте одно и то же видео. Любой из вас может поставить на паузу или перемотать.",
      )
    : t(
        "Click Duet on a video tab. You can invite a friend now, too.",
        "Нажмите Duet на вкладке с видео. Пригласить друга можно уже сейчас.",
      );
}
chrome.tabs.onActivated.addListener(home);
window.addEventListener("focus", home);
let attaching = false;
async function attach() {
  if (port || !connected || attaching) return;
  attaching = true;
  const access = $("player-access");
  access.replaceChildren();
  try {
    const selection = await Effect.runPromise(selectVideo);
    if (!connected) return;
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
    const blocked = selection.sites;
    if (blocked.size) record("permission needed", blocked.size);
    else record("no video");
    for (const site of blocked) {
      const button = document.createElement("button");
      button.textContent = `${t("Allow video on", "Разрешить видео на")} ${new URL(site).host}`;
      button.onclick = async () => {
        try {
          const granted = await chrome.permissions.request({
            origins: [`${site}/*`],
          });
          record(granted ? "permission granted" : "permission denied");
          if (granted) await attach();
        } catch {
          record("permission failed");
          notify(
            t(
              "Could not request access to this player.",
              "Нет доступа к плееру.",
            ),
          );
        }
      };
      access.append(button);
    }
    if (!blocked.size)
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
$("attach").onclick = attach;
function detach() {
  quickSend.disabled = false;
  record("player detached");
  port = null;
  local = null;
  send({ type: "ready", ready: false });
  $("sync").textContent = t(
    "Video closed. Choose another video.",
    "Видео закрыто. Выберите другое.",
  );
  $("metrics").textContent = "";
  $("play").hidden = $("controls").hidden = true;
  $("attach").hidden = !connected;
  historyBox.checked = false;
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
  p.onDisconnect.addListener(detach);
  p.onMessage.addListener((raw: unknown) => {
    const parsed = parsePlayerEvent(raw);
    if (Option.isNone(parsed)) return;
    const m = parsed.value;
    if (m.type === "gone") {
      p.disconnect();
      detach();
      return;
    }
    if (m.type === "quickFrame") {
      if (quickSend.disabled && p === port && connected) {
        quickSend.disabled = false;
        post("", m.frame);
      }
      return;
    }
    if (m.type === "frames") {
      editFrames(m.frames);
      return;
    }
    if (m.type === "blocked") {
      quickSend.disabled = false;
      historyBox.checked = false;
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
    const first = !local;
    local = { ...m, at: now() };
    if (first) {
      record("player attached");
      send({ type: "ready", ready: true });
      $("play").hidden = $("controls").hidden = false;
      $("attach").hidden = true;
      $("player-access").replaceChildren();
    }
    if (partnerReady && (m.type === "action" || m.type === "buffer"))
      send({ ...local, type: m.type });
    $("play").textContent = m.paused
      ? t("Play", "Смотреть")
      : t("Pause", "Пауза");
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
            : t("Playing together", "Смотрите вместе");
    if ($("sync").textContent !== sync) $("sync").textContent = sync;
    $("metrics").textContent = [
      format(m.time),
      rtt != null ? `${rtt} ms round trip` : "",
      drift != null ? `${drift} ms drift` : "",
    ]
      .filter(Boolean)
      .join(" · ");
  });
});
$("play").onclick = () => {
  if (local) action(!local.paused, local.time);
};
$("capture").onclick = () => command({ type: "capture" });
const quickSend = field("quickSend", HTMLButtonElement);
quickSend.onclick = () => {
  quickSend.disabled = true;
  command({ type: "quickCapture" });
};
historyBox.onchange = () =>
  command({ type: "history", keep: historyBox.checked });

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
    meta.append(grouped ? "" : " · ", jump);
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
    function tool(label: string, action: () => void) {
      const button = document.createElement("button");
      button.textContent = label;
      button.onclick = action;
      tools.append(button);
      return button;
    }
    if (time !== undefined)
      tool(t("Draw", "Рисовать"), () => editFrames([{ image: img.src, time }]));
    tool(t("Save", "Сохранить"), () => saveImage(img.src, time));
    tool(t("Delete", "Удалить"), () => {
      if (m.text) shot.remove();
      else item.remove();
    }).title = t("Delete screenshot for me only", "Удалить только у меня");
    shot.oncontextmenu = (event) => {
      event.preventDefault();
      shot.focus({ preventScroll: true });
    };
    shot.append(img, tools);
    item.append(shot);
  }
  item.append(m.text);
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
  $("reactions").hidden = !$("reactions").hidden;
  $("react").setAttribute("aria-expanded", String(!$("reactions").hidden));
};
$("reactions").onclick = (e) => {
  if (e.target instanceof HTMLButtonElement && post(e.target.textContent)) {
    $("react").click();
    message.focus();
  }
};
