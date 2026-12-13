import { joinOrigin } from "./signaling";
// A development endpoint alone must never enable invitations in a ZIP.
const endpoint = new URL(joinOrigin);
export const linksEnabled =
  chrome.runtime
    .getManifest()
    .externally_connectable?.matches?.includes(
      `${endpoint.protocol}//${endpoint.hostname}/join/*`,
    ) === true;
export function isJoin(raw: unknown): raw is string {
  if (!linksEnabled || typeof raw !== "string" || raw.length > 2048)
    return false;
  try {
    const url = new URL(raw);
    return (
      url.origin === joinOrigin &&
      !url.username &&
      !url.password &&
      !url.search &&
      /^\/join\/[A-Za-z0-9_-]{22}$/.test(url.pathname) &&
      /^#[A-Za-z0-9_-]{43}$/.test(url.hash)
    );
  } catch {
    return false;
  }
}
