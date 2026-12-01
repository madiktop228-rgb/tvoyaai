import { NextResponse } from "next/server";

const BOT_API_URL = (process.env.BOT_API_URL || "http://tvoya-bot:8080").replace(/\/+$/, "");

/** Forward a Mini App request body (including Telegram initData) to the bot API, which is the source of truth. */
export async function proxyToBot(request: Request, path: string, timeoutMs = 15000, maxBytes = 256 * 1024) {
  let body: string;
  try {
    body = await request.text();
    if (body.length > maxBytes) return NextResponse.json({ code: "bad_request", error: "Слишком большой запрос" }, { status: 413 });
  } catch {
    return NextResponse.json({ code: "bad_request", error: "Некорректный запрос" }, { status: 400 });
  }
  try {
    const response = await fetch(`${BOT_API_URL}/miniapp/${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    return new NextResponse(text, { status: response.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(`Bot API ${path} unavailable`, error);
    return NextResponse.json({ code: "upstream", error: "Сервис временно недоступен" }, { status: 502 });
  }
}
