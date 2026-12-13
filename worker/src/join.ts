const style = `
* {
  box-sizing: border-box;
}
:root {
  color-scheme: dark;
  --bg: #111922;
  --surface: #1b222c;
  --accent: #e6eaf0;
  --ink: #111922;
  --line: #2a3540;
  --muted: #8b939e;
  --text: #e6eaf0;
}
body {
  margin: 0;
  min-height: 100dvh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--bg);
  color: var(--text);
  font: 13px/1.5 Inter, system-ui, sans-serif;
}
main {
  width: 100%;
  max-width: 380px;
  padding: 16px;
  background: linear-gradient(#212831,#141b23);
  border: 1px solid var(--line);
  border-radius: 14px;
}
h1 {
  margin: 0 0 8px;
  font-size: 18px;
  line-height: 1.25;
  letter-spacing: -0.6px;
}
p {
  margin: 0 0 18px;
}
button {
  width: 100%;
  padding: 8px 12px;
  border: 1px solid transparent;
  border-radius: 12px;
  background: linear-gradient(#3b4650,#2a3540);
  border-color:#6f7884;
  color: var(--text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
button:hover:not(:disabled) {
  filter: brightness(1.08);
}
button:disabled {
  cursor: wait;
  opacity: 0.6;
}
button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}
.copy {
  margin-top: 10px;
  background: none;
  border-color: var(--line);
  color: var(--accent);
}
[hidden] {
  display: none;
}
#note {
  min-height: 40px;
  margin: 18px 0 0;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  color: var(--muted);
}
footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 6px 16px;
  margin-top: 14px;
  font-size: 12px;
  color: var(--muted);
}
footer span {
  flex: 1 1 200px;
}
a {
  color: inherit;
  white-space: nowrap;
}
`;

// Runs only on a click. The key stays in the link, which goes straight to the
// extension; this script never reads it and never makes a request. Without the
// extension, the same click offers the link to copy and paste into Duet.
const script = `
const russian = navigator.language.startsWith("ru");
document.documentElement.lang = russian ? "ru" : "en";
if (russian)
  for (const node of document.querySelectorAll("[data-ru]"))
    node.textContent = node.dataset.ru;
const join = document.getElementById("join");
const copy = document.getElementById("copy");
const note = document.getElementById("note");
const say = (english, translation) =>
  (note.textContent = russian ? translation : english);
const fallback = () => {
  copy.hidden = false;
  say(
    "Duet did not answer. Copy this link, then paste it into Duet.",
    "Duet не ответил. Скопируйте ссылку и вставьте её в Duet.",
  );
};
join.addEventListener("click", async () => {
  join.disabled = true;
  // An extension that stays silent gets the same way out as a missing one.
  const timer = setTimeout(fallback, 10000);
  try {
    // The extension answers false when it cannot take the invitation.
    const accepted = await chrome.runtime.sendMessage("dkafpfehocnaafipnkcmemkfpkfjkghp", { type: "duetJoin", url: location.href });
    clearTimeout(timer);
    if (accepted === false) return fallback();
    say(
      "Duet has your invitation. You can close this tab.",
      "Duet получил приглашение. Можно закрыть вкладку.",
    );
  } catch {
    clearTimeout(timer);
    fallback();
  }
});
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    say(
      "Copied. Paste the link into Duet.",
      "Скопировано. Вставьте ссылку в Duet.",
    );
  } catch {
    say(
      "Could not copy. Select the address bar and copy the address.",
      "Не удалось скопировать. Выделите адрес в адресной строке и скопируйте его.",
    );
  }
});
`;

const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <title data-ru="Смотрите вместе в Duet">Watch together on Duet</title>
    <style>${style}</style>
  </head>
  <body>
    <main>
      <svg width="36" height="32" viewBox="0 0 36 32" aria-label="Duet"><path fill="#219c82" d="M3 5Q3 0 8 3L27 14Q30 16 27 18L8 29Q3 32 3 27Z"/><path fill="#7be3c7" d="M15 7Q15 4 19 6L34 15Q36 16 34 17L19 26Q15 28 15 25Z"/></svg>
      <h1 data-ru="Друг ждёт вас, чтобы посмотреть вместе">
        Your friend is waiting to watch with you
      </h1>
      <p
        data-ru="Нажмите «Присоединиться», чтобы принять приглашение в Duet. До нажатия ничего не запускается."
      >
        Click Join to accept the invitation in Duet. Nothing starts until you
        click.
      </p>
      <button id="join" data-ru="Присоединиться">Join</button>
      <button
        id="copy"
        class="copy"
        hidden
        data-ru="Скопировать ссылку"
      >
        Copy this link
      </button>
      <p id="note" role="status"></p>
      <footer>
        <span
          data-ru="Ссылка и есть приглашение. Эта страница только передаёт её расширению Duet."
        >
          The link is the invitation. This page only hands it to the Duet
          extension.
        </span>
        <a
          href="https://github.com/hmemcpy/duet/blob/main/PRIVACY.md"
          data-ru="Конфиденциальность"
        >
          Privacy
        </a>
      </footer>
    </main>
    <script>${script}</script>
  </body>
</html>`;

const utf8 = new TextEncoder();
const hash = async (text: string) =>
  btoa(
    String.fromCharCode(
      ...new Uint8Array(
        await crypto.subtle.digest("SHA-256", utf8.encode(text)),
      ),
    ),
  );
// The page may run only the code above. It cannot load, send or embed anything.
const policy = (async () => {
  const code = await hash(script);
  const css = await hash(style);
  return `default-src 'none'; script-src 'sha256-${code}'; style-src 'sha256-${css}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
})();

export async function page() {
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": await policy,
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
      "x-content-type-options": "nosniff",
    },
  });
}
