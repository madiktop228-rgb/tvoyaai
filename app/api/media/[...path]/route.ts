const BOT_API_URL = (process.env.BOT_API_URL || "http://tvoya-bot:8080").replace(/\/+$/, "");

export const dynamic = "force-dynamic";

/** Stream a photo from the bot's media endpoint (ids are unguessable uuids, no initData needed). */
export async function GET(_request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const name = path.map((part) => encodeURIComponent(part)).join("/");
  try {
    const upstream = await fetch(`${BOT_API_URL}/miniapp/media/${name}`, { cache: "no-store", signal: AbortSignal.timeout(20000) });
    if (!upstream.ok || !upstream.body) return new Response("Not found", { status: upstream.status === 404 ? 404 : 502 });
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": upstream.headers.get("content-type") || "image/jpeg",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new Response("Unavailable", { status: 502 });
  }
}
