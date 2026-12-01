"use client";

import Image from "next/image";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AppIcon, CoinIcon, StarIcon, type IconId } from "./icons";
import { hooks, stories, type Story } from "./stories";
import { Character, CharacterCategory, Gender, TYPE_OPTIONS, characterById, characters } from "./characters";
import {
  BillingPeriod, ModelId, PlanId, RelationshipTone, ResponseStyleId, ShopCategory,
  hasPlan, models, planById, plans, responseStyles, shopCategories, shopItems,
} from "./product-data";

type Section = "feed" | "pairs" | "shop" | "tasks" | "plans" | "profile";
type CategoryFilter = "all" | CharacterCategory;
type Message = { id: string; role: "user" | "assistant"; content: string; createdAt: number };
type ChatRecord = { characterId: string; messages: Message[]; updatedAt: number; storyId?: string };
type ChatMap = Record<string, ChatRecord>;
type PairConfig = { scenario: number; storyId?: string; tone: RelationshipTone; model: ModelId; style: ResponseStyleId };
type PairMap = Record<string, PairConfig>;
type Usage = { date: string; messages: number; photos: number; voices: number; videos: number };
type AppState = {
  coins: number; plan: PlanId; planUntil: number; pairs: string[]; configs: PairMap; owned: string[];
  dailyClaim: string; claimed: string[]; settings: { initiative: boolean; photos: boolean; rpg: boolean; noHints: boolean };
  usage: Usage;
  /** Server-owned (never persisted locally): daily message limit (null = unlimited), packs, adult flag, DB message count. */
  messageLimit: number | null; messagePack: number; adultConfirmed: boolean; messagesTotal: number;
  /** Daily streak, task list and referral data, all rendered from the server. */
  server: ServerRewards | null;
};
type ServerTask = { id: string; title: string; text: string; reward: number; progress: number; goal: number; claimed: boolean; verified: boolean; repeatable?: boolean };
type ServerRewards = {
  daily: { claimed_today: boolean; streak_day: number; rewards: number[] };
  tasks: ServerTask[];
  referral: { link: string; invited: number; activated: number; earned: number };
};
type Me = ServerRewards & {
  plan: PlanId; plan_until: string | null; adult_confirmed: boolean; coins: number; owned: string[];
  usage: { date: string; messages_used: number; messages_limit: number | null };
  message_pack: number; claimed_tasks: string[]; messages_total: number;
};
type ApiResult<T> = { ok: boolean; status: number; data: T & { code?: string; error?: string } };
type InvoiceProduct = "messages_30" | "unlimited_day" | "premium_month" | "plan_basic" | "plan_premium" | "plan_vip" | "plan_elite" | "plan_ultimate" | "plan_basic_year" | "plan_premium_year" | "plan_vip_year" | "plan_elite_year" | "plan_ultimate_year" | "coins_100" | "coins_500" | "coins_1200";
type TelegramUser = { id?: number; first_name?: string; last_name?: string; username?: string; photo_url?: string };
type TelegramWebApp = {
  ready?: () => void; expand?: () => void; initData?: string; initDataUnsafe?: { user?: TelegramUser };
  safeAreaInset?: { top: number; bottom: number; left: number; right: number };
  contentSafeAreaInset?: { top: number; bottom: number; left: number; right: number };
  onEvent?: (event: "safeAreaChanged" | "contentSafeAreaChanged", callback: () => void) => void;
  offEvent?: (event: "safeAreaChanged" | "contentSafeAreaChanged", callback: () => void) => void;
  close?: () => void;
  openTelegramLink?: (url: string) => void;
  openInvoice?: (url: string, callback: (status: "paid" | "cancelled" | "failed" | "pending") => void) => void;
  HapticFeedback?: { impactOccurred?: (style: "light" | "medium") => void; notificationOccurred?: (type: "success" | "error") => void };
};

declare global { interface Window { Telegram?: { WebApp?: TelegramWebApp } } }

const STORE_KEY = "tvoyaaibot:product:v5";
const GUEST_NOTICE = "Откройте приложение в Telegram, чтобы начать общение";
const AGE_KEY = "tvoya:age_ok";
const CHAT_KEY = "tvoyaaibot:chats:v3";
const FAVORITE_KEY = "tvoyaaibot:favorites:v2";
const today = () => new Date().toISOString().slice(0, 10);
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const defaultConfig = (): PairConfig => ({ scenario: 0, tone: "mature", model: "qwen", style: "standard" });
const initialState = (): AppState => ({
  coins: 0, plan: "free", planUntil: 0, pairs: [], configs: {}, owned: [], dailyClaim: "", claimed: [],
  settings: { initiative: true, photos: true, rpg: false, noHints: false },
  usage: { date: today(), messages: 0, photos: 0, voices: 0, videos: 0 },
  messageLimit: planById.free.messageLimit, messagePack: 0, adultConfirmed: false, messagesTotal: 0, server: null,
});

