import { localCode, readCode, qrImage, scan } from "./pair";
import { Effect, Option } from "effect";
import {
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
$("exportLog").onclick = () => {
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
  message = field("message", HTMLInputElement);
const now = () => performance.now();
const format = (time: number) =>
  `${Math.floor(time / 60)}:${String(Math.floor(time % 60)).padStart(2, "0")}`;
let noticeTimer: ReturnType<typeof setTimeout>,
  heartbeat: ReturnType<typeof setInterval>;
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
let originalOffer = "";
const nameInput = field("friendName", HTMLInputElement);
let mine = "",
  theirs = "";
function listFriends() {
  const people = $("people");
  people.replaceChildren();
  const saved = friends();
  $("friends").hidden = !saved.length;
  for (const entry of saved) {
    const row = document.createElement("div");
    row.className = "row";
    const name = document.createElement("span");
    name.textContent = entry.name;
    const invite = document.createElement("button");
    invite.className = "link";
    invite.textContent = "Invite";
    invite.onclick = () => {
      friend = entry;
      start(true);
    };
    const remove = document.createElement("button");
    remove.className = "link";
    remove.textContent = "Forget";
    remove.onclick = () => {
      if (
        confirm(
          `Forget ${entry.name}? You’ll need a full exchange to add them again.`,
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
listFriends();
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
    friend = await remember(
      nameInput.value.trim(),
      host ? mine : theirs,
      host ? theirs : mine,
    );
    if (connected) friendStatus(`Friends · ${friend.name}`);
  } catch {
    friendStatus("Could not save this friend on this device.");
  }
}
$("addFriend").onclick = () => {
  $("addFriend").hidden = true;
  $("friendForm").hidden = false;
  nameInput.focus();
};
$("cancelFriend").onclick = () => {
  $("addFriend").hidden = false;
  $("friendForm").hidden = true;
};
$("friendForm").onsubmit = (e) => {
  e.preventDefault();
  if (!connected || mine) return;
  const name = nameInput.value.trim();
  if (
    !name ||
    friends().some((f) => f.name.toLowerCase() === name.toLowerCase())
  )
    return notify("Choose a new name for this friend.");
  mine = contribution();
  send({ type: "friend", contribution: mine });
  friendStatus("Waiting for your partner to add you too.");
  void saveFriend();
};
function step(title: string, hint: string) {
  $("step").textContent = title;
  $("hint").textContent = hint;
}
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
    $("status").textContent = "Direct • 2 online";
    $("status").className = "live";
    if (friend) friendStatus(`Watching with ${friend.name}`);
    else send({ type: "friendsAvailable" });
    calls = setupCalls(send, host, peer.getConfiguration().iceServers ?? []);
    pulse();
    heartbeat = setInterval(pulse, 1000);
    attach();
  };
  control.onclose = lost;
  peer.onconnectionstatechange = () => {
    if (
      peer.connectionState === "failed" ||
      (connected && peer.connectionState === "disconnected")
    )
      lost();
  };
  if (host) offer();
  else {
    step(
      "Join a session",
      "Paste the invite from your partner or choose their QR image.",
    );
    $("input").hidden = false;
  }
}
function lost() {
  record("connection lost");
  if (connected) {
    clearInterval(heartbeat);
    calls?.close();
    $("player-access").replaceChildren();
    connected = false;
    $("friendBar").hidden = true;
    apply(true);
    $("status").className = "";
    $("status").textContent = "Offline";
    $("sync").textContent = "Disconnected";
    $("metrics").textContent = "Leave to pair again.";
    $("attach").hidden = $("controls").hidden = $("composer").hidden = true;
    port?.disconnect();
    port = null;
    peer.close();
  } else if (!$("setup").hidden) {
    step(
      "No direct connection",
      "The network or VPN may block WebRTC. No relay was used. Start over with a fresh invite.",
    );
    $("out").hidden = $("input").hidden = true;
  }
}
async function offer() {
  step(
    "Finding a direct route…",
    "Gathering connection details. This can take a few seconds.",
  );
  try {
    code = await localCode(peer, !!friend);
    if (friend) code = await seal(friend, code, originalOffer);
    record("code generated");
  } catch (e) {
    record("generation failed");
    step(
      "Could not create code",
      e instanceof Error ? e.message : "Try again.",
    );
    return;
  }
  if (connected) return;
  const image = qrImage(code);
  $("qrDetails").hidden = !image;
  $("copy").textContent = host ? "Copy invite" : "Copy reply";
  if (friend)
    $("privacyHint").textContent =
      "Encrypted for this friend · Expires in 10 minutes";
  $("qr").hidden = $("save").hidden = !image;
  if (image) qr.src = image;
  $("out").hidden = false;
  if (host) {
    step(
      friend ? `Invite ${friend.name}` : "1 of 2 · Send your invite",
      friend
        ? "Send the invite privately. Paste their reply here to connect automatically."
        : "Copy the invite into a private chat. Keep this panel open for the reply.",
    );
    $("input").hidden = false;
    codeInput.placeholder = "Paste reply or QR image";
    $("accept").textContent = "Connect";
  } else
    step(
      friend ? `Reply to ${friend.name}` : "2 of 2 · Send your reply",
      "Copy this reply to the same private chat. Keep Duet open until you connect.",
    );
}
$("create").onclick = () => start(true);
$("join").onclick = () => start(false);
$("back").onclick = $("leave").onclick = () => {
  peer?.close();
  location.reload();
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(code);
    notify("Copied. Paste into your private chat.");
  } catch {
    window.prompt("Copy this code", code);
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
    else notify("QR read. Confirm below.");
  } catch {
    record("QR unreadable");
    notify("Cannot read this QR. Try the original PNG or paste the text code.");
  }
}
fileInput.onchange = () => {
  const file = fileInput.files?.[0];
  if (file) loadQR(file);
};
document.onpaste = (e) => {
  if (connected || $("setup").hidden || accept.disabled) return;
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
      notify("Friend code expired or didn’t match. Ask for a fresh code.");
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
    notify(`Paste a complete Duet ${host ? "reply" : "invite"}.`);
    return;
  }
  record("remote description accepted");
  if (sender && !host) {
    friend = sender;
    originalOffer = input;
  }
  $("input").hidden = $("out").hidden = true;
  if (host) {
    if (!connected) step("Connecting…", "Checking the direct connection.");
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
  if (m.type === "friendsAvailable" || m.type === "friend") {
    if (friend) return;
    $("friendBar").hidden = false;
    if (m.type === "friend" && !theirs) {
      theirs = m.contribution;
      $("addFriend").textContent = "Add back as a friend";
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
let attaching = false;
async function attach() {
  if (port || !connected || attaching) return;
  attaching = true;
  const access = $("player-access");
  access.replaceChildren();
  try {
    const [tab] = await chrome.tabs.query({
      active: true,
      currentWindow: true,
    });
    if (tab?.id === undefined) return record("no tab");
    tabId = tab.id;
    const frames = await chrome.webNavigation.getAllFrames({ tabId });
    const main = frames?.find((f) => f.frameId === 0);
    if (!main || !frames) return record("no document");
    const origin = new URL(main.url).origin;
    const blocked = new Set<string>();
    for (const frame of [main, ...frames.filter((f) => f.frameId !== 0)]) {
      if (frame.errorOccurred) continue;
      const url = new URL(frame.url);
      if (url.protocol === "http:" || url.protocol === "https:") {
        if (
          url.origin !== origin &&
          !(await chrome.permissions.contains({ origins: [`${url.origin}/*`] }))
        ) {
          blocked.add(url.origin);
          continue;
        }
      } else if (url.protocol !== "about:" && url.protocol !== "blob:")
        continue;
      const target = { tabId, documentIds: [frame.documentId] };
      const [probe] = await chrome.scripting
        .executeScript({
          target,
          func: () =>
            Array.from(document.querySelectorAll("video")).some(
              (v) =>
                v.readyState > 0 &&
                v.clientWidth > 0 &&
                v.clientHeight > 0 &&
                Number.isFinite(v.duration),
            ),
        })
        .catch(() => {
          record("probe failed");
          return [];
        });
      if (probe?.result) {
        await chrome.scripting.executeScript({ target, files: ["player.js"] });
        return;
      }
    }
    if (blocked.size) record("permission needed", blocked.size);
    else record("no video");
    for (const site of blocked) {
      const button = document.createElement("button");
      button.textContent = `Allow player access to ${new URL(site).host}`;
      button.onclick = async () => {
        try {
          const granted = await chrome.permissions.request({
            origins: [`${site}/*`],
          });
          record(granted ? "permission granted" : "permission denied");
          if (granted) await attach();
        } catch {
          record("permission failed");
          notify("Could not request access to this player.");
        }
      };
      access.append(button);
    }
    if (!blocked.size)
      notify("Start a standard video on this page, then try again.");
  } catch {
    record("attach failed");
    notify(
      "Click the Duet toolbar icon on your video tab, then Sync this tab.",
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
  $("sync").textContent = "Choose your video";
  $("metrics").textContent = "";
  $("controls").hidden = true;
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
      notify("This video blocks frame capture. No image was shared.");
      return;
    }
    if (m.type === "autoplay") {
      record("autoplay blocked");
      if (local) action(true, local.time);
      notify("Press play on the video to allow playback.");
      return;
    }
    const first = !local;
    local = { ...m, at: now() };
    if (first) {
      record("player attached");
      send({ type: "ready", ready: true });
      $("controls").hidden = false;
      $("attach").hidden = true;
      $("player-access").replaceChildren();
    }
    if (partnerReady && (m.type === "action" || m.type === "buffer"))
      send({ ...local, type: m.type });
    $("play").textContent = m.paused ? "Play" : "Pause";
    $("sync").textContent = !partnerReady
      ? "Waiting for partner’s video"
      : remoteStall
        ? "Partner buffering"
        : m.stalled
          ? "Buffering"
          : m.paused
            ? "Paused"
            : "Playing together";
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
    notify("Send or remove your current drawing first.");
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
  $("stamp").textContent = `${format(frame.time)} · Drag to draw`;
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
function showMessage(m: Chat, mine: boolean) {
  const item = document.createElement("article"),
    meta = document.createElement("small");
  if (mine) item.className = "mine";
  meta.textContent = mine ? "You" : "Partner";
  item.append(meta);
  const time = m.time;
  if (time !== undefined) {
    const jump = document.createElement("button");
    jump.className = "link";
    jump.textContent = format(time);
    jump.title = "Pause both here";
    jump.onclick = () => {
      if (local && connected) action(true, time);
    };
    meta.append(" · ", jump);
  }
  if (m.image) {
    const img = new Image();
    img.src = m.image;
    img.alt = "Shared video frame";
    img.onload = () => (log.scrollTop = log.scrollHeight);
    const shot = document.createElement("div");
    shot.className = "shot";
    shot.tabIndex = 0;
    shot.setAttribute("aria-label", "Screenshot actions");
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
      tool("Draw", () => editFrames([{ image: img.src, time }]));
    tool("Save", () => saveImage(img.src, time));
    tool("Delete", () => {
      if (m.text) shot.remove();
      else item.remove();
    }).title = "Delete screenshot for me only";
    shot.oncontextmenu = (event) => {
      event.preventDefault();
      shot.focus({ preventScroll: true });
    };
    shot.append(img, tools);
    item.append(shot);
  }
  item.append(m.text);
  const log = $("log");
  log.append(item);
  if (log.children.length > 100) log.firstElementChild?.remove();
  log.scrollTop = log.scrollHeight;
}
function post(text: string, frame: Frame | null = null) {
  if (!text && !frame) return false;
  if (chat.readyState !== "open" || chat.bufferedAmount > 64000) {
    notify("Chat is busy. Try again shortly.");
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
    notify("Frame too large. Try a different frame.");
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
    $("discard").click();
  }
};
$("reactions").onclick = (e) => {
  if (e.target instanceof HTMLButtonElement) post(e.target.textContent);
};
