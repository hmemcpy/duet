const style = `
* {
  box-sizing: border-box;
}
:root {
  color-scheme: dark;
  --bg: #111922;
  --accent: #e6eaf0;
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
#note:empty {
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
a {
  color: inherit;
  white-space: nowrap;
}
`;

// Runs only on a click. The key stays in the link, which goes straight to the
// extension; this script never reads it and never makes a request. Without the
// extension, the same click offers the link to copy and paste into Duet.
const script = `
const join = document.getElementById("join");
const copy = document.getElementById("copy");
const note = document.getElementById("note");
const fallback = () => {
  copy.hidden = false;
  note.textContent = "Duet did not answer. Copy this link, then paste it into Duet.";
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
    note.textContent = "Duet has your invitation. You can close this tab.";
  } catch {
    clearTimeout(timer);
    fallback();
  }
});
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    note.textContent = "Copied. Paste the link into Duet.";
  } catch {
    note.textContent = "Could not copy. Select the address bar and copy the address.";
  }
});
`;

const mark =
  '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="32" viewBox="0 0 36 32" aria-label="Duet"><path fill="#219c82" d="M3 5Q3 0 8 3L27 14Q30 16 27 18L8 29Q3 32 3 27Z"/><path fill="#7be3c7" d="M15 7Q15 4 19 6L34 15Q36 16 34 17L19 26Q15 28 15 25Z"/></svg>';
const html = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex, nofollow" />
    <link rel="icon" href="data:image/svg+xml,${encodeURIComponent(mark)}" />
    <title>Duet • Watch Together</title>
    <meta property="og:title" content="Duet • Watch Together" />
    <meta property="og:description" content="You share the remote. Duet syncs play, pause and rewind without streaming the movie." />
    <meta property="og:image" content="https://getduet.link/og-wide.jpg" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Duet • Watch Together" />
    <style>${style}</style>
  </head>
  <body>
    <main>
      ${mark}
      <h1>Watch Together</h1>
      <p>Click Join to review the invitation in Duet.</p>
      <button id="join">Join</button>
      <button id="copy" class="copy" hidden>Copy this link</button>
      <p id="note" role="status"></p>
      <footer>
        <a href="https://github.com/hmemcpy/duet/blob/main/PRIVACY.md">Privacy</a>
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
  return `default-src 'none'; img-src data:; script-src 'sha256-${code}'; style-src 'sha256-${css}'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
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
