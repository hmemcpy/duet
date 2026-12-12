import { Option, Schema as S } from "effect";

import { Contribution } from "./protocol";
const FriendSchema = S.Struct({
  name: S.String.check(S.isTrimmed(), S.isMinLength(1), S.isMaxLength(32)),
  secret: Contribution,
});
export type Friend = typeof FriendSchema.Type;
const parse = S.decodeUnknownOption(S.fromJsonString(FriendSchema));
const prefix = "duet.friend.";
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (text: string) =>
  Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const utf8 = new TextEncoder();
const digest = async (text: string) =>
  encode(
    new Uint8Array(await crypto.subtle.digest("SHA-256", utf8.encode(text))),
  );
export function contribution() {
  return encode(crypto.getRandomValues(new Uint8Array(32)));
}
export async function remember(name: string, host: string, guest: string) {
  const secret = await digest(`duet-friend-v1:${host}:${guest}`);
  const id = (await digest(secret)).slice(0, 12);
  const friend = S.decodeUnknownSync(FriendSchema)({ name, secret });
  localStorage.setItem(prefix + id, JSON.stringify(friend));
  return { id, ...friend };
}
export function friends() {
  return Object.keys(localStorage)
    .filter((k) => k.startsWith(prefix))
    .flatMap((k) => {
      const entry = parse(localStorage.getItem(k));
      return Option.isSome(entry)
        ? [{ id: k.slice(prefix.length), ...entry.value }]
        : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
export function forget(id: string) {
  localStorage.removeItem(prefix + id);
}
export type SavedFriend = Friend & { id: string };
function key(friend: Friend) {
  return crypto.subtle.importKey(
    "raw",
    decode(friend.secret),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
}

// Bind each answer to the exact offer, so an older reply cannot complete a new invite.
export async function seal(friend: SavedFriend, code: string, offer = "") {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header = `df1:${friend.id}:${Math.floor(Date.now() / 1000)}:`;
  const body = decode(code.slice(code.lastIndexOf(":") + 1));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: utf8.encode(header + offer) },
    await key(friend),
    body,
  );
  return header + encode(iv) + encode(new Uint8Array(cipher));
}
export async function openInvite(
  text: string,
  saved: readonly SavedFriend[],
  offer = "",
) {
  if (text.length > 17000) throw Error("Too long");
  const [, id, stamp, body] =
    /^df1:([A-Za-z0-9+/]{12}):(\d{10}):([A-Za-z0-9+/]+=*)$/.exec(text) ?? [];
  const friend = saved.find((f) => f.id === id);
  if (
    !friend ||
    !body ||
    !stamp ||
    Math.abs(Date.now() / 1000 - Number(stamp)) > 600
  )
    throw Error("Unknown or expired invite");
  const header = `df1:${id}:${stamp}:`;
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: decode(body.slice(0, 16)),
      additionalData: utf8.encode(header + offer),
    },
    await key(friend),
    decode(body.slice(16)),
  );
  return {
    friend,
    code: `duet1:${offer ? "answer" : "offer"}:${encode(new Uint8Array(plain))}`,
  };
}