async function callApi<T = object>(path: string, body: Record<string, unknown> = {}): Promise<ApiResult<T>> {
  const initData = window.Telegram?.WebApp?.initData || "";
  try {
    const response = await fetch(`/api/${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, initData }) });
    const data = await response.json().catch(() => ({}));
    return { ok: response.ok, status: response.status, data };
  } catch {
    return { ok: false, status: 0, data: { code: "network", error: "Нет соединения" } as ApiResult<T>["data"] };
  }
}
const dayOfYear = () => { const now = new Date(); return Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(now.getFullYear(), 0, 0)) / 86400000); };
const TYPE_PRIORITY = ["Доминантная", "Покорная", "Милфа", "Суккуб", "Страстная", "Яндере", "Кэтгёрл", "Гяру", "Вампир", "Эльф", "Onee-сан", "Фембой"];
const orderedTypes: string[] = [...TYPE_PRIORITY, ...TYPE_OPTIONS.filter((type) => !TYPE_PRIORITY.includes(type))];
const popularTop = [...characters].sort((a, b) => b.chats - a.chats).slice(0, 5);
const featuredList = (() => { const shift = dayOfYear() % popularTop.length; return [...popularTop.slice(shift), ...popularTop.slice(0, shift)]; })();
const onlineList = (() => { const n = characters.length; const day = dayOfYear(); return characters.map((c, i) => ({ c, k: (i * 7 + day * 3) % n })).sort((a, b) => a.k - b.k).slice(0, 10).map((x) => x.c); })();
const onlineIds = new Set(onlineList.map((c) => c.id));
const fmt = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(1)}K` : `${value}`;
/** Story chosen in a pair config. Old localStorage pairs only have a scenario index, so fall back to it. */
const storyOf = (character: Character, config?: Pick<PairConfig, "scenario" | "storyId">): Story | undefined => {
  const list = stories[character.id] || [];
  return list.find((item) => item.id === config?.storyId) ?? list[config?.scenario ?? 0] ?? list[0];
};
const MODE_LABEL: Record<Story["mode"], string> = { chat: "Переписка", roleplay: "Ролевая" };
const pad2 = (value: number) => String(value).padStart(2, "0");
const clock = (date: Date) => `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
/** One short line of a chat-mode opener, for the inbox preview. */
const previewLine = (opener: string) => { const lines = opener.split("\n").map((line) => line.trim()).filter(Boolean); return lines.find((line) => line.length >= 14) ?? lines[0] ?? ""; };
const INBOX_AGES = [2, 5, 13, 26, 41, 68, 95]; // minutes ago, newest first
type InboxItem = { character: Character; story: Story; minutes: number };
const inboxItems = (): InboxItem[] => {
  const day = dayOfYear();
  return INBOX_AGES.map((minutes, index) => {
    const character = characters[(day * 5 + index * 7 + 3) % characters.length]; // 7 and 5 are coprime with 24: no repeats
    const chatStories = (stories[character.id] || []).filter((item) => item.mode === "chat");
    return { character, story: chatStories[(day + index) % chatStories.length], minutes };
  }).filter((item) => item.story);
};

/** Render *действия* from the model as italics; everything else stays plain text. */
function renderMessage(text: string) {
  return text.split(/(\*[^*\n]{1,400}\*)/g).map((part, index) =>
    part.length > 2 && part.startsWith("*") && part.endsWith("*") ? <em key={index}>{part.slice(1, -1)}</em> : part,
  );
}

export default function Home() {
  const [section, setSection] = useState<Section>("feed");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sort, setSort] = useState<"popular" | "new">("popular");
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set());
  const [selectedGenders, setSelectedGenders] = useState<Set<Gender>>(new Set(["female", "male", "other"]));
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [detailId, setDetailId] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatMap>({});
  const [app, setApp] = useState<AppState>(initialState);
  const [draftConfig, setDraftConfig] = useState<PairConfig>(defaultConfig);
  const [message, setMessage] = useState("");
  const [typing, setTyping] = useState(false);
  const [shopFilter, setShopFilter] = useState<Set<ShopCategory>>(new Set(shopCategories.map((item) => item.id)));
  const [billing, setBilling] = useState<BillingPeriod>("month");
  const [paying, setPaying] = useState<InvoiceProduct | null>(null);
  const [notice, setNotice] = useState("");
  const [hydrated, setHydrated] = useState(false);
  const [user, setUser] = useState<TelegramUser>({ first_name: "Гость" });
  const [guest, setGuest] = useState(false);
  const [adultOpen, setAdultOpen] = useState(false);
  const [ageState, setAgeState] = useState<"pending" | "ask" | "denied" | "ok">("pending");
  const listRef = useRef<HTMLDivElement>(null);

  const active = activeId ? characterById[activeId] : undefined;
  const detail = detailId ? characterById[detailId] : undefined;
  const activeChat = activeId ? chats[activeId] : undefined;
  const effectivePlan: PlanId = app.planUntil > Date.now() ? app.plan : "free";
  const plan = planById[effectivePlan];
  const remaining = app.messageLimit === null ? Infinity : Math.max(0, app.messageLimit - app.usage.messages) + app.messagePack;

  const applyMe = useCallback((me: Me) => {
    setApp((current) => ({
      ...current, coins: me.coins, plan: me.plan, planUntil: me.plan_until ? Date.parse(me.plan_until) : 0, owned: me.owned,
      usage: { ...current.usage, date: me.usage.date, messages: me.usage.messages_used },
      messageLimit: me.usage.messages_limit, messagePack: me.message_pack, adultConfirmed: me.adult_confirmed,
      dailyClaim: me.daily.claimed_today ? today() : "", claimed: me.claimed_tasks, messagesTotal: me.messages_total,
      server: { daily: me.daily, tasks: me.tasks, referral: me.referral },
    }));
  }, []);
  const refreshMe = useCallback(async () => {
    const result = await callApi<Me>("me");
    if (result.ok) applyMe(result.data);
    return result.ok ? result.data : null;
  }, [applyMe]);
  const requireTelegram = () => { if (guest) { toast(GUEST_NOTICE); return false; } return true; };

  useEffect(() => {
    let webApp: TelegramWebApp | undefined;
    let cancelled = false;
    const applySafeArea = () => {
      const css = getComputedStyle(document.documentElement);
      const top = Math.max(webApp?.safeAreaInset?.top || 0, webApp?.contentSafeAreaInset?.top || 0,
        Number.parseFloat(css.getPropertyValue("--tg-safe-area-inset-top")) || 0,
        Number.parseFloat(css.getPropertyValue("--tg-content-safe-area-inset-top")) || 0);
      const bottom = Math.max(webApp?.safeAreaInset?.bottom || 0, webApp?.contentSafeAreaInset?.bottom || 0,
        Number.parseFloat(css.getPropertyValue("--tg-safe-area-inset-bottom")) || 0,
        Number.parseFloat(css.getPropertyValue("--tg-content-safe-area-inset-bottom")) || 0);
      document.documentElement.style.setProperty("--app-safe-top", `${top}px`);
      document.documentElement.style.setProperty("--app-safe-bottom", `${bottom}px`);
    };
    applySafeArea();
    // telegram-web-app.js may finish loading after hydration: wait for it before deciding "guest".
    const connectTelegram = (attempt = 0) => {
      if (cancelled) return;
      const candidate = window.Telegram?.WebApp;
      if (!candidate?.initData && attempt < 60) { window.setTimeout(() => connectTelegram(attempt + 1), 50); return; }
      webApp = candidate;
      webApp?.ready?.(); webApp?.expand?.(); applySafeArea();
      if (webApp?.initDataUnsafe?.user) setUser(webApp.initDataUnsafe.user);
      webApp?.onEvent?.("safeAreaChanged", applySafeArea); webApp?.onEvent?.("contentSafeAreaChanged", applySafeArea);
      if (webApp?.initData) {
        setGuest(false);
        void refreshMe().then((me) => {
          let ageOk = false;
          try { ageOk = localStorage.getItem(AGE_KEY) === "1"; } catch { /* storage unavailable */ }
          if (me && ageOk && !me.adult_confirmed) void callApi("adult/confirm").then(() => refreshMe());
        });
      } else setGuest(true);
    };
    connectTelegram();
    try {
      const stored = JSON.parse(localStorage.getItem(STORE_KEY) || "null") as Pick<AppState, "pairs" | "configs" | "settings"> | null;
      const storedChats = JSON.parse(localStorage.getItem(CHAT_KEY) || "{}") as ChatMap;
      const storedFavorites = JSON.parse(localStorage.getItem(FAVORITE_KEY) || "[]") as string[];
      if (stored) setApp((current) => ({ ...current, pairs: stored.pairs || [], configs: stored.configs || {}, settings: { ...current.settings, ...stored.settings } }));
      setChats(storedChats); setFavorites(new Set(storedFavorites));
    } catch { /* Device-local data can safely reset. */ }
    try { setAgeState(localStorage.getItem(AGE_KEY) === "1" ? "ok" : "ask"); } catch { setAgeState("ask"); }
    setHydrated(true);
    return () => { cancelled = true; webApp?.offEvent?.("safeAreaChanged", applySafeArea); webApp?.offEvent?.("contentSafeAreaChanged", applySafeArea); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (hydrated) localStorage.setItem(STORE_KEY, JSON.stringify({ pairs: app.pairs, configs: app.configs, settings: app.settings })); }, [app.pairs, app.configs, app.settings, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(CHAT_KEY, JSON.stringify(chats)); }, [chats, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(FAVORITE_KEY, JSON.stringify([...favorites])); }, [favorites, hydrated]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [activeChat?.messages.length, typing]);
  useEffect(() => { document.body.style.overflow = detailId || activeId || filterOpen ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [detailId, activeId, filterOpen]);

  const filtered = useMemo(() => characters.filter((character) => {
    const text = `${character.name} ${character.subtitle} ${character.types.join(" ")} ${character.traits.join(" ")}`.toLowerCase();
    return (category === "all" || character.category === category) && selectedGenders.has(character.gender)
      && (!selectedTypes.size || [...selectedTypes].some((type) => character.types.includes(type)))
      && (!query.trim() || text.includes(query.trim().toLowerCase()));
  }).sort((a, b) => sort === "popular" ? b.chats - a.chats : b.created - a.created), [category, query, selectedGenders, selectedTypes, sort]);

  const chatList = useMemo(() => Object.values(chats).filter((chat) => chat.messages.length).sort((a, b) => b.updatedAt - a.updatedAt), [chats]);
  const openDetail = (character: Character) => { setDetailId(character.id); setDraftConfig(app.configs[character.id] || defaultConfig()); };
  const go = (next: Section) => { setSection(next); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const toast = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(""), 3500); };
  const toggleFavorite = (id: string) => setFavorites((value) => { const next = new Set(value); next.has(id) ? next.delete(id) : next.add(id); return next; });

  function addPair(character: Character, cfg: PairConfig = draftConfig): boolean {
    if (!app.pairs.includes(character.id) && app.pairs.length >= planById[effectivePlan].characterLimit) {
      toast("Лимит пар на вашем тарифе исчерпан"); setDetailId(null); go("plans"); return false;
    }
    setApp((current) => ({ ...current, pairs: current.pairs.includes(character.id) ? current.pairs : [...current.pairs, character.id], configs: { ...current.configs, [character.id]: cfg } }));
    window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
    toast(`${character.name} добавлена в пары`);
    return true;
  }

  async function enterChat(character: Character, cfg?: PairConfig) {
    if (!requireTelegram() || !addPair(character, cfg)) return;
    const picked = cfg ?? draftConfig;
    const story = storyOf(character, picked);
    setDetailId(null); setActiveId(character.id);
    const existing = chats[character.id];
    if (existing?.messages.length && (!picked.storyId || !story || existing.storyId === story.id)) return;
    // Server-side in-character opener for the chosen story; fall back to the bundled text.
    const result = await callApi<{ opener?: string }>("opener", { characterId: character.id, storyId: story?.id });
    const content = result.ok && result.data.opener ? result.data.opener : story?.opener ?? character.opening;
    const opener: Message = { id: uid(), role: "assistant", content, createdAt: Date.now() };
    // A different story on an existing chat continues it: she just writes again.
    setChats((current) => ({ ...current, [character.id]: { characterId: character.id, storyId: story?.id, updatedAt: Date.now(), messages: [...(current[character.id]?.messages || []), opener] } }));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!active || !message.trim() || typing) return;
    if (!requireTelegram()) return;
    if (remaining <= 0) { go("plans"); setActiveId(null); return; }
    const text = message.trim();
    const mine: Message = { id: uid(), role: "user", content: text, createdAt: Date.now() };
    const messages = [...(activeChat?.messages || []), mine];
    setChats((current) => ({ ...current, [active.id]: { characterId: active.id, storyId: current[active.id]?.storyId, messages, updatedAt: Date.now() } }));
    setMessage(""); setTyping(true);
    const wait = new Promise((resolve) => window.setTimeout(resolve, 900 + Math.random() * 900));
    const config = app.configs[active.id] || defaultConfig();
    const result = await callApi<{ reply?: string; usage?: Me["usage"]; message_pack?: number }>("chat", {
      characterId: active.id, modelId: config.model, tone: config.tone, style: config.style,
      storyId: storyOf(active, config)?.id, scenario: active.scenario,
      messages: messages.map(({ role, content }) => ({ role, content })),
    });
    if (result.ok && result.data.reply) {
      await wait;
      const answer: Message = { id: uid(), role: "assistant", content: result.data.reply, createdAt: Date.now() };
      setChats((current) => ({ ...current, [active.id]: { characterId: active.id, storyId: current[active.id]?.storyId, updatedAt: Date.now(), messages: [...(current[active.id]?.messages || messages), answer] } }));
      const usage = result.data.usage;
      if (usage) setApp((current) => ({ ...current, messageLimit: usage.messages_limit, messagePack: result.data.message_pack ?? current.messagePack, usage: { ...current.usage, date: usage.date, messages: usage.messages_used }, messagesTotal: current.messagesTotal + 1 }));
    } else {
      // Nothing was charged: take the message back so the user can retry.
      setChats((current) => ({ ...current, [active.id]: { ...(current[active.id] || { characterId: active.id }), updatedAt: Date.now(), messages: (current[active.id]?.messages || []).filter((item) => item.id !== mine.id) } }));
      setMessage(text);
      const code = result.data.code;
      if (code === "limit") { void refreshMe(); setActiveId(null); go("plans"); toast("Лимит сообщений на сегодня закончился"); }
      else if (code === "adult_required") setAdultOpen(true);
      else if (code === "plan_required") { setActiveId(null); go("plans"); toast(result.data.error || "Нужен другой тариф"); }
      else toast(result.data.error || "Не удалось получить ответ");
    }
    setTyping(false);
  }

  function ageYes() {
    try { localStorage.setItem(AGE_KEY, "1"); } catch { /* storage unavailable */ }
    setAgeState("ok");
    if (window.Telegram?.WebApp?.initData) void callApi("adult/confirm").then(() => refreshMe());
  }
  function ageNo() {
    setAgeState("denied");
    window.setTimeout(() => window.Telegram?.WebApp?.close?.(), 1500);
  }

  async function confirmAdult() {
    if (!requireTelegram()) return;
    const result = await callApi("adult/confirm");
    if (!result.ok) return toast(result.data.error || "Не удалось подтвердить");
    setApp((current) => ({ ...current, adultConfirmed: true }));
    setDraftConfig((current) => ({ ...current, tone: "mature" }));
    setAdultOpen(false);
  }

  async function claimDaily() {
    if (!requireTelegram()) return;
    if (app.server?.daily.claimed_today) return toast("Бонус сегодня уже получен");
    const result = await callApi<{ coins?: number; reward?: number; streak_day?: number }>("daily");
    if (result.ok && typeof result.data.coins === "number") {
      const { coins, reward, streak_day } = result.data;
      setApp((current) => ({
        ...current, coins: coins as number, dailyClaim: today(),
        server: current.server ? { ...current.server, daily: { ...current.server.daily, claimed_today: true, streak_day: streak_day ?? current.server.daily.streak_day } } : current.server,
      }));
      toast(`Получено ${reward} монет`);
    } else {
      if (result.data.code === "already_claimed") void refreshMe();
      toast(result.data.error || "Не удалось получить бонус");
    }
  }

  async function claimTask(id: string, reward: number, ready: boolean) {
    if (!ready || app.claimed.includes(id) || !requireTelegram()) return;
    const progress = id === "favorite" ? favorites.size : id === "pair" ? app.pairs.length : app.messagesTotal;
    const result = await callApi<{ coins?: number; reward?: number; claimed_tasks?: string[] }>("tasks/claim", { taskId: id, progress });
    if (result.ok && typeof result.data.coins === "number") {
      const { coins, claimed_tasks } = result.data;
      setApp((current) => ({
        ...current, coins: coins as number, claimed: claimed_tasks || [...current.claimed, id],
        server: current.server ? { ...current.server, tasks: current.server.tasks.map((task) => (task.id === id ? { ...task, claimed: true } : task)) } : current.server,
      }));
      toast(`Получено ${result.data.reward ?? reward} монет`);
    } else {
      if (result.data.code === "already_claimed") void refreshMe();
      toast(result.data.error || "Не удалось получить награду");
    }
  }

  async function buyShopItem(id: string, price: number, required: PlanId) {
    if (!hasPlan(effectivePlan, required)) { go("plans"); return toast(`Нужен тариф ${planById[required].name}`); }
    if (app.owned.includes(id)) return toast("Уже в коллекции");
    if (app.coins < price) return toast("Не хватает монет — пополни баланс в профиле");
    if (!requireTelegram()) return;
    const result = await callApi<{ coins?: number; owned?: string[] }>("shop/buy", { itemId: id });
    if (result.ok && typeof result.data.coins === "number") {
      const { coins, owned } = result.data;
      setApp((current) => ({ ...current, coins: coins as number, owned: owned || [...current.owned, id] }));
      toast("Добавлено в коллекцию");
    } else {
      if (result.data.code === "owned" || result.data.code === "coins") void refreshMe();
      toast(result.data.error || "Не удалось купить");
    }
  }

  async function pay(productId: InvoiceProduct) {
    if (!requireTelegram()) return;
    setPaying(productId);
    try {
      const result = await callApi<{ url?: string }>("invoice", { product: productId });
      if (!result.ok || !result.data.url) throw new Error(result.data.error || "Счёт недоступен");
      const url = result.data.url;
      const webApp = window.Telegram?.WebApp;
      if (!webApp?.openInvoice) { window.open(url, "_blank", "noopener,noreferrer"); toast("Счёт открыт в Telegram"); setPaying(null); return; }
      webApp.openInvoice(url, (status) => {
        if (status === "paid") {
          toast("Оплата получена — обновляю доступ"); webApp.HapticFeedback?.notificationOccurred?.("success");
          void waitForGrant();
        } else if (status === "failed") toast("Telegram не смог завершить оплату");
        setPaying(null);
      });
    } catch (error) { toast(error instanceof Error ? error.message : "Не удалось создать счёт"); setPaying(null); }
  }

  /** The bot grants the purchase asynchronously after successful_payment: poll /me for ~5 seconds. */
  async function waitForGrant() {
    const before = `${app.plan}|${app.planUntil}|${app.coins}|${app.messagePack}`;
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, attempt === 0 ? 800 : 1100));
      const me = await refreshMe();
      if (me && `${me.plan}|${me.plan_until ? Date.parse(me.plan_until) : 0}|${me.coins}|${me.message_pack}` !== before) { toast("Доступ активирован"); return; }
    }
  }
  const nav: { id: Section; icon: IconId; label: string }[] = [
    { id: "feed", icon: "home", label: "Лента" },
    { id: "pairs", icon: "chats", label: "Пары" },
    { id: "shop", icon: "bag", label: "Магазин" },
    { id: "tasks", icon: "tasks", label: "Задания" },
    { id: "plans", icon: "crown", label: "Тарифы" },
    { id: "profile", icon: "user", label: "Профиль" },
  ];

  return (
    <main className="product-app">
      <header className="topbar">
        <div className="topbrand">
          <img src="/brand-avatar.png" alt="" />
          <span>TvoyaAIbot</span>
          <small>18+</small>
        </div>
        <button className="plan-button" onClick={() => go("plans")}>
          <AppIcon id={plan.icon} size={16} />
          {plan.name}
        </button>
      </header>
      <ResourceDock
        coins={app.coins}
        messages={remaining}
        photos={Math.max(0, plan.photoLimit - app.usage.photos)}
        voices={Math.max(0, plan.voiceLimit - app.usage.voices)}
        videos={Math.max(0, plan.videoLimit - app.usage.videos)}
        onCoins={() => go("profile")}
      />
      {notice && (
        <button className="toast" role="status" onClick={() => setNotice("")}>
          {notice}
          <AppIcon id="close" size={16} />
        </button>
      )}

      {section === "feed" && (
        <FeedScreen
          filtered={filtered}
          category={category}
          sort={sort}
          query={query}
          searchOpen={searchOpen}
          filterCount={selectedTypes.size}
          favorites={favorites}
          setCategory={setCategory}
          setSort={setSort}
          setQuery={setQuery}
          setSearchOpen={setSearchOpen}
          openFilters={() => setFilterOpen(true)}
          openDetail={openDetail}
          toggleFavorite={toggleFavorite}
          goPlans={() => go("plans")}
          guest={guest}
          selectedTypes={selectedTypes}
          onToggleType={(type) => setSelectedTypes((value) => { const next = new Set(value); next.has(type) ? next.delete(type) : next.add(type); return next; })}
          onClearTypes={() => setSelectedTypes(new Set())}
          onReply={(character) => enterChat(character, app.configs[character.id] || defaultConfig())}
          onStory={(character, story) => enterChat(character, { ...(app.configs[character.id] || defaultConfig()), storyId: story.id, scenario: Math.max(0, (stories[character.id] || []).indexOf(story)) })}
        />
      )}
      {section === "pairs" && (
        <PairsScreen pairIds={app.pairs} chats={chatList} configs={app.configs} onOpen={openDetail} onChat={(id) => setActiveId(id)} onCatalog={() => go("feed")} />
      )}
      {section === "shop" && (
        <ShopScreen
          filters={shopFilter}
          owned={app.owned}
          currentPlan={effectivePlan}
          coins={app.coins}
          onFilter={(id) => setShopFilter((value) => { const next = new Set(value); next.has(id) ? next.delete(id) : next.add(id); return next; })}
          onBuy={buyShopItem}
          onCoins={() => go("profile")}
        />
      )}
      {section === "tasks" && <TasksScreen app={app} chatCount={app.messagesTotal} favorites={favorites.size} onDaily={claimDaily} onClaim={claimTask} onNotice={toast} />}
      {section === "plans" && (
        <PlansScreen
          billing={billing}
          currentPlan={effectivePlan}
          paying={paying}
          setBilling={setBilling}
          onBuy={(id) => pay(`plan_${id}${billing === "year" ? "_year" : ""}` as InvoiceProduct)}
        />
      )}
      {section === "profile" && (
        <ProfileScreen
          user={user}
          app={app}
          plan={plan}
          onToggle={(key) => setApp((current) => ({ ...current, settings: { ...current.settings, [key]: !current.settings[key] } }))}
          onCoins={(amount) => pay(amount === 100 ? "coins_100" : amount === 500 ? "coins_500" : "coins_1200")}
          onNotice={toast}
        />
      )}

      <nav className="main-nav" aria-label="Разделы">
        {nav.map((item) => (
          <button key={item.id} className={section === item.id ? "active" : ""} aria-current={section === item.id ? "page" : undefined} onClick={() => go(item.id)}>
            <AppIcon id={item.icon} size={22} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      {detail && (
        <CharacterSheet
          character={detail}
          currentPlan={effectivePlan}
          config={draftConfig}
          paired={app.pairs.includes(detail.id)}
          favorite={favorites.has(detail.id)}
          onConfig={(next) => { if (next.tone === "mature" && !app.adultConfirmed) { if (requireTelegram()) setAdultOpen(true); return; } setDraftConfig(next); }}
          onFavorite={() => toggleFavorite(detail.id)}
          onClose={() => setDetailId(null)}
          onPair={() => addPair(detail)}
          onChat={() => enterChat(detail)}
          onStart={(story) => enterChat(detail, { ...draftConfig, storyId: story.id, scenario: Math.max(0, (stories[detail.id] || []).indexOf(story)) })}
          onPlans={() => { setDetailId(null); go("plans"); }}
        />
      )}
      {active && (
        <ChatView
          character={active}
          story={(stories[active.id] || []).find((item) => item.id === activeChat?.storyId) ?? storyOf(active, app.configs[active.id])}
          chat={activeChat}
          typing={typing}
          message={message}
          remaining={remaining}
          onMessage={setMessage}
          onSubmit={submit}
          onClose={() => setActiveId(null)}
          onProfile={() => openDetail(active)}
          onPlans={() => { setActiveId(null); go("plans"); }}
          listRef={listRef}
        />
      )}
      {adultOpen && (
        <div className="overlay sheet-overlay" role="dialog" aria-modal="true" aria-label="Подтверждение возраста">
          <button className="overlay-dismiss" aria-label="Закрыть" onClick={() => setAdultOpen(false)} />
          <section className="filter-sheet">
            <header>
              <div>
                <h2>Только для взрослых</h2>
                <p>Режим 18+ доступен с 18 лет</p>
              </div>
              <button className="icon-button" aria-label="Закрыть" onClick={() => setAdultOpen(false)}><AppIcon id="close" size={20} /></button>
            </header>
            <div className="filter-body">
              <p className="hint">Подтверждая, вы заявляете, что вам исполнилось 18 лет. Все персонажи — вымышленные совершеннолетние, общение строится на согласии и уважении границ.</p>
            </div>
            <footer>
              <button className="secondary" onClick={() => setAdultOpen(false)}>Отмена</button>
              <button className="primary" onClick={confirmAdult}>Мне исполнилось 18</button>
            </footer>
          </section>
        </div>
      )}
      {filterOpen && (
        <FilterSheet
          types={selectedTypes}
          genders={selectedGenders}
          result={filtered.length}
          onType={(type) => setSelectedTypes((value) => { const next = new Set(value); next.has(type) ? next.delete(type) : next.add(type); return next; })}
          onGender={(gender) => setSelectedGenders((value) => { const next = new Set(value); next.has(gender) ? next.delete(gender) : next.add(gender); return next; })}
          onReset={() => { setSelectedTypes(new Set()); setSelectedGenders(new Set(["female", "male", "other"])); }}
          onClose={() => setFilterOpen(false)}
        />
      )}
      {ageState !== "ok" && <AgeGate state={ageState} onYes={ageYes} onNo={ageNo} onBack={() => setAgeState("ask")} />}
    </main>
  );
}

const stagger = (index: number) => ({ "--i": Math.min(index, 7) }) as React.CSSProperties;

function ResourceDock({ coins, messages, photos, voices, videos, onCoins }: { coins: number; messages: number; photos: number; voices: number; videos: number; onCoins: () => void }) {
  const items: { icon: IconId; value: string | number; label: string }[] = [
    { icon: "message", value: messages === Infinity ? "∞" : messages, label: "Сообщения" },
    { icon: "image", value: photos, label: "Фото" },
    { icon: "mic", value: voices, label: "Голосовые" },
    { icon: "video", value: videos, label: "Видео" },
  ];
  return (
    <div className="resource-dock">
      <button className="dock-coins" onClick={onCoins} aria-label={`Монеты: ${coins}. Пополнить`}>
        <CoinIcon size={16} />
        <b>{coins}</b>
        <AppIcon id="plus" size={14} />
      </button>
      {items.map((item) => (
        <span key={item.icon} title={item.label} aria-label={`${item.label}: ${item.value}`}>
          <AppIcon id={item.icon} size={16} />
          <b>{item.value}</b>
        </span>
      ))}
    </div>
  );
}

function FeedScreen({ filtered, category, sort, query, searchOpen, filterCount, favorites, setCategory, setSort, setQuery, setSearchOpen, openFilters, openDetail, toggleFavorite, goPlans, guest, selectedTypes, onToggleType, onClearTypes, onReply, onStory }: {
  filtered: Character[]; category: CategoryFilter; sort: "popular" | "new"; query: string; searchOpen: boolean; filterCount: number; favorites: Set<string>;
  setCategory: (value: CategoryFilter) => void; setSort: (value: "popular" | "new") => void; setQuery: (value: string) => void; setSearchOpen: (value: boolean) => void;
  openFilters: () => void; openDetail: (value: Character) => void; toggleFavorite: (id: string) => void; goPlans: () => void; guest: boolean;
  selectedTypes: Set<string>; onToggleType: (type: string) => void; onClearTypes: () => void; onReply: (c: Character) => void; onStory: (c: Character, story: Story) => void;
}) {
  const tabs: { id: CategoryFilter; label: string }[] = [
    { id: "all", label: "Все" },
    { id: "anime", label: "Аниме" },
    { id: "realistic", label: "Реалистик" },
    { id: "roleplay", label: "Ролевые" },
  ];
  return (
    <section className="screen feed-screen">
      {guest && <p className="plan-note" role="status">{GUEST_NOTICE}</p>}
      <FeaturedHero onOpen={openDetail} onReply={onReply} />
      <InboxBlock onOpen={onStory} />
      <button className="offer-link" onClick={goPlans}>
        <span>Premium со скидкой — только 24 часа</span>
        <AppIcon id="chevronRight" size={16} />
      </button>
      <section className="online-block" aria-label="Сейчас онлайн">
        <h2 className="row-title">Сейчас онлайн</h2>
        <div className="online-row">
          {onlineList.map((character) => (
            <button key={character.id} className="online-item" onClick={() => openDetail(character)} aria-label={`${character.name}, онлайн. Открыть профиль`}>
              <span className="online-avatar">
                <img src={character.image} alt="" />
                <i className="online-dot" />
              </span>
              <span>{character.name}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="tag-row" role="group" aria-label="Быстрые фильтры по типажу">
        <button className={selectedTypes.size ? "chip" : "chip active"} aria-pressed={!selectedTypes.size} onClick={onClearTypes}>Все</button>
        {orderedTypes.map((type) => (
          <button key={type} className={selectedTypes.has(type) ? "chip active" : "chip"} aria-pressed={selectedTypes.has(type)} onClick={() => onToggleType(type)}>{type}</button>
        ))}
      </div>
      <div className="segmented light" role="tablist">
        {tabs.map((item) => (
          <button key={item.id} role="tab" aria-selected={category === item.id} className={category === item.id ? "active" : ""} onClick={() => setCategory(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <div className="catalog-actions light">
        <div className="segmented compact">
          <button className={sort === "popular" ? "active" : ""} onClick={() => setSort("popular")}>Популярные</button>
          <button className={sort === "new" ? "active" : ""} onClick={() => setSort("new")}>Новые</button>
        </div>
        <button className="tool-button" onClick={openFilters}>
          <AppIcon id="sliders" size={16} />
          Фильтры{filterCount ? ` · ${filterCount}` : ""}
        </button>
        <button className="icon-button" aria-label="Поиск" aria-expanded={searchOpen} onClick={() => setSearchOpen(!searchOpen)}>
          <AppIcon id="search" size={18} />
        </button>
      </div>
      {searchOpen && (
        <div className="search">
          <AppIcon id="search" size={18} />
          <input autoFocus aria-label="Поиск персонажа" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Имя, характер или типаж" />
          <button aria-label="Очистить поиск" onClick={() => { setQuery(""); setSearchOpen(false); }}>
            <AppIcon id="close" size={16} />
          </button>
        </div>
      )}
      <div className="section-head">
        <h2>Все собеседницы</h2>
        <span>{filtered.length}</span>
      </div>
      <div className="character-grid" id="all-characters">
        {filtered.map((character, index) => (
          <CharacterCard key={character.id} index={index} online={onlineIds.has(character.id)} character={character} favorite={favorites.has(character.id)} onFavorite={() => toggleFavorite(character.id)} onOpen={() => openDetail(character)} />
        ))}
      </div>
    </section>
  );
}

function InboxBlock({ onOpen }: { onOpen: (c: Character, story: Story) => void }) {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); }, []); // client only: avoids a server/client clock mismatch on hydration
  const items = useMemo(inboxItems, []);
  if (!items.length) return null;
  return (
    <section className="inbox-block" aria-label="Непрочитанные">
      <div className="inbox-head">
        <h2>{items.length} непрочитанных — и все тебе</h2>
        <button className="link-button" onClick={() => document.getElementById("all-characters")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Показать всех</button>
      </div>
      <ul className="inbox-list">
        {items.map(({ character, story, minutes }, index) => (
          <li key={character.id} style={stagger(index)}>
            <button className="inbox-row" onClick={() => onOpen(character, story)} aria-label={`${character.name}: ${previewLine(story.opener)}. Непрочитанное сообщение`}>
              <img src={character.image} alt="" />
              <span className="inbox-text">
                <b>{character.name}</b>
                <span>{previewLine(story.opener)}</span>
              </span>
              <span className="inbox-meta">
                <time>{now ? clock(new Date(now.getTime() - minutes * 60000)) : "\u00a0"}</time>
                <i className="unread-dot" aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FeaturedHero({ onOpen, onReply }: { onOpen: (c: Character) => void; onReply: (c: Character) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const go = (index: number) => { const el = trackRef.current; if (el) el.scrollTo({ left: index * el.clientWidth, behavior: "smooth" }); };
  return (
    <section className="hero-feed" aria-label="Выбор дня">
      <div className="hero-track" ref={trackRef} onScroll={(event) => { const el = event.currentTarget; setPage(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}>
        {featuredList.map((character, index) => (
          <article className="hero-slide" key={character.id} aria-label={`${character.name}, ${character.age}`}>
            <Image src={character.image} alt="" fill sizes="(max-width: 520px) 100vw, 520px" priority={index === 0} />
            <button className="hero-cover" aria-label={`Открыть профиль: ${character.name}`} onClick={() => onOpen(character)} />
            <div className="photo-shade hero-shade" />
            <span className="hero-label">Выбор дня</span>
            <div className="hero-copy">
              <h2>{character.name}, {character.age}</h2>
              <p>{hooks[character.id]}</p>
              <button className="primary" onClick={() => onReply(character)}>{character.gender === "male" ? "Ответить ему" : "Ответить ей"}</button>
            </div>
          </article>
        ))}
      </div>
      <div className="hero-dots">
        {featuredList.map((character, index) => (
          <button key={character.id} className={index === page ? "active" : ""} aria-label={`Показать: ${character.name}`} aria-current={index === page ? "true" : undefined} onClick={() => go(index)} />
        ))}
      </div>
    </section>
  );
}

function AgeGate({ state, onYes, onNo, onBack }: { state: "pending" | "ask" | "denied" | "ok"; onYes: () => void; onNo: () => void; onBack: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector<HTMLButtonElement>("button")?.focus(); }, [state]);
  const trap = (event: React.KeyboardEvent) => {
    if (event.key !== "Tab") return;
    const buttons = ref.current?.querySelectorAll<HTMLButtonElement>("button");
    if (!buttons?.length) return;
    const first = buttons[0], last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  };
  return (
    <div className="age-gate" role="dialog" aria-modal="true" aria-label="Подтверждение возраста" onKeyDown={trap} ref={ref}>
      <img className="age-bg" src="/bella.png" alt="" />
      <div className="age-dim" />
      {state === "ask" && (
        <section className="age-panel">
          <span className="age-mark">18+</span>
          <h1>Только для взрослых</h1>
          <p>Здесь откровенное общение с AI-персонажами. Все персонажи вымышлены и совершеннолетние. Подтвердите, что вам есть 18 лет.</p>
          <button className="primary" onClick={onYes}>Да, мне есть 18</button>
          <button className="secondary" onClick={onNo}>Нет, мне нет 18</button>
        </section>
      )}
      {state === "denied" && (
        <section className="age-panel">
          <span className="age-mark">18+</span>
          <h1>Доступ только для совершеннолетних</h1>
          <button className="secondary" onClick={onBack}>Я ошибся с ответом</button>
        </section>
      )}
    </div>
  );
}

function CharacterCard({ character, index, online, favorite, onFavorite, onOpen }: { character: Character; index: number; online: boolean; favorite: boolean; onFavorite: () => void; onOpen: () => void }) {
  return (
    <article className="character-card" style={stagger(index)}>
      <button className="card-open" onClick={onOpen}>
        <Image src={character.image} alt={`${character.name}, ${character.age}`} fill sizes="250px" />
        <div className="photo-shade" />
        <div className="card-copy">
          <h2>{character.name}, {character.age}{online && <i className="online-dot" role="img" aria-label="онлайн" />}</h2>
          <p>{hooks[character.id]}</p>
          <small>
            <AppIcon id="heart" size={12} /> {fmt(character.likes)}
            <AppIcon id="message" size={12} /> {fmt(character.chats)}
          </small>
        </div>
      </button>
      <button className={favorite ? "heart active" : "heart"} aria-label={favorite ? "Убрать из избранного" : "В избранное"} aria-pressed={favorite} onClick={onFavorite}>
        <AppIcon id={favorite ? "heartFill" : "heart"} size={18} />
      </button>
    </article>
  );
}

function PairsScreen({ pairIds, chats, configs, onOpen, onChat, onCatalog }: { pairIds: string[]; chats: ChatRecord[]; configs: PairMap; onOpen: (c: Character) => void; onChat: (id: string) => void; onCatalog: () => void }) {
  return (
    <section className="screen">
      <div className="title-row">
        <h1>Мои пары</h1>
        <button className="tool-button" onClick={onCatalog}>
          <AppIcon id="plus" size={16} />
          Каталог
        </button>
      </div>
      {pairIds.length ? (
        <div className="pair-list">
          {pairIds.map((id, index) => {
            const c = characterById[id];
            const chat = chats.find((item) => item.characterId === id);
            if (!c) return null;
            return (
              <article key={id} style={stagger(index)}>
                <button className="pair-main" onClick={() => onChat(id)}>
                  <img src={c.image} alt="" />
                  <span>
                    <b>{c.name}, {c.age}</b>
                    <small>{chat?.messages.at(-1)?.content || c.opening}</small>
                    <em>{models.find((model) => model.id === (configs[id]?.model || "qwen"))?.name}</em>
                  </span>
                  <AppIcon id="chevronRight" size={18} />
                </button>
                <button className="pair-settings" onClick={() => onOpen(c)}>
                  <AppIcon id="settings" size={16} />
                  Настроить
                </button>
              </article>
            );
          })}
        </div>
      ) : (
        <Empty icon="heart" title="Пока нет пар" text="Выбери персонажа, сценарий и стиль общения" action={onCatalog} button="Найти компаньона" />
      )}
    </section>
  );
}

function ShopScreen({ filters, owned, currentPlan, coins, onFilter, onBuy, onCoins }: { filters: Set<ShopCategory>; owned: string[]; currentPlan: PlanId; coins: number; onFilter: (id: ShopCategory) => void; onBuy: (id: string, price: number, required: PlanId) => void; onCoins: () => void }) {
  return (
    <section className="screen">
      <div className="title-row">
        <h1>Магазин</h1>
        <button className="tool-button" onClick={onCoins}>
          <CoinIcon size={16} />
          {coins}
          <AppIcon id="plus" size={14} />
        </button>
      </div>
      <div className="shop-filters">
        <h2>Категории</h2>
        <div className="chip-row">
          {shopCategories.map((cat) => (
            <button key={cat.id} className={filters.has(cat.id) ? "chip active" : "chip"} aria-pressed={filters.has(cat.id)} onClick={() => onFilter(cat.id)}>
              {filters.has(cat.id) ? <AppIcon id="check" size={14} /> : <AppIcon id={cat.icon} size={14} />}
              {cat.label}
            </button>
          ))}
        </div>
      </div>
      <div className="shop-grid">
        {shopItems.filter((item) => filters.has(item.category)).map((item, index) => {
          const locked = !hasPlan(currentPlan, item.required);
          const isOwned = owned.includes(item.id);
          return (
            <article key={item.id} style={stagger(index)}>
              <div className="shop-art"><AppIcon id={item.art} size={36} /></div>
              <h2>{item.title}</h2>
              <p>{item.description}</p>
              {item.required !== "free" && <small className="shop-plan">Тариф {planById[item.required].name}</small>}
              {item.preview && (
                <small className="shop-preview">
                  <AppIcon id="eye" size={12} /> Примерка доступна
                </small>
              )}
              <button className={locked ? "locked" : ""} onClick={() => onBuy(item.id, item.price, item.required)}>
                {isOwned ? (
                  <><AppIcon id="check" size={16} /> В коллекции</>
                ) : locked ? (
                  <><AppIcon id="lock" size={16} /> От {planById[item.required].name}</>
                ) : (
                  <>{item.price} <CoinIcon size={16} /></>
                )}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

const TASK_ICONS: Record<string, IconId> = { first_message: "message", messages: "message", favorite: "heart", pair: "sparkle", invite: "users" };

function copyReferral(link: string, onNotice: (text: string) => void) {
  if (!link) return onNotice("Ссылка пока недоступна");
  void Promise.resolve(navigator.clipboard?.writeText(link)).then(() => onNotice("Ссылка скопирована"), () => onNotice("Не удалось скопировать"));
}

function shareReferral(link: string, onNotice: (text: string) => void) {
  if (!link) return onNotice("Ссылка пока недоступна");
  const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Познакомься с ней в Твоей — AI-собеседницы 18+")}`;
  const webApp = window.Telegram?.WebApp;
  if (webApp?.openTelegramLink) webApp.openTelegramLink(url);
  else window.open(url, "_blank", "noopener");
}

function TasksScreen({ app, chatCount, favorites, onDaily, onClaim, onNotice }: { app: AppState; chatCount: number; favorites: number; onDaily: () => void; onClaim: (id: string, reward: number, ready: boolean) => void; onNotice: (text: string) => void }) {
  const server = app.server;
  const daily = server?.daily;
  const rewards = daily?.rewards ?? [10, 10, 10, 10, 10, 10, 30];
  const streakDay = daily?.streak_day ?? 1;
  const claimedToday = Boolean(daily?.claimed_today);
  const tasks = (server?.tasks ?? []).map((task) => {
    const local = task.id === "favorite" ? favorites : task.id === "pair" ? app.pairs.length : task.id === "messages" || task.id === "first_message" ? chatCount : task.progress;
    return { ...task, progress: task.claimed ? task.goal : task.id === "invite" ? task.progress : Math.min(local, task.goal) };
  });
  const available = tasks.filter((task) => !task.repeatable && !task.claimed).reduce((sum, task) => sum + task.reward, 0) + (daily && !claimedToday ? rewards[streakDay - 1] ?? 0 : 0);
  const referral = server?.referral;
  return (
    <section className="screen">
      <div className="title-row"><h1>Задания</h1></div>
      <div className="reward-summary">
        <span>Заработано в заданиях<b><CoinIcon size={16} /> {app.coins}</b></span>
        <span>Ещё доступно<b><AppIcon id="plus" size={14} />{available}</b></span>
      </div>
      <article className="daily">
        <h2><AppIcon id="gift" size={18} /> Ежедневный бонус</h2>
        <div className="daily-days">
          {rewards.map((value, index) => {
            const day = index + 1;
            const done = day < streakDay || (day === streakDay && claimedToday);
            return (
              <span className={day === streakDay ? "active" : done ? "done" : ""} key={day}>
                <b>{value}</b>
                {done ? <AppIcon id="check" size={12} /> : <small>День {day}</small>}
              </span>
            );
          })}
        </div>
        <button onClick={onDaily} disabled={claimedToday || !daily}>
          {claimedToday ? <><AppIcon id="check" size={16} /> Получено сегодня</> : `Получить +${rewards[streakDay - 1] ?? 10}`}
        </button>
        <p className="daily-note">Заходи каждый день: на 7-й день 30 монет. Пропуск дня обнуляет серию.</p>
      </article>
      <div className="task-cards">
        {tasks.map((task, index) => {
          if (task.id === "invite") {
            return (
              <article className="invite-task" key={task.id} style={stagger(index)}>
                <AppIcon id="users" size={20} className="task-icon" />
                <div>
                  <h2>{task.title}</h2>
                  <p>{task.text}</p>
                  <b className="reward"><CoinIcon size={14} /> +{task.reward}</b>
                  <button className="link-chip" onClick={() => copyReferral(referral?.link ?? "", onNotice)} aria-label="Копировать ссылку">
                    <AppIcon id="link" size={14} /> <span>{referral?.link ?? "Ссылка загружается"}</span>
                  </button>
                  <small>Приглашено: {referral?.invited ?? 0} · Активировали: {referral?.activated ?? 0} · Заработано: {referral?.earned ?? 0}</small>
                </div>
                <button onClick={() => shareReferral(referral?.link ?? "", onNotice)}>Поделиться</button>
              </article>
            );
          }
          const done = task.progress >= task.goal;
          return (
            <article key={task.id} style={stagger(index)}>
              <AppIcon id={TASK_ICONS[task.id] ?? "sparkle"} size={20} className="task-icon" />
              <div>
                <h2>{task.title}</h2>
                <p>{task.text}</p>
                <b className="reward"><CoinIcon size={14} /> +{task.reward}</b>
                <small>Прогресс: {task.progress}/{task.goal}</small>
                <progress value={task.progress} max={task.goal} />
              </div>
              <button disabled={!done || task.claimed} aria-label={task.claimed ? "Получено" : done ? "Забрать награду" : "Не выполнено"} onClick={() => onClaim(task.id, task.reward, done)}>
                {task.claimed ? <AppIcon id="check" size={16} /> : done ? "Забрать" : "В процессе"}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function PlansScreen({ billing, currentPlan, paying, setBilling, onBuy }: { billing: BillingPeriod; currentPlan: PlanId; paying: InvoiceProduct | null; setBilling: (value: BillingPeriod) => void; onBuy: (id: PlanId) => void }) {
  return (
    <section className="screen">
      <div className="title-row"><h1>Тарифы</h1></div>
      <div className="segmented billing">
        <button className={billing === "month" ? "active" : ""} onClick={() => setBilling("month")}>Месяц</button>
        <button className={billing === "year" ? "active" : ""} onClick={() => setBilling("year")}>Год <b>−16%</b></button>
      </div>
      <p className="plan-note">Free: 15 сообщений в сутки · базовая модель · 2 пары</p>
      <div className="plan-list">
        {plans.filter((item) => item.id !== "free").map((item, index) => (
          <article key={item.id} style={stagger(index)}>
            <header>
              <AppIcon id={item.icon} size={20} />
              <span>
                <h2>{item.name}</h2>
                <small>Доступ на {billing === "month" ? "30 дней" : "365 дней"}</small>
              </span>
              {item.badge && <em>{item.badge}</em>}
            </header>
            <strong>
              {billing === "month" ? item.monthlyStars : item.yearlyStars} <StarIcon size={16} />
              <small>/ {billing === "month" ? "мес" : "год"}</small>
            </strong>
            <ul>
              {item.features.map((feature) => (
                <li key={feature}>
                  <AppIcon id="check" size={16} />
                  {feature}
                </li>
              ))}
            </ul>
            <button disabled={currentPlan === item.id || Boolean(paying)} onClick={() => onBuy(item.id)}>
              {currentPlan === item.id ? "Текущий тариф" : paying === `plan_${item.id}` ? "Открываю счёт…" : `Получить ${item.name}`}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}

function ProfileScreen({ user, app, plan, onToggle, onCoins, onNotice }: { user: TelegramUser; app: AppState; plan: (typeof planById)[PlanId]; onToggle: (key: keyof AppState["settings"]) => void; onCoins: (amount: number) => void; onNotice: (text: string) => void }) {
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Гость";
  const toggles: { key: keyof AppState["settings"]; title: string; text: string }[] = [
    { key: "initiative", title: "Инициатива персонажа", text: "Персонаж сможет начать следующий разговор" },
    { key: "photos", title: "Фото персонажа", text: "Иногда присылает подходящие фото в чат" },
    { key: "rpg", title: "Варианты хода в RPG", text: "2–4 кнопки с вариантами продолжения" },
    { key: "noHints", title: "Без подсказок в конце", text: "Не завершает ответ списком вариантов" },
  ];
  const usage: { icon: IconId; label: string; value: string }[] = [
    { icon: "message", label: "сообщения", value: `${app.usage.messages}/${app.messageLimit ?? "∞"}` },
    { icon: "image", label: "фото", value: `${app.usage.photos}/${plan.photoLimit}` },
    { icon: "mic", label: "голос", value: `${app.usage.voices}/${plan.voiceLimit}` },
    { icon: "video", label: "видео", value: `${app.usage.videos}/${plan.videoLimit}` },
  ];
  return (
    <section className="screen">
      <div className="title-row"><h1>Профиль</h1></div>
      <article className="profile-card">
        <div className="user-line">
          {user.photo_url ? <img src={user.photo_url} alt="" /> : <span>{name.slice(0, 1)}</span>}
          <div>
            <h2>{name}</h2>
            <p>@{user.username || "telegram_user"}</p>
          </div>
          <b>{plan.name}</b>
        </div>
        <div className="balance">
          <span><CoinIcon size={18} /> <b>{app.coins}</b> монет</span>
          <button onClick={() => onCoins(100)}>
            <AppIcon id="plus" size={16} />
            Пополнить
          </button>
        </div>
      </article>
      <div className="setting-list">
        {toggles.map((item) => (
          <article key={item.key}>
            <div>
              <h2>{item.title}</h2>
              <p>{item.text}</p>
            </div>
            <button className={app.settings[item.key] ? "toggle active" : "toggle"} role="switch" aria-checked={app.settings[item.key]} aria-label={item.title} onClick={() => onToggle(item.key)}>
              <span />
            </button>
          </article>
        ))}
      </div>
      <article className="referral">
        <h2><AppIcon id="users" size={18} /> Пригласи друга</h2>
        <p>50 монет после первых 10 сообщений друга</p>
        <button onClick={() => copyReferral(app.server?.referral.link ?? "", onNotice)}>
          <AppIcon id="link" size={16} />
          Копировать ссылку
        </button>
      </article>
      <button className="wide-link" onClick={() => onNotice("Напиши администратору бота в Telegram")}>
        <AppIcon id="lifebuoy" size={18} />
        <span>Связаться с поддержкой</span>
        <AppIcon id="chevronRight" size={16} />
      </button>
      <button className="wide-link" onClick={() => onNotice("Поле промокода появится после подключения БД")}>
        <AppIcon id="gift" size={18} />
        <span>Промокоды</span>
        <AppIcon id="chevronRight" size={16} />
      </button>
      <article className="usage">
        <h2>Сегодня</h2>
        <div>
          {usage.map((item) => (
            <span key={item.icon}>
              <AppIcon id={item.icon} size={16} />
              {item.label}
              <b>{item.value}</b>
            </span>
          ))}
        </div>
      </article>
      <div className="coin-packs">
        <h2>Пополнить монеты</h2>
        {[{ amount: 100, stars: 49 }, { amount: 500, stars: 199 }, { amount: 1200, stars: 399 }].map((pack) => (
          <button key={pack.amount} onClick={() => onCoins(pack.amount)}>
            <span>{pack.amount} <CoinIcon size={16} /></span>
            <span>{pack.stars} <StarIcon size={16} /></span>
          </button>
        ))}
      </div>
    </section>
  );
}

function CharacterSheet({ character, currentPlan, config, paired, favorite, onConfig, onFavorite, onClose, onPair, onChat, onStart, onPlans }: { character: Character; currentPlan: PlanId; config: PairConfig; paired: boolean; favorite: boolean; onConfig: (value: PairConfig) => void; onFavorite: () => void; onClose: () => void; onPair: () => void; onChat: () => void; onStart: (story: Story) => void; onPlans: () => void }) {
  const storyList = stories[character.id] || [];
  const [peekId, setPeekId] = useState<string | null>(null);
  const photosOpen = hasPlan(currentPlan, "premium");
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={character.name}>
      <button className="overlay-dismiss" aria-label="Закрыть" onClick={onClose} />
      <section className="character-sheet">
        <div className="sheet-hero">
          <img src={character.image} alt="" />
          <div className="photo-shade" />
          <button className="hero-close" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
          <button className={favorite ? "hero-fav favorite" : "hero-fav"} aria-label={favorite ? "Убрать из избранного" : "В избранное"} aria-pressed={favorite} onClick={onFavorite}>
            <AppIcon id={favorite ? "heartFill" : "heart"} size={20} />
          </button>
          <span>
            <h1>{character.name}, {character.age}</h1>
            <p>{character.subtitle} · {fmt(character.chats)} чатов</p>
          </span>
        </div>
        <div className="sheet-body">
          <h3>Фото</h3>
          <div className="photo-tiles">
            {(["top", "center", "bottom"] as const).map((pos) => photosOpen ? (
              <div key={pos} className="photo-tile open"><img src={character.image} alt={`${character.name}, фото`} style={{ objectPosition: pos }} /></div>
            ) : (
              <button key={pos} className="photo-tile" aria-label="Фото откроется на Premium. Перейти к тарифам" onClick={onPlans}>
                <img src={character.image} alt="" style={{ objectPosition: pos }} />
                <span><AppIcon id="lock" size={18} /><small>Откроется на Premium</small></span>
              </button>
            ))}
          </div>
          <h3>История</h3>
          <p className="story">{character.description} {character.scenario}</p>
          <h3>Черты характера</h3>
          <div className="chip-row">{character.types.map((type) => <span className="chip static" key={type}>{type}</span>)}</div>
          <h3>Истории</h3>
          <p className="hint">Выбери, с чего начнётся ваш разговор</p>
          <div className="story-list">
            {storyList.map((item) => {
              const peek = peekId === item.id;
              return (
                <article key={item.id} className="story-card">
                  <span className={`mode-chip ${item.mode}`}>{MODE_LABEL[item.mode]}</span>
                  <h4>{item.title}</h4>
                  <p className="story-role">{item.role}</p>
                  <p className="story-place">Место: {item.place}</p>
                  <p className="story-setup">{item.setup}</p>
                  <button className="peek-toggle" aria-expanded={peek} onClick={() => setPeekId(peek ? null : item.id)}>
                    Читать завязку
                    <AppIcon id="chevronRight" size={14} />
                  </button>
                  {peek && (
                    <div className="story-opener" role="note">
                      {item.mode === "chat" ? item.opener.split("\n").filter((line) => line.trim()).map((line, index) => <p key={index} className="message theirs">{line}</p>) : <p className="message theirs">{renderMessage(item.opener)}</p>}
                    </div>
                  )}
                  <button className="primary" onClick={() => onStart(item)}>Начать эту историю</button>
                </article>
              );
            })}
          </div>
          <h3>Темп отношений</h3>
          <div className="tone-grid">
            <button className={config.tone === "romance" ? "active" : ""} aria-pressed={config.tone === "romance"} onClick={() => onConfig({ ...config, tone: "romance" })}>
              <AppIcon id="leaf" size={20} />
              <b>Романтика</b>
              <span>Уверенное развитие без спешки</span>
            </button>
            <button className={config.tone === "mature" ? "active" : ""} aria-pressed={config.tone === "mature"} onClick={() => onConfig({ ...config, tone: "mature" })}>
              <AppIcon id="flame" size={20} />
              <b>Откровенный 18+</b>
              <span>
                Без ограничений по тарифу
              </span>
            </button>
          </div>
          <h3>Стиль ответа</h3>
          <div className="style-grid">
            {responseStyles.map((style) => {
              const locked = !hasPlan(currentPlan, style.required);
              const selected = config.style === style.id;
              return (
                <button key={style.id} className={selected ? "active" : ""} aria-pressed={selected} onClick={() => locked ? onPlans() : onConfig({ ...config, style: style.id })}>
                  <AppIcon id={style.icon} size={18} />
                  <span>{style.name}</span>
                  {locked && <AppIcon id="lock" size={12} />}
                </button>
              );
            })}
          </div>
          <div className="sheet-actions">
            <button className="secondary" onClick={onPair}>
              <AppIcon id={paired ? "check" : "heart"} size={18} />
              {paired ? "Сохранить настройки" : "Добавить в пары"}
            </button>
            <button className="primary" onClick={onChat}>
              <AppIcon id="message" size={18} />
              Начать диалог
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function ChatView({ character, story, chat, typing, message, remaining, onMessage, onSubmit, onClose, onProfile, onPlans, listRef }: { character: Character; story?: Story; chat?: ChatRecord; typing: boolean; message: string; remaining: number; onMessage: (value: string) => void; onSubmit: (event: FormEvent) => void; onClose: () => void; onProfile: () => void; onPlans: () => void; listRef: React.RefObject<HTMLDivElement | null> }) {
  return (
    <section className="chat-view">
      <header>
        <button className="icon-button" aria-label="Назад" onClick={onClose}><AppIcon id="back" size={22} /></button>
        <button className="chat-person" onClick={onProfile}>
          <img src={character.image} alt="" />
          <span>
            <b>{character.name}, {character.age}</b>
            <small>{typing ? "печатает…" : "в сети"}</small>
            {story && <small className="chat-mode">{story.mode === "chat" ? "переписка" : "ролевая история"}</small>}
          </span>
        </button>
        <button className="chat-limit" aria-label="Лимит сообщений" onClick={onPlans}>
          <AppIcon id="message" size={16} />
          {remaining === Infinity ? "∞" : remaining}
        </button>
      </header>
      <div className="message-list" ref={listRef}>
        {chat?.messages.flatMap((item) => {
          const mine = item.role === "user";
          // Chat mode: every line of her reply is its own bubble, like several texts in a row.
          const parts = !mine && story?.mode === "chat" ? item.content.split("\n").filter((line) => line.trim()) : [item.content];
          return (parts.length ? parts : [item.content]).map((part, index) => (
            <div key={`${item.id}-${index}`} className={`message ${mine ? "mine" : "theirs"}`}>{renderMessage(part)}</div>
          ));
        })}
        {typing && <div className="message theirs typing" aria-label="печатает"><i /><i /><i /></div>}
        {remaining !== Infinity && remaining <= 5 && remaining > 0 && <p className="limit-note">Осталось {remaining} сообщений</p>}
        {remaining === 0 && (
          <button className="limit-card" onClick={onPlans}>
            Лимит на сегодня закончился
            <small>Открыть тарифы</small>
          </button>
        )}
      </div>
      <form onSubmit={onSubmit}>
        <button type="button" className="icon-button" aria-label="Вложение"><AppIcon id="plus" size={20} /></button>
        <input aria-label="Сообщение" value={message} disabled={typing} onChange={(event) => onMessage(event.target.value)} placeholder={typing ? `${character.name} печатает…` : "Сообщение"} />
        <button type="submit" className="send" aria-label="Отправить" disabled={!message.trim() || typing}><AppIcon id="send" size={20} /></button>
      </form>
    </section>
  );
}

function FilterSheet({ types, genders, result, onType, onGender, onReset, onClose }: { types: Set<string>; genders: Set<Gender>; result: number; onType: (type: string) => void; onGender: (gender: Gender) => void; onReset: () => void; onClose: () => void }) {
  const genderData: { id: Gender; label: string }[] = [{ id: "female", label: "Женский" }, { id: "male", label: "Мужской" }, { id: "other", label: "Другое" }];
  return (
    <div className="overlay sheet-overlay" role="dialog" aria-modal="true" aria-label="Фильтры">
      <button className="overlay-dismiss" aria-label="Закрыть" onClick={onClose} />
      <section className="filter-sheet">
        <header>
          <div>
            <h2>Фильтры</h2>
            <p>Подберите персонажа под свой вкус</p>
          </div>
          <button className="icon-button" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
        </header>
        <div className="filter-body">
          <h3>Пол</h3>
          <div className="chip-row">
            {genderData.map((item) => (
              <button className={genders.has(item.id) ? "chip active" : "chip"} aria-pressed={genders.has(item.id)} key={item.id} onClick={() => onGender(item.id)}>
                {genders.has(item.id) && <AppIcon id="check" size={14} />}
                {item.label}
              </button>
            ))}
          </div>
          <h3>Типаж</h3>
          <div className="chip-row">
            {TYPE_OPTIONS.map((type) => (
              <button className={types.has(type) ? "chip active" : "chip"} aria-pressed={types.has(type)} key={type} onClick={() => onType(type)}>
                {types.has(type) && <AppIcon id="check" size={14} />}
                {type}
              </button>
            ))}
          </div>
        </div>
        <footer>
          <button className="secondary" onClick={onReset}>Сбросить</button>
          <button className="primary" onClick={onClose}>Показать · {result}</button>
        </footer>
      </section>
    </div>
  );
}

function Empty({ icon, title, text, action, button }: { icon: IconId; title: string; text: string; action: () => void; button: string }) {
  return (
    <div className="empty">
      <AppIcon id={icon} size={28} />
      <h2>{title}</h2>
      <p>{text}</p>
      <button className="primary" onClick={action}>{button}</button>
    </div>
  );
}
