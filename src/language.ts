export const t = (english: string, russian: string) =>
  document.documentElement.lang === "ru" ? russian : english;

export function localize(language: string | undefined) {
  document.documentElement.lang = (language || navigator.language).startsWith(
    "ru",
  )
    ? "ru"
    : "en";
  if (document.documentElement.lang !== "ru") return;
  for (const node of document.querySelectorAll<HTMLElement>("[data-ru]")) {
    const translation = node.dataset.ru;
    if (!translation) continue;
    if (
      node instanceof HTMLTextAreaElement ||
      node instanceof HTMLInputElement
    ) {
      node.placeholder = translation;
      node.setAttribute("aria-label", translation);
    } else if (node.hasAttribute("aria-label"))
      node.setAttribute("aria-label", translation);
    else node.textContent = translation;
  }
}
