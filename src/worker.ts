import { isJoin } from "./join";
chrome.action.onClicked.addListener((tab) =>
  chrome.sidePanel.open({ windowId: tab.windowId }),
);

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (request !== "watch" || !sender.tab) return;
  // Open synchronously with the gesture from the content script.
  chrome.sidePanel.open({ windowId: sender.tab.windowId }).then(
    () => reply(true),
    () => reply(false),
  );
  return true;
});

async function registerDiscovery() {
  const { origins = [] } = await chrome.permissions.getAll();
  const matches = origins.filter((origin) => /^https?:/.test(origin));
  const id = "duet-discovery";
  const existing = await chrome.scripting.getRegisteredContentScripts({
    ids: [id],
  });
  if (existing.length)
    await chrome.scripting.unregisterContentScripts({ ids: [id] });
  if (!matches.length) return;
  await chrome.scripting.registerContentScripts([
    { id, matches, allFrames: true, js: ["discover.js"] },
  ]);
  for (const tab of await chrome.tabs.query({ url: matches })) {
    if (tab.id !== undefined)
      await chrome.scripting
        .executeScript({
          target: { tabId: tab.id, allFrames: true },
          files: ["discover.js"],
        })
        .catch(() => {});
  }
}
chrome.runtime.onInstalled.addListener(({ reason }) => {
  if (reason === "install") void chrome.runtime.openOptionsPage();
  void registerDiscovery();
});
chrome.permissions.onAdded.addListener(registerDiscovery);
chrome.permissions.onRemoved.addListener(() => {
  void chrome.storage.local.set({ accessChanged: Date.now() });
  void registerDiscovery();
});
chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (request !== "allowed" || !sender.url) return;
  chrome.permissions
    .contains({ origins: [new URL(sender.url).origin + "/*"] })
    .then(reply);
  return true;
});

function openInvitation(
  message: unknown,
  sender: chrome.runtime.MessageSender,
  reply: (accepted: boolean) => void,
) {
  const id = sender.tab?.windowId;
  if (
    id === undefined ||
    sender.frameId !== 0 ||
    !sender.url ||
    !message ||
    typeof message !== "object" ||
    !("type" in message) ||
    message.type !== "duetJoin" ||
    !("url" in message) ||
    !isJoin(message.url) ||
    sender.origin !== new URL(message.url).origin ||
    (message.url !== sender.url && message.url.split("#")[0] !== sender.url)
  )
    return;
  // Keep the user gesture for opening Chrome's native panel. The receiver
  // reviews the invitation before starting WebRTC or opening the video.
  const url = message.url;
  chrome.sidePanel
    .open({ windowId: id })
    .then(() =>
      chrome.storage.session.set({
        ["join-" + id]: { url, expires: Date.now() + 300000 },
      }),
    )
    .then(
      () => reply(true),
      () => reply(false),
    );
  return true;
}
chrome.runtime.onMessage.addListener(openInvitation);
chrome.runtime.onMessageExternal.addListener(openInvitation);
