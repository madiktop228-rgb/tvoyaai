const BOT_API_URL = (process.env.BOT_API_URL || "http://tvoya-bot:8080").replace(/\/+$/, "");

export const dynamic = "force-dynamic";

const PASS_HEADERS = ["content-length", "content-range", "accept-ranges", "etag", "last-modified"];

/** Stream a photo or video from the bot's media endpoint (ids are unguessable uuids, no initData needed).
 * Videos (/api/media/v/<id>.mp4) need HTTP Range for seeking and iOS playback: the Range header goes upstream and
 * 206 / Content-Range come back unchanged. */
export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const name = path.map((part) => encodeURIComponent(part)).join("/");
  const isVideo = name.endsWith(".mp4");
  const range = request.headers.get("range");
  try {
    const upstream = await fetch(`${BOT_API_URL}/miniapp/media/${name}`, {
      cache: "no-store",
      headers: range ? { Range: range } : undefined,
      signal: AbortSignal.timeout(isVideo ? 60000 : 20000),
    });
    if (upstream.status === 416) return new Response(null, { status: 416, headers: { "Content-Range": upstream.headers.get("content-range") || "" } });
    if (!upstream.ok || !upstream.body) return new Response("Not found", { status: upstream.status === 404 ? 404 : 502 });
    const headers = new Headers({
      "Content-Type": upstream.headers.get("content-type") || (isVideo ? "video/mp4" : "image/jpeg"),
      "Cache-Control": isVideo ? "private, max-age=86400" : "public, max-age=31536000, immutable",
    });
    for (const key of PASS_HEADERS) {
      const value = upstream.headers.get(key);
      if (value) headers.set(key, value);
    }
    if (isVideo && !headers.has("accept-ranges")) headers.set("Accept-Ranges", "bytes");
    return new Response(upstream.body, { status: upstream.status === 206 ? 206 : 200, headers });
  } catch {
    return new Response("Unavailable", { status: 502 });
  }
}
