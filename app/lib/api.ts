import type { ApiResult, ChatPhoto, ChatVideo } from "./types";

export async function callApi<T = object>(path: string, body: Record<string, unknown> = {}): Promise<ApiResult<T>> {
  const initData = typeof window === "undefined" ? "" : window.Telegram?.WebApp?.initData || "";
  try {
    const response = await fetch(`/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, initData }) });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { code: "network", error: "Нет соединения" } as ApiResult<T>["data"] };
  }
}

/** Bot media paths come as /miniapp/media/… (or already /api/media/…): the client always reads them through the Next proxy. */
export const mediaUrl = (url: string) => (url.startsWith("/miniapp/media/") ? url.replace("/miniapp/media/", "/api/media/") : url);

export const normPhoto = (photo: ChatPhoto): ChatPhoto => ({ ...photo, url: mediaUrl(photo.url), caption: photo.caption ?? "" });

export const normVideo = (video: ChatVideo): ChatVideo => ({
  ...video, url: video.url ? mediaUrl(video.url) : undefined, poster: video.poster ? mediaUrl(video.poster) : "", caption: video.caption ?? "",
});
