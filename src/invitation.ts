// The page can address the store build directly. An unpacked build has a
// different ID, so forward its trusted click inside this extension instead.
if (chrome.runtime.id !== "dkafpfehocnaafipnkcmemkfpkfjkghp") {
  window.addEventListener(
    "click",
    (event) => {
      const join = document.getElementById("join");
      if (
        !(join instanceof HTMLButtonElement) ||
        join.disabled ||
        !(event.target instanceof Node) ||
        !join.contains(event.target)
      )
        return;
      // Prevent the page's store-ID handler from starting a second claim.
      event.stopImmediatePropagation();
      if (!event.isTrusted) return;
      join.disabled = true;
      const note = document.getElementById("note");
      const russian = document.documentElement.lang === "ru";
      const fallback = () => {
        const copy = document.getElementById("copy");
        if (copy) copy.hidden = false;
        if (note)
          note.textContent = russian
            ? "Скопируйте ссылку и вставьте её в Duet."
            : "Copy this link and paste it into Duet.";
      };
      const timeout = window.setTimeout(fallback, 10000);
      chrome.runtime
        .sendMessage({ type: "duetJoin", url: location.href })
        .then((accepted: unknown) => {
          if (accepted !== true) return fallback();
          if (note)
            note.textContent = russian
              ? "Проверьте приглашение в боковой панели Duet."
              : "Review the invitation in the Duet side panel.";
        }, fallback)
        .finally(() => window.clearTimeout(timeout));
    },
    true,
  );
}
