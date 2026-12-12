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
