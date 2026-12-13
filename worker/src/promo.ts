// Workers Static Assets can return a full 200 even for a media range request.
// Only this single, bundled MP4 needs byte ranges for seeking.
export async function promo(request: Request, assets: Fetcher) {
  const range = request.method === "GET" ? request.headers.get("range") : null;
  const headers = new Headers(request.headers);
  headers.delete("range");
  headers.delete("if-range");
  const file = await assets.fetch(new Request(request, { headers }));
  if (file.status !== 200) return file;

  const out = new Headers(file.headers);
  out.set("Accept-Ranges", "bytes");
  out.set("Cache-Control", "public, max-age=3600, no-transform");
  const entire = () => new Response(file.body, { headers: out });
  if (!range) return entire();
  const validator = request.headers.get("if-range");
  if (
    validator &&
    validator !== out.get("etag") &&
    validator !== out.get("last-modified")
  )
    return entire();

  // Ignore unsupported units and multipart ranges, as permitted by HTTP.
  const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
  if (!match || !(match[1] || match[2])) return entire();
  // The internal asset binding sometimes omits the length on a cache miss.
  const length = Number(out.get("content-length"));
  const buffered = length > 0 ? undefined : await file.blob();
  const size = buffered?.size ?? length;
  const first = match[1]
    ? Number(match[1])
    : Math.max(0, size - Number(match[2]));
  const last =
    match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1;
  if (first > last) {
    if (!buffered) await file.body?.cancel();
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${size}` },
    });
  }
  out.set("Content-Range", `bytes ${first}-${last}/${size}`);
  out.set("Content-Length", String(last - first + 1));
  const body =
    !buffered && first === 0 && last === size - 1
      ? file.body
      : (buffered ?? (await file.blob())).slice(first, last + 1);
  return new Response(body, { status: 206, headers: out });
}
