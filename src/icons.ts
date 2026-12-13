const paths = {
  play: "M6 4l13 8-13 8z",
  pause: "M8 5v14M16 5v14",
  call: "M7 3H4a1 1 0 0 0-1 1c0 9 8 17 17 17a1 1 0 0 0 1-1v-4l-5-2-2 2a15 15 0 0 1-6-6l2-2-2-5z",
  leave: "M10 4H4v16h6M9 12h12m-5-5 5 5-5 5",
  capture: "M3 8h4l2-3h6l2 3h4v12H3z M16 14a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  send: "M3 4l18 8-18 8 3-8z M6 12h15",
  close: "M6 6l12 12M6 18L18 6",
  draw: "M4 16L16 4l4 4-12 12H4z M13 7l4 4",
  save: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  trash: "M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  react: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 14q4 6 8 0M9 9v1m6-1v1",
  toolbar: "M3 4h18v16H3z M7 9h.5m4 0h.5m4 0h.5",
  history: "M3 5v5h5M3 10a9 9 0 1 1 1 7M12 7v5l3 2",
};

export function icon(
  button: HTMLButtonElement,
  name: keyof typeof paths,
  label: string,
) {
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
}
