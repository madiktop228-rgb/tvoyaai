import type { Currency, ModelId, RelationshipTone, ResponseStyleId } from "../product-data";

export type ChatVideo = { id: string; locked: boolean; url?: string; poster: string; price?: number; caption?: string; duration?: number };
/** `video` is set on profile-carousel slides that are her clips (url = the poster). */
export type ChatPhoto = { id: string; url: string; locked: boolean; price?: number; caption?: string; video?: ChatVideo };
export type ReplyQuote = { role: "user" | "assistant"; text: string };
export type Message = {
  id: string; role: "user" | "assistant"; content: string; createdAt: number; photo?: ChatPhoto; video?: ChatVideo;
  /** Row id on the server (chat_messages.id); absent for openers and photos. Rewind targets it. */
  serverId?: number;
  /** Emoji the user put on this message; reactionsSent are the ones already reported to the model. */
  reactions?: string[]; reactionsSent?: string[];
  replyTo?: ReplyQuote;
  /** The user edited this message after sending (local label «изменено»). */
  edited?: boolean;
};
export type ChatRecord = { characterId: string; messages: Message[]; updatedAt: number; storyId?: string };
export type ChatMap = Record<string, ChatRecord>;
export type PairConfig = { scenario: number; storyId?: string; tone: RelationshipTone; model: ModelId; style: ResponseStyleId };
export type PairMap = Record<string, PairConfig>;

export type Reward = { amount: number; currency: Currency };
export type ServerTask = { id: string; title: string; text: string; reward: number; currency: Currency; rewards: Reward[]; progress: number; goal: number; claimed: boolean; verified: boolean; repeatable?: boolean; link?: string };
export type ServerRewards = {
  daily: { claimed_today: boolean; streak_day: number; rewards: Reward[]; next_claim_at: string };
  tasks: ServerTask[];
  referral: { link: string; invited: number; activated: number; earned: number; earned_energy: number };
};
export type AppState = {
  pairs: string[]; configs: PairMap; settings: { initiative: boolean; photos: boolean; rpg: boolean; noHints: boolean };
  /** Server-owned balances (never persisted locally). regenAt = epoch ms of the next free +1 energy, 0 when not regenerating. */
  energy: number; coins: number; regenAt: number; regenCap: number; regenInterval: number;
  owned: string[]; claimed: string[]; adultConfirmed: boolean; messagesTotal: number; photoUnlocks: Record<string, number[]>;
  /** Server flag: story photos (library or generation) are available. */
  photosEnabled: boolean;
  /** Server flags: at least one purchase (videos are sold to payers only); on-demand video generation is available. */
  payer: boolean; videosEnabled: boolean;
  /** Daily streak, task list and referral data, all rendered from the server. */
  server: ServerRewards | null;
};
export type Economy = { energy: number; coins: number; regen: { cap: number; interval_seconds: number; next_in_seconds: number } };
export type Me = ServerRewards & Economy & {
  adult_confirmed: boolean; bot_username?: string; settings?: { initiative: boolean }; owned: string[]; claimed_tasks: string[]; messages_total: number; photo_unlocks: Record<string, number[]>; photos_enabled?: boolean;
  payer?: boolean; videos_enabled?: boolean;
};
export type SponsorTask = { id: number; provider: string; url: string; title: string; reward: number; currency: "energy" | "coins" };
export type ApiResult<T> = { ok: boolean; status: number; data: T & { code?: string; error?: string } };
export type TelegramUser = { id?: number; first_name?: string; last_name?: string; username?: string; photo_url?: string };
export type TelegramWebApp = {
  ready?: () => void; expand?: () => void; initData?: string; initDataUnsafe?: { user?: TelegramUser; start_param?: string };
  safeAreaInset?: { top: number; bottom: number; left: number; right: number };
  contentSafeAreaInset?: { top: number; bottom: number; left: number; right: number };
  onEvent?: (event: string, callback: () => void) => void;
  offEvent?: (event: string, callback: () => void) => void;
  close?: () => void;
  openTelegramLink?: (url: string) => void;
  openInvoice?: (url: string, callback: (status: "paid" | "cancelled" | "failed" | "pending") => void) => void;
  addToHomeScreen?: () => void;
  checkHomeScreenStatus?: (callback: (status: "unsupported" | "unknown" | "added" | "missed") => void) => void;
  requestWriteAccess?: (callback: (allowed: boolean) => void) => void;
  HapticFeedback?: { impactOccurred?: (style: "light" | "medium") => void; notificationOccurred?: (type: "success" | "error") => void };
};

declare global { interface Window { Telegram?: { WebApp?: TelegramWebApp } } }

export type { ModelId, ResponseStyleId, RelationshipTone };
