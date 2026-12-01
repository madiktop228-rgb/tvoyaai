import { proxyToBot } from "../../../lib/bot-proxy";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(request: Request) {
  return proxyToBot(request, "creator/create", 90000);
}
