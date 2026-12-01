import { proxyToBot } from "../../../lib/bot-proxy";

export const dynamic = "force-dynamic";

/** The user's photo travels as base64 JSON (client-side downscaled): a larger body limit and a longer timeout (vision + reply). */
export async function POST(request: Request) {
  return proxyToBot(request, "chat/photo", 90000, 9 * 1024 * 1024);
}
