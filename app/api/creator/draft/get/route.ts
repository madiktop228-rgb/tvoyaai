import { proxyToBot } from "../../../../lib/bot-proxy";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return proxyToBot(request, "creator/draft/get");
}
