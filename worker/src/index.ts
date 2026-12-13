import { promo } from "./promo";
import { Result, Schema as S } from "effect";
import { Invitation } from "./invitation";
import { page } from "./join";

export { Invitation };

// 64 KiB of payload, a 12-byte IV and a 16-byte tag, as unpadded base64url,
// wrapped in {"data":"..."}. Nothing larger is read or kept.
type Env = { ASSETS: Fetcher; INVITATIONS: DurableObjectNamespace<Invitation> };

const maxBody = Math.ceil(((65536 + 28) * 4) / 3) + 11;
const extension = "chrome-extension://dkafpfehocnaafipnkcmemkfpkfjkghp";
const landing = /^\/join\/[A-Za-z0-9_-]{22}$/;
const invitation = /^\/inv\/([A-Za-z0-9_-]{22})(\/reply)?$/;

// The only shape the relay reads. The string itself stays opaque.
const Envelope = S.Struct({ data: S.String });
const parse = S.decodeUnknownResult(S.fromJsonString(Envelope));

// Reads a stream up to the cap, so an oversized upload is cut off early.
async function read(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text;
    size += value.byteLength;
    if (size > maxBody) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

async function data(request: Request) {
  const text = request.body ? await read(request.body) : "";
  if (text === null) return "too large" as const;
  const parsed = parse(text);
  return Result.isSuccess(parsed) ? parsed.success : ("invalid" as const);
}

function reply(
  status: number,
  allow: string | undefined,
  body = "",
  headers: Record<string, string> = {},
) {
  return new Response(body || null, {
    status,
    headers: {
      "cache-control": "no-store",
      vary: "origin",
      ...headers,
      ...(body ? { "content-type": "application/json" } : {}),
      ...(allow ? { "access-control-allow-origin": allow } : {}),
    },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (
      pathname === "/duet.mp4" &&
      (request.method === "GET" || request.method === "HEAD")
    )
      return promo(request, env.ASSETS);
    // The landing page is the same for every invitation and never wakes one.
    if (
      (request.method === "GET" || request.method === "HEAD") &&
      landing.test(pathname)
    )
      return page();
    // The extension calls the relay with its host permission. It needs CORS
    // only when Chrome has limited that permission, and nobody else gets it.
    const allow =
      request.headers.get("origin") === extension ? extension : undefined;
    const id = invitation.exec(pathname)?.at(1);
    if (!id) {
      if (pathname === "/" && request.method === "GET")
        return new Response(
          "Duet invitation relay\n\nIt stores one encrypted invitation for up to five minutes, then deletes it. It carries no video, audio or chat.\n\nhttps://github.com/hmemcpy/duet/blob/main/docs/signaling.md\n",
          {
            headers: {
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        );
      return reply(404, allow);
    }
    if (request.method === "OPTIONS")
      return reply(204, allow, "", {
        "access-control-allow-methods": "GET, PUT, OPTIONS",
        "access-control-allow-headers": "content-type",
        "access-control-max-age": "86400",
      });
    const object = env.INVITATIONS.get(env.INVITATIONS.idFromName(id));
    const replyRoute = pathname.endsWith("/reply");
    if (request.method === "PUT") {
      const body = await data(request);
      if (body === "too large") return reply(413, allow);
      if (body === "invalid") return reply(400, allow);
      const outcome = replyRoute
        ? await object.answer(body.data)
        : await object.offer(body.data);
      return reply(
        outcome === "gone"
          ? 410
          : outcome === "stored"
            ? replyRoute
              ? 204
              : 201
            : 409,
        allow,
      );
    }
    if (request.method === "GET") {
      const outcome = replyRoute
        ? await object.collect()
        : await object.claim();
      return typeof outcome === "object"
        ? reply(200, allow, JSON.stringify(outcome))
        : reply(outcome === "gone" ? 410 : 404, allow);
    }
    return reply(405, allow, "", { allow: "GET, PUT, OPTIONS" });
  },
};
