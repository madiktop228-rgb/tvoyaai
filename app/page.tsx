"use client";

import Image from "next/image";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AppIcon, BoltIcon, CoinIcon, StarIcon, type IconId } from "./icons";
import { hooks, stories, type Story } from "./stories";
import { Character, CharacterCategory, Gender, TYPE_OPTIONS, characterById, characters } from "./characters";
import {
  COINS_TO_ENERGY, Currency, ENERGY_PER_MESSAGE, ModelId, PHOTO_UNLOCK_COST, Pack, RelationshipTone, ResponseStyleId, ShopCategory,
  packs, responseStyles, shopCategories, shopItems,
} from "./product-data";

type Section = "feed" | "pairs" | "shop" | "tasks" | "profile";
type ShopTab = "packs" | "exchange";
type CategoryFilter = "all" | CharacterCategory;
type Message = { id: string; role: "user" | "assistant"; content: string; createdAt: number };
type ChatRecord = { characterId: string; messages: Message[]; updatedAt: number; storyId?: string };
type ChatMap = Record<string, ChatRecord>;
type PairConfig = { scenario: number; storyId?: string; tone: RelationshipTone; model: ModelId; style: ResponseStyleId };
type PairMap = Record<string, PairConfig>;
type AppState = {
  pairs: string[]; configs: PairMap; settings: { initiative: boolean; photos: boolean; rpg: boolean; noHints: boolean };
  /** Server-owned balances (never persisted locally). regenAt = epoch ms of the next free +1 energy, 0 when not regenerating. */
  energy: number; coins: number; regenAt: number; regenCap: number; regenInterval: number;
  owned: string[]; claimed: string[]; adultConfirmed: boolean; messagesTotal: number; photoUnlocks: Record<string, number[]>;
  /** Daily streak, task list and referral data, all rendered from the server. */
  server: ServerRewards | null;
};
type Reward = { amount: number; currency: Currency };
type ServerTask = { id: string; title: string; text: string; reward: number; currency: Currency; rewards: Reward[]; progress: number; goal: number; claimed: boolean; verified: boolean; repeatable?: boolean; link?: string };

/** Preview data so guests (outside Telegram) still see the gift and tasks; server data replaces it. */
const PREVIEW_REWARDS: Reward[] = [
  { amount: 5, currency: "energy" }, { amount: 3, currency: "coins" }, { amount: 10, currency: "energy" },
  { amount: 5, currency: "coins" }, { amount: 15, currency: "energy" }, { amount: 8, currency: "coins" }, { amount: 25, currency: "coins" },
];
const previewTask = (id: string, title: string, text: string, amount: number, currency: Currency, goal: number): ServerTask =>
  ({ id, title, text, reward: amount, currency, rewards: [{ amount, currency }], progress: 0, goal, claimed: false, verified: true });
const PREVIEW_TASKS: ServerTask[] = [
  previewTask("first_message", "Начни первый диалог", "Напиши любой героине", 5, "energy", 1),
  previewTask("messages", "Дойди до 10 сообщений", "Общайся и получи бонус", 10, "energy", 10),
  previewTask("favorite", "Добавь 3 избранных", "Собери свою подборку", 5, "coins", 3),
  previewTask("pair", "Начни первую историю", "Выбери героиню и историю", 5, "energy", 1),
  previewTask("invite", "Пригласи друга", "30 энергии и 10 монет за друга", 30, "energy", 1),
];type ServerRewards = {
  daily: { claimed_today: boolean; streak_day: number; rewards: Reward[]; next_claim_at: string };
  tasks: ServerTask[];
  referral: { link: string; invited: number; activated: number; earned: number; earned_energy: number };
};
type Economy = { energy: number; coins: number; regen: { cap: number; interval_seconds: number; next_in_seconds: number } };
type Me = ServerRewards & Economy & {
  adult_confirmed: boolean; bot_username?: string; settings?: { initiative: boolean }; owned: string[]; claimed_tasks: string[]; messages_total: number; photo_unlocks: Record<string, number[]>;
};
type ApiResult<T> = { ok: boolean; status: number; data: T & { code?: string; error?: string } };
type TelegramUser = { id?: number; first_name?: string; last_name?: string; username?: string; photo_url?: string };
type TelegramWebApp = {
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

const STORE_KEY = "tvoyaaibot:product:v6";
const GUEST_NOTICE = "Откройте приложение в Telegram, чтобы начать общение";
const AGE_KEY = "tvoya:age_ok";
const CHAT_KEY = "tvoyaaibot:chats:v3";
const FAVORITE_KEY = "tvoyaaibot:favorites:v2";
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const defaultConfig = (): PairConfig => ({ scenario: 0, tone: "mature", model: "qwen", style: "standard" });
const initialState = (): AppState => ({
  pairs: [], configs: {}, settings: { initiative: true, photos: true, rpg: false, noHints: false },
  energy: 0, coins: 0, regenAt: 0, regenCap: 20, regenInterval: 1800, owned: [], claimed: [], adultConfirmed: false, messagesTotal: 0, photoUnlocks: {}, server: null,
});
const regenAtOf = (regen: Economy["regen"]) => (regen.next_in_seconds > 0 ? Date.now() + regen.next_in_seconds * 1000 : 0);
const currencyLabel = (currency: Currency) => (currency === "energy" ? "энергии" : "монет");
const rewardText = (reward: Reward) => `${reward.amount} ${currencyLabel(reward.currency)}`;
/** Whole minutes (at least 1) until a timestamp. */
const minutesUntil = (at: number, now: number) => Math.max(1, Math.ceil((at - now) / 60000));
/** «5ч 20м» / «20м». */
const hoursMinutes = (ms: number) => { const total = Math.max(1, Math.ceil(ms / 60000)); const h = Math.floor(total / 60); const m = total % 60; return h ? `${h}ч ${m}м` : `${m}м`; };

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
  const [shopTab, setShopTab] = useState<ShopTab>("packs");
  const botUsername = useRef("TvoyaAIbot");
  const [selectedPack, setSelectedPack] = useState("pack_romance");
  const [paying, setPaying] = useState(false);
  const [energyOut, setEnergyOut] = useState(false);
  const [homeStatus, setHomeStatus] = useState<"hidden" | "idle" | "added">("hidden");
  const [localDone, setLocalDone] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(0);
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
  const lowEnergy = app.energy < ENERGY_PER_MESSAGE;

  const applyEconomy = useCallback((economy: Partial<Economy>) => {
    if (typeof economy.energy !== "number" || typeof economy.coins !== "number" || !economy.regen) return;
    const { energy, coins, regen } = economy as Economy;
    setApp((current) => ({ ...current, energy, coins, regenAt: regenAtOf(regen), regenCap: regen.cap, regenInterval: regen.interval_seconds }));
  }, []);
  const applyMe = useCallback((me: Me) => {
    applyEconomy(me);
    setApp((current) => ({
      ...current, settings: me.settings ? { ...current.settings, initiative: me.settings.initiative } : current.settings,
      owned: me.owned, adultConfirmed: me.adult_confirmed, claimed: me.claimed_tasks, messagesTotal: me.messages_total,
      photoUnlocks: me.photo_unlocks, server: { daily: me.daily, tasks: me.tasks, referral: me.referral },
    }));
  }, [applyEconomy]);
  const refreshMe = useCallback(async () => {
    const result = await callApi<Me>("me");
    if (result.ok) { applyMe(result.data); if (result.data.bot_username) botUsername.current = result.data.bot_username; }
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
    const onHomeAdded = () => setHomeStatus("added");
    // telegram-web-app.js may finish loading after hydration: wait for it before deciding "guest".
    const connectTelegram = (attempt = 0) => {
      if (cancelled) return;
      const candidate = window.Telegram?.WebApp;
      if (!candidate?.initData && attempt < 60) { window.setTimeout(() => connectTelegram(attempt + 1), 50); return; }
      webApp = candidate;
      webApp?.ready?.(); webApp?.expand?.(); applySafeArea();
      // Bot buttons open «?tab=shop» / «?tab=exchange» (or startapp=shop) straight on the shop.
      try {
        const wanted = new URLSearchParams(window.location.search).get("tab") || webApp?.initDataUnsafe?.start_param;
        if (wanted === "shop" || wanted === "exchange") { setShopTab(wanted === "exchange" ? "exchange" : "packs"); setSection("shop"); }
      } catch { /* malformed URL */ }
      if (webApp?.initDataUnsafe?.user) setUser(webApp.initDataUnsafe.user);
      webApp?.onEvent?.("safeAreaChanged", applySafeArea); webApp?.onEvent?.("contentSafeAreaChanged", applySafeArea);
      if (webApp?.initData) {
        setGuest(false);
        if (typeof webApp.addToHomeScreen === "function") {
          if (typeof webApp.checkHomeScreenStatus === "function") webApp.checkHomeScreenStatus((status) => setHomeStatus(status === "unsupported" ? "hidden" : status === "added" ? "added" : "idle"));
          else setHomeStatus("idle");
          webApp.onEvent?.("homeScreenAdded", onHomeAdded);
        }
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
      // Characters can be removed from the roster: drop stale ids so old pairs/chats/favorites never crash the UI.
      const known = (id: unknown): id is string => typeof id === "string" && id in characterById;
      const configs = Object.fromEntries(Object.entries(stored?.configs || {}).filter(([id]) => known(id))) as PairMap;
      const chatsKnown = Object.fromEntries(Object.entries(storedChats || {}).filter(([id, chat]) => known(id) && chat && known(chat.characterId) && Array.isArray(chat.messages)).map(([id, chat]) => [id, chat.storyId && !(stories[id] || []).some((s) => s.id === chat.storyId) ? { ...chat, storyId: undefined } : chat])) as ChatMap;
      if (stored) setApp((current) => ({ ...current, pairs: (stored.pairs || []).filter(known), configs, settings: { ...current.settings, ...stored.settings } }));
      setChats(chatsKnown); setFavorites(new Set((Array.isArray(storedFavorites) ? storedFavorites : []).filter(known)));
    } catch { /* Device-local data can safely reset. */ }
    try { setAgeState(localStorage.getItem(AGE_KEY) === "1" ? "ok" : "ask"); } catch { setAgeState("ask"); }
    setHydrated(true);
    return () => { cancelled = true; webApp?.offEvent?.("safeAreaChanged", applySafeArea); webApp?.offEvent?.("contentSafeAreaChanged", applySafeArea); webApp?.offEvent?.("homeScreenAdded", onHomeAdded); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (hydrated) localStorage.setItem(STORE_KEY, JSON.stringify({ pairs: app.pairs, configs: app.configs, settings: app.settings })); }, [app.pairs, app.configs, app.settings, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(CHAT_KEY, JSON.stringify(chats)); }, [chats, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(FAVORITE_KEY, JSON.stringify([...favorites])); }, [favorites, hydrated]);
  // Clock for countdowns; when the next free energy point is due, re-read the balance from the server.
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 20000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!hydrated || guest || !app.regenAt || now < app.regenAt || app.energy >= app.regenCap) return;
    void refreshMe();
  }, [now, app.regenAt, app.energy, app.regenCap, hydrated, guest, refreshMe]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [activeChat?.messages.length, typing]);
  useEffect(() => { document.body.style.overflow = detailId || activeId || filterOpen || energyOut ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [detailId, activeId, filterOpen, energyOut]);

  const filtered = useMemo(() => characters.filter((character) => {
    const text = `${character.name} ${character.subtitle} ${character.types.join(" ")} ${character.traits.join(" ")}`.toLowerCase();
    return (category === "all" || character.category === category) && selectedGenders.has(character.gender)
      && (!selectedTypes.size || [...selectedTypes].some((type) => character.types.includes(type)))
      && (!query.trim() || text.includes(query.trim().toLowerCase()));
  }).sort((a, b) => sort === "popular" ? b.chats - a.chats : b.created - a.created), [category, query, selectedGenders, selectedTypes, sort]);

  const chatList = useMemo(() => Object.values(chats).filter((chat) => chat.messages.length).sort((a, b) => b.updatedAt - a.updatedAt), [chats]);
  const openDetail = (character: Character) => { setDetailId(character.id); setDraftConfig(app.configs[character.id] || defaultConfig()); };
  const go = (next: Section) => { setSection(next); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const goShop = (tab: ShopTab = "packs") => { setShopTab(tab); setDetailId(null); setActiveId(null); setEnergyOut(false); go("shop"); };
  const toast = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(""), 3500); };
  const toggleFavorite = (id: string) => setFavorites((value) => { const next = new Set(value); next.has(id) ? next.delete(id) : next.add(id); return next; });

  function addPair(character: Character, cfg: PairConfig = draftConfig): boolean {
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
    if (lowEnergy) { setEnergyOut(true); return; }
    const text = message.trim();
    const mine: Message = { id: uid(), role: "user", content: text, createdAt: Date.now() };
    const messages = [...(activeChat?.messages || []), mine];
    setChats((current) => ({ ...current, [active.id]: { characterId: active.id, storyId: current[active.id]?.storyId, messages, updatedAt: Date.now() } }));
    setMessage(""); setTyping(true);
    const wait = new Promise((resolve) => window.setTimeout(resolve, 900 + Math.random() * 900));
    const config = app.configs[active.id] || defaultConfig();
    const result = await callApi<{ reply?: string } & Partial<Economy>>("chat", {
      characterId: active.id, modelId: config.model, tone: config.tone, style: config.style,
      storyId: storyOf(active, config)?.id, scenario: active.scenario,
      messages: messages.map(({ role, content }) => ({ role, content })),
    });
    if (result.ok && result.data.reply) {
      await wait;
      const answer: Message = { id: uid(), role: "assistant", content: result.data.reply, createdAt: Date.now() };
      setChats((current) => ({ ...current, [active.id]: { characterId: active.id, storyId: current[active.id]?.storyId, updatedAt: Date.now(), messages: [...(current[active.id]?.messages || messages), answer] } }));
      applyEconomy(result.data);
      setApp((current) => ({ ...current, messagesTotal: current.messagesTotal + 1 }));
      if (typeof result.data.energy === "number" && result.data.energy < ENERGY_PER_MESSAGE) setEnergyOut(true);
    } else {
      // Nothing was charged: take the message back so the user can retry.
      setChats((current) => ({ ...current, [active.id]: { ...(current[active.id] || { characterId: active.id }), updatedAt: Date.now(), messages: (current[active.id]?.messages || []).filter((item) => item.id !== mine.id) } }));
      setMessage(text);
      const code = result.data.code;
      if (code === "energy") { applyEconomy(result.data); setEnergyOut(true); }
      else if (code === "adult_required") setAdultOpen(true);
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
    if (app.server?.daily.claimed_today) return toast("Подарок сегодня уже получен");
    const result = await callApi<Partial<Economy> & { reward?: Reward; streak_day?: number }>("daily");
    if (result.ok && result.data.reward) {
      const { reward, streak_day } = result.data;
      applyEconomy(result.data);
      setApp((current) => ({
        ...current,
        server: current.server ? { ...current.server, daily: { ...current.server.daily, claimed_today: true, streak_day: streak_day ?? current.server.daily.streak_day } } : current.server,
      }));
      void refreshMe(); // next_claim_at for the countdown
      toast(`Получено ${rewardText(reward)}`);
    } else {
      if (result.data.code === "already_claimed") void refreshMe();
      toast(result.data.error || "Не удалось получить подарок");
    }
  }

  async function claimTask(id: string, override?: number) {
    if (app.claimed.includes(id) || !requireTelegram()) return;
    const progress = override ?? (id === "favorite" ? favorites.size : id === "pair" ? app.pairs.length : id === "home_screen" ? (homeStatus === "added" ? 1 : 0) : id === "notifications" ? (localDone.has(id) ? 1 : 0) : id === "channel" ? 1 : app.messagesTotal);
    const result = await callApi<Partial<Economy> & { reward?: Reward; claimed_tasks?: string[] }>("tasks/claim", { taskId: id, progress });
    if (result.ok && result.data.reward) {
      const { claimed_tasks, reward } = result.data;
      applyEconomy(result.data);
      setApp((current) => ({
        ...current, claimed: claimed_tasks || [...current.claimed, id],
        server: current.server ? { ...current.server, tasks: current.server.tasks.map((task) => (task.id === id ? { ...task, claimed: true } : task)) } : current.server,
      }));
      toast(`Получено ${rewardText(reward)}`);
    } else {
      if (result.data.code === "already_claimed") void refreshMe();
      toast(result.data.error || "Не удалось получить награду");
    }
  }

  /** Client-side actions of the one-time tasks that need a Telegram prompt before the claim. */
  function taskAction(id: string) {
    if (!requireTelegram()) return;
    const webApp = window.Telegram?.WebApp;
    if (id === "home_screen") {
      if (homeStatus === "added") return void claimTask(id);
      if (webApp?.addToHomeScreen) webApp.addToHomeScreen(); else toast("Эта версия Telegram не поддерживает ярлыки");
    } else if (id === "notifications") {
      if (!webApp?.requestWriteAccess) return toast("Эта версия Telegram не поддерживает разрешение");
      webApp.requestWriteAccess((allowed) => {
        if (allowed) { setLocalDone((value) => new Set(value).add(id)); void claimTask(id, 1); }
        else toast("Разрешение не выдано");
      });
    } else if (id === "channel") {
      const link = app.server?.tasks.find((task) => task.id === "channel")?.link;
      if (link) { if (webApp?.openTelegramLink) webApp.openTelegramLink(link); else window.open(link, "_blank", "noopener"); }
    }
  }

  async function buyShopItem(id: string, price: number) {
    if (app.owned.includes(id)) return toast("Уже в коллекции");
    if (app.coins < price) { toast("Не хватает монет — загляни в пакеты"); return goShop("packs"); }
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

  async function unlockPhoto(characterId: string, index: number) {
    if (!requireTelegram()) return;
    if (app.coins < PHOTO_UNLOCK_COST) { toast(`Нужно ${PHOTO_UNLOCK_COST} монет`); return goShop("packs"); }
    const result = await callApi<{ coins?: number; photo_unlocks?: Record<string, number[]> }>("photo/unlock", { characterId, index });
    if (result.ok && typeof result.data.coins === "number") {
      const { coins, photo_unlocks } = result.data;
      setApp((current) => ({ ...current, coins: coins as number, photoUnlocks: photo_unlocks ?? current.photoUnlocks }));
    } else {
      if (result.data.code === "owned" || result.data.code === "coins") void refreshMe();
      toast(result.data.error || "Не удалось открыть фото");
    }
  }

  async function exchange(amount: number) {
    if (!requireTelegram()) return;
    if (amount < 1 || amount > app.coins) return toast("Не хватает монет");
    const result = await callApi<Partial<Economy> & { gained_energy?: number }>("exchange", { coins: amount });
    if (result.ok && typeof result.data.energy === "number") {
      applyEconomy(result.data);
      toast(`Получено ${result.data.gained_energy ?? amount * COINS_TO_ENERGY} энергии`);
    } else {
      if (result.data.code === "coins") void refreshMe();
      toast(result.data.error || "Не удалось обменять");
    }
  }

  async function pay(packId: string) {
    if (!requireTelegram()) return;
    setPaying(true);
    try {
      const result = await callApi<{ url?: string }>("invoice", { product: packId });
      if (!result.ok || !result.data.url) throw new Error(result.data.error || "Счёт недоступен");
      const url = result.data.url;
      const webApp = window.Telegram?.WebApp;
      if (!webApp?.openInvoice) { window.open(url, "_blank", "noopener,noreferrer"); toast("Счёт открыт в Telegram"); setPaying(false); return; }
      webApp.openInvoice(url, (status) => {
        if (status === "paid") {
          toast("Оплата получена — обновляю баланс"); webApp.HapticFeedback?.notificationOccurred?.("success");
          void waitForGrant();
        } else if (status === "failed") toast("Telegram не смог завершить оплату");
        setPaying(false);
      });
    } catch (error) { toast(error instanceof Error ? error.message : "Не удалось создать счёт"); setPaying(false); }
  }

  /** The bot grants the purchase asynchronously after successful_payment: poll /me for ~5 seconds. */
  async function waitForGrant() {
    const before = `${app.energy}|${app.coins}`;
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, attempt === 0 ? 800 : 1100));
      const me = await refreshMe();
      if (me && `${me.energy}|${me.coins}` !== before) { toast("Баланс пополнен"); return; }
    }
  }
  const nav: { id: Section; icon: IconId; label: string }[] = [
    { id: "feed", icon: "home", label: "Лента" },
    { id: "pairs", icon: "chats", label: "Чаты" },
    { id: "shop", icon: "bag", label: "Магазин" },
    { id: "tasks", icon: "tasks", label: "Задания" },
    { id: "profile", icon: "user", label: "Профиль" },
  ];


  return (
    <main className="app">
      <header className="topbar">
        <div className="topbar-in">
          <span className="wordmark">Твоя</span>
          <button className="balance-pill" onClick={() => goShop("packs")} aria-label={`Энергия ${app.energy}, монеты ${app.coins}. Открыть магазин`}>
            <BoltIcon size={14} />
            <b>{app.energy}</b>
            <i className="sep" aria-hidden="true">·</i>
            <CoinIcon size={14} />
            <b>{app.coins}</b>
          </button>
        </div>
      </header>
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
          genderFilterOn={selectedGenders.size !== 3}
          favorites={favorites}
          setCategory={setCategory}
          setSort={setSort}
          setQuery={setQuery}
          setSearchOpen={setSearchOpen}
          openFilters={() => setFilterOpen(true)}
          openDetail={openDetail}
          toggleFavorite={toggleFavorite}
          guest={guest}
          selectedTypes={selectedTypes}
          onToggleType={(type) => setSelectedTypes((value) => { const next = new Set(value); next.has(type) ? next.delete(type) : next.add(type); return next; })}
          onClearAll={() => { setSelectedTypes(new Set()); setCategory("all"); }}
          onReply={(character) => enterChat(character, app.configs[character.id] || defaultConfig())}
          onStory={(character, story) => enterChat(character, { ...(app.configs[character.id] || defaultConfig()), storyId: story.id, scenario: Math.max(0, (stories[character.id] || []).indexOf(story)) })}
        />
      )}
      {section === "pairs" && (
        <PairsScreen pairIds={app.pairs} chats={chatList} onChat={(id) => setActiveId(id)} onCatalog={() => go("feed")} />
      )}
      {section === "shop" && (
        <ShopScreen
          energy={app.energy}
          coins={app.coins}
          tab={shopTab}
          selectedPack={selectedPack}
          onSelectPack={setSelectedPack}
          paying={paying}
          onPay={() => pay(selectedPack)}
          onExchange={exchange}
          filters={shopFilter}
          owned={app.owned}
          onFilter={(id) => setShopFilter((value) => { const next = new Set(value); next.has(id) ? next.delete(id) : next.add(id); return next; })}
          onBuy={buyShopItem}
        />
      )}
      {section === "tasks" && <TasksScreen app={app} now={now} favorites={favorites.size} homeStatus={homeStatus} localDone={localDone} onDaily={claimDaily} onClaim={claimTask} onAction={taskAction} onNotice={toast} />}
      {section === "profile" && (
        <ProfileScreen
          user={user}
          app={app}
          onToggle={(key) => {
            if (key === "initiative" && !guest) void callApi("settings", { initiative: !app.settings.initiative });
            setApp((current) => ({ ...current, settings: { ...current.settings, [key]: !current.settings[key] } }));
          }}
          onShop={() => goShop("packs")}
          onNotice={toast}
        />
      )}

      <nav className="main-nav" aria-label="Разделы">
        {nav.map((item) => (
          <button key={item.id} className={section === item.id ? "active" : ""} aria-current={section === item.id ? "page" : undefined} onClick={() => { if (item.id === "shop") setShopTab("packs"); go(item.id); }}>
            <AppIcon id={item.icon} size={22} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      {detail && (
        <CharacterSheet
          character={detail}
          unlocked={app.photoUnlocks[detail.id] ?? []}
          coins={app.coins}
          config={draftConfig}
          paired={app.pairs.includes(detail.id)}
          favorite={favorites.has(detail.id)}
          onConfig={(next) => { if (next.tone === "mature" && !app.adultConfirmed) { if (requireTelegram()) setAdultOpen(true); return; } setDraftConfig(next); }}
          onFavorite={() => toggleFavorite(detail.id)}
          onClose={() => setDetailId(null)}
          onPair={() => addPair(detail)}
          onChat={() => enterChat(detail)}
          onStart={(story) => enterChat(detail, { ...draftConfig, storyId: story.id, scenario: Math.max(0, (stories[detail.id] || []).indexOf(story)) })}
          onTelegram={(story) => {
            if (!requireTelegram()) return;
            const webApp = window.Telegram?.WebApp;
            webApp?.openTelegramLink?.(`https://t.me/${botUsername.current}?start=story_${detail.id}__${story.id}`);
            webApp?.close?.();
          }}
          onUnlock={(index) => unlockPhoto(detail.id, index)}
        />
      )}
      {active && (
        <ChatView
          character={active}
          story={(stories[active.id] || []).find((item) => item.id === activeChat?.storyId) ?? storyOf(active, app.configs[active.id])}
          chat={activeChat}
          typing={typing}
          message={message}
          energy={app.energy}
          onMessage={setMessage}
          onSubmit={submit}
          onClose={() => setActiveId(null)}
          onProfile={() => openDetail(active)}
          onEnergy={() => (lowEnergy ? setEnergyOut(true) : goShop("packs"))}
          listRef={listRef}
        />
      )}
      {energyOut && active && (
        <EnergySheet
          energy={app.energy}
          coins={app.coins}
          regenAt={app.regenAt}
          now={now}
          onShop={() => goShop("packs")}
          onExchange={() => goShop("exchange")}
          onClose={() => setEnergyOut(false)}
        />
      )}
      {adultOpen && (
        <div className="overlay sheet-overlay" role="dialog" aria-modal="true" aria-label="Подтверждение возраста">
          <button className="dismiss" aria-label="Закрыть" onClick={() => setAdultOpen(false)} />
          <section className="sheet">
            <header className="sheet-head">
              <div>
                <h2>Только для взрослых</h2>
                <p>Режим 18+ доступен с 18 лет</p>
              </div>
              <button className="icon-btn" aria-label="Закрыть" onClick={() => setAdultOpen(false)}><AppIcon id="close" size={20} /></button>
            </header>
            <div className="sheet-body">
              <p className="note">Подтверждая, вы заявляете, что вам исполнилось 18 лет. Все персонажи — вымышленные совершеннолетние, общение строится на согласии и уважении границ.</p>
            </div>
            <footer className="sheet-foot">
              <button className="btn secondary" onClick={() => setAdultOpen(false)}>Отмена</button>
              <button className="btn primary" onClick={confirmAdult}>Мне исполнилось 18</button>
            </footer>
          </section>
        </div>
      )}
      {filterOpen && (
        <FilterSheet
          genders={selectedGenders}
          result={filtered.length}
          onGender={(gender) => setSelectedGenders((value) => { const next = new Set(value); next.has(gender) ? next.delete(gender) : next.add(gender); return next; })}
          onReset={() => setSelectedGenders(new Set(["female", "male", "other"]))}
          onClose={() => setFilterOpen(false)}
        />
      )}
      {ageState !== "ok" && <AgeGate state={ageState} onYes={ageYes} onNo={ageNo} onBack={() => setAgeState("ask")} />}
    </main>
  );
}

/* ---------- Shared building blocks ---------- */

/** Photo with a calm placeholder (initial on --surface-2) when the file is missing or fails to load. Fills its positioned parent. */
function Photo({ character, sizes, priority, position, alt = "" }: { character: Character; sizes: string; priority?: boolean; position?: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // An error that fired before hydration never reaches onError: re-check the element once mounted.
  useEffect(() => { const el = ref.current; if (el && el.complete && el.naturalWidth === 0) setFailed(true); }, []);
  return (
    <span className="photo">
      {failed ? (
        <span className="ph" role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>{character.name.slice(0, 1)}</span>
      ) : (
        <Image ref={ref} src={character.image} alt={alt} fill sizes={sizes} priority={priority} style={position ? { objectPosition: position } : undefined} onError={() => setFailed(true)} />
      )}
    </span>
  );
}

function Avatar({ character }: { character: Character }) {
  return <span className="ava"><Photo character={character} sizes="48px" /></span>;
}

function SectionHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="sh">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

function Balances({ energy, coins }: { energy: number; coins: number }) {
  return (
    <div className="balances" role="group" aria-label="Баланс">
      <div className="balance"><span className="big"><BoltIcon size={22} />{energy}</span><small>Энергия</small></div>
      <div className="balance"><span className="big"><CoinIcon size={22} />{coins}</span><small>Монеты</small></div>
    </div>
  );
}

function FeedScreen({ filtered, category, sort, query, searchOpen, genderFilterOn, favorites, setCategory, setSort, setQuery, setSearchOpen, openFilters, openDetail, toggleFavorite, guest, selectedTypes, onToggleType, onClearAll, onReply, onStory }: {
  filtered: Character[]; category: CategoryFilter; sort: "popular" | "new"; query: string; searchOpen: boolean; genderFilterOn: boolean; favorites: Set<string>;
  setCategory: (value: CategoryFilter) => void; setSort: (value: "popular" | "new") => void; setQuery: (value: string) => void; setSearchOpen: (value: boolean) => void;
  openFilters: () => void; openDetail: (value: Character) => void; toggleFavorite: (id: string) => void; guest: boolean;
  selectedTypes: Set<string>; onToggleType: (type: string) => void; onClearAll: () => void; onReply: (c: Character) => void; onStory: (c: Character, story: Story) => void;
}) {
  const styleChips: { id: CharacterCategory; label: string }[] = [
    { id: "anime", label: "Аниме" },
    { id: "realistic", label: "Реализм" },
    { id: "roleplay", label: "Ролевые" },
  ];
  return (
    <section className="screen feed">
      {guest && <p className="note" role="status">{GUEST_NOTICE}</p>}
      <FeaturedHero onOpen={openDetail} onReply={onReply} />
      <InboxBlock onOpen={onStory} />
      <div className="chips" role="group" aria-label="Фильтр по стилю и типажу">
        <button className={category === "all" && !selectedTypes.size ? "chip active" : "chip"} aria-pressed={category === "all" && !selectedTypes.size} onClick={onClearAll}>Все</button>
        {styleChips.map((item) => (
          <button key={item.id} className={category === item.id ? "chip active" : "chip"} aria-pressed={category === item.id} onClick={() => setCategory(category === item.id ? "all" : item.id)}>{item.label}</button>
        ))}
        {orderedTypes.map((type) => (
          <button key={type} className={selectedTypes.has(type) ? "chip active" : "chip"} aria-pressed={selectedTypes.has(type)} onClick={() => onToggleType(type)}>{type}</button>
        ))}
      </div>
      <section className="sec" id="all-characters">
        <SectionHead title="Все героини">
          <div className="sh-actions">
            <button className="link" onClick={openFilters}>{genderFilterOn && <i className="dot" aria-hidden="true" />}Фильтры</button>
            <button className="link" onClick={() => setSort(sort === "popular" ? "new" : "popular")} aria-label="Сменить сортировку">
              {sort === "popular" ? "Популярные" : "Новые"}
              <AppIcon id="chevronDown" size={14} />
            </button>
            <button className="link" aria-label="Поиск" aria-expanded={searchOpen} onClick={() => setSearchOpen(!searchOpen)}>
              <AppIcon id="search" size={18} />
            </button>
          </div>
        </SectionHead>
        {searchOpen && (
          <div className="field">
            <AppIcon id="search" size={18} />
            <input autoFocus aria-label="Поиск персонажа" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Имя, характер или типаж" />
            <button aria-label="Очистить поиск" onClick={() => { setQuery(""); setSearchOpen(false); }}>
              <AppIcon id="close" size={16} />
            </button>
          </div>
        )}
        {filtered.length ? (
          <div className="grid">
            {filtered.map((character) => (
              <CharacterCard key={character.id} character={character} favorite={favorites.has(character.id)} onFavorite={() => toggleFavorite(character.id)} onOpen={() => openDetail(character)} />
            ))}
          </div>
        ) : (
          <div className="empty"><p>Никого не нашли. Попробуй изменить фильтры.</p></div>
        )}
      </section>
    </section>
  );
}

function InboxBlock({ onOpen }: { onOpen: (c: Character, story: Story) => void }) {
  const [now, setNow] = useState<Date | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => { setNow(new Date()); }, []); // client only: avoids a server/client clock mismatch on hydration
  const items = useMemo(inboxItems, []);
  if (!items.length) return null;
  const visible = all ? items : items.slice(0, 3);
  const more = items.length - 3;
  return (
    <section className="sec" aria-label="Пишут тебе">
      <SectionHead title="Пишут тебе">
        {more > 0 && <button className="link" onClick={() => setAll(!all)}>{all ? "Свернуть" : `Ещё ${more}`}</button>}
      </SectionHead>
      <ul className="list">
        {visible.map(({ character, story, minutes }) => (
          <li key={character.id}>
            <button className="row" onClick={() => onOpen(character, story)} aria-label={`${character.name}: ${previewLine(story.opener)}. Непрочитанное сообщение`}>
              <Avatar character={character} />
              <span className="row-body">
                <span className="row-title"><span>{character.name}</span></span>
                <span className="row-sub">{previewLine(story.opener)}</span>
              </span>
              <span className="row-end">
                <time>{now ? clock(new Date(now.getTime() - minutes * 60000)) : " "}</time>
                <i className="unread" aria-hidden="true" />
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
    <section className="hero" aria-label="Выбор дня">
      <div className="hero-track" ref={trackRef} onScroll={(event) => { const el = event.currentTarget; setPage(Math.round(el.scrollLeft / Math.max(1, el.clientWidth))); }}>
        {featuredList.map((character, index) => (
          <article className="hero-slide" key={character.id} aria-label={`${character.name}, ${character.age}`}>
            <Photo character={character} sizes="(max-width: 520px) 100vw, 520px" priority={index === 0} />
            <button className="hero-cover" aria-label={`Открыть профиль: ${character.name}`} onClick={() => onOpen(character)} />
            <div className="scrim" />
            <span className="hero-label">Выбор дня</span>
            <div className="hero-copy">
              <h2>{character.name}, <span>{character.age}</span></h2>
              <p>{hooks[character.id]}</p>
              <button className="btn primary" onClick={() => onReply(character)}>{character.gender === "male" ? "Ответить ему" : "Ответить ей"}</button>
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
    <div className="age" role="dialog" aria-modal="true" aria-label="Подтверждение возраста" onKeyDown={trap} ref={ref}>
      <img className="age-bg" src="/bella.png" alt="" onError={(event) => { event.currentTarget.style.display = "none"; }} />
      <div className="age-dim" />
      {state === "ask" && (
        <section className="age-panel">
          <span className="age-mark">18+</span>
          <h1>Только для взрослых</h1>
          <p>Здесь откровенное общение с AI-персонажами. Все персонажи вымышлены и совершеннолетние. Подтвердите, что вам есть 18 лет.</p>
          <button className="btn primary" onClick={onYes}>Да, мне есть 18</button>
          <button className="btn secondary" onClick={onNo}>Нет, мне нет 18</button>
        </section>
      )}
      {state === "denied" && (
        <section className="age-panel">
          <span className="age-mark">18+</span>
          <h1>Доступ только для совершеннолетних</h1>
          <button className="btn secondary" onClick={onBack}>Я ошибся с ответом</button>
        </section>
      )}
    </div>
  );
}

function CharacterCard({ character, favorite, onFavorite, onOpen }: { character: Character; favorite: boolean; onFavorite: () => void; onOpen: () => void }) {
  return (
    <article className="poster">
      <button className="poster-open" onClick={onOpen} aria-label={`${character.name}, ${character.age}`}>
        <Photo character={character} sizes="250px" />
        <span className="scrim" />
        <span className="poster-copy">
          <h3>{character.name} <span>{character.age}</span></h3>
          <p>{hooks[character.id]}</p>
        </span>
      </button>
      <button className={favorite ? "heart active" : "heart"} aria-label={favorite ? "Убрать из избранного" : "В избранное"} aria-pressed={favorite} onClick={onFavorite}>
        <AppIcon id={favorite ? "heartFill" : "heart"} size={16} />
      </button>
    </article>
  );
}

function PairsScreen({ pairIds, chats, onChat, onCatalog }: { pairIds: string[]; chats: ChatRecord[]; onChat: (id: string) => void; onCatalog: () => void }) {
  const rows = pairIds.map((id) => ({ c: characterById[id], chat: chats.find((item) => item.characterId === id) })).filter((row) => row.c);
  return (
    <section className="screen">
      <h1 className="screen-title">Чаты</h1>
      {rows.length ? (
        <ul className="list">
          {rows.map(({ c, chat }) => (
            <li key={c.id}>
              <button className="row" onClick={() => onChat(c.id)}>
                <Avatar character={c} />
                <span className="row-body">
                  <span className="row-title"><span>{c.name}, {c.age}</span></span>
                  <span className="row-sub">{chat?.messages.at(-1)?.content || c.opening}</span>
                </span>
                <span className="row-end">
                  {chat ? <time>{clock(new Date(chat.updatedAt))}</time> : <AppIcon id="chevronRight" size={16} />}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <div className="empty">
          <h2>Пока нет чатов</h2>
          <p>Выбери героиню, историю и стиль общения</p>
          <button className="btn primary" onClick={onCatalog}>Выбрать героиню</button>
        </div>
      )}
    </section>
  );
}

function ShopScreen({ energy, coins, tab, selectedPack, onSelectPack, paying, onPay, onExchange, filters, owned, onFilter, onBuy }: {
  energy: number; coins: number; tab: ShopTab; selectedPack: string; onSelectPack: (id: string) => void; paying: boolean; onPay: () => void;
  onExchange: (amount: number) => void; filters: Set<ShopCategory>; owned: string[]; onFilter: (id: ShopCategory) => void; onBuy: (id: string, price: number) => void;
}) {
  const [amount, setAmount] = useState(1);
  const exchangeRef = useRef<HTMLElement>(null);
  const chosen = packs.find((pack) => pack.id === selectedPack) ?? packs[0];
  const maxAmount = Math.max(1, coins);
  const safeAmount = Math.min(Math.max(1, amount), maxAmount);
  // Opened via «?tab=exchange» or the energy sheet: bring the exchange section into view.
  useEffect(() => {
    if (tab !== "exchange") return;
    const timer = window.setTimeout(() => exchangeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    return () => window.clearTimeout(timer);
  }, [tab]);
  return (
    <section className="screen">
      <h1 className="screen-title">Магазин</h1>
      <Balances energy={energy} coins={coins} />
      <section className="sec">
        <SectionHead title="Пакеты"><span className="note">Энергия — общение, монеты — фото</span></SectionHead>
        <div className="list" role="radiogroup" aria-label="Пакеты">
          {packs.map((pack) => (
            <button key={pack.id} role="radio" aria-checked={pack.id === chosen.id} className="row" onClick={() => onSelectPack(pack.id)}>
              <span className="radio">{pack.id === chosen.id && <AppIcon id="check" size={14} />}</span>
              <span className="row-body">
                <span className="row-title"><span>{pack.name}</span>{pack.badge && <em className="pill">{pack.badge}</em>}</span>
                <span className="row-sub num"><BoltIcon size={13} className="ico" /> {pack.energy} &nbsp;<CoinIcon size={13} className="ico" /> {pack.coins}</span>
              </span>
              <span className="row-end inline num" style={{ color: "var(--text)", fontSize: "var(--fs-body)", lineHeight: "20px" }}>{pack.stars} <StarIcon size={16} /></span>
            </button>
          ))}
        </div>
        <div className="paybar">
          <button className="btn primary block" disabled={paying} onClick={onPay}>
            {paying ? "Открываю счёт…" : <>Оплатить {chosen.stars} <StarIcon size={16} /></>}
          </button>
        </div>
      </section>
      <section className="sec" ref={exchangeRef}>
        <SectionHead title="Обмен" />
        <div className="card">
          <p className="note">1 монета = {COINS_TO_ENERGY} энергии. Обратный обмен недоступен.</p>
          <div className="stepper" role="group" aria-label="Количество монет">
            <button className="icon-btn" aria-label="Меньше" disabled={safeAmount <= 1} onClick={() => setAmount(Math.max(1, safeAmount - 1))}><AppIcon id="back" size={18} /></button>
            <span className="value"><CoinIcon size={22} />{safeAmount}</span>
            <button className="icon-btn" aria-label="Больше" disabled={safeAmount >= maxAmount || coins === 0} onClick={() => setAmount(Math.min(maxAmount, safeAmount + 1))}><AppIcon id="chevronRight" size={18} /></button>
          </div>
          {coins > 1 && (
            <div className="chips">
              {[10, 50].filter((value) => value <= coins).map((value) => <button key={value} className="chip" onClick={() => setAmount(value)}>{value}</button>)}
              <button className="chip" onClick={() => setAmount(coins)}>Все</button>
            </div>
          )}
          <p className="exchange-result">Получишь <BoltIcon size={14} /> <b className="num">+{safeAmount * COINS_TO_ENERGY}</b></p>
          <button className="btn primary block" disabled={coins < 1} onClick={() => { onExchange(safeAmount); setAmount(1); }}>{coins < 1 ? "Нет монет" : "Обменять"}</button>
        </div>
      </section>
      <section className="sec">
        <SectionHead title="Предметы за монеты" />
        <div className="chips">
          {shopCategories.map((cat) => (
            <button key={cat.id} className={filters.has(cat.id) ? "chip active" : "chip"} aria-pressed={filters.has(cat.id)} onClick={() => onFilter(cat.id)}>{cat.label}</button>
          ))}
        </div>
        <div className="grid">
          {shopItems.filter((item) => filters.has(item.category)).map((item) => {
            const isOwned = owned.includes(item.id);
            return (
              <article className="item" key={item.id}>
                <AppIcon id={item.art} size={28} className="art" />
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                {item.preview && <p>Примерка доступна</p>}
                <button className="btn secondary sm" disabled={isOwned} onClick={() => onBuy(item.id, item.price)}>
                  {isOwned ? <><AppIcon id="check" size={16} /> В коллекции</> : <span className="num" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>{item.price} <CoinIcon size={16} /></span>}
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </section>
  );
}

const TASK_ICONS: Record<string, IconId> = { first_message: "message", messages: "message", favorite: "heart", pair: "sparkle", invite: "users", home_screen: "home", notifications: "bell", channel: "send" };
const ACTION_LABEL: Record<string, string> = { home_screen: "Добавить", notifications: "Разрешить", channel: "Открыть" };

function CurrencyIcon({ currency, size = 16 }: { currency: Currency; size?: number }) {
  return currency === "energy" ? <BoltIcon size={size} /> : <CoinIcon size={size} />;
}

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

function Reward({ rewards }: { rewards: Reward[] }) {
  return <span className="reward num">{rewards.map((reward) => <span key={reward.currency} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}><CurrencyIcon currency={reward.currency} size={14} />+{reward.amount}</span>)}</span>;
}

function TasksScreen({ app, now, favorites, homeStatus, localDone, onDaily, onClaim, onAction, onNotice }: {
  app: AppState; now: number; favorites: number; homeStatus: "hidden" | "idle" | "added"; localDone: Set<string>;
  onDaily: () => void; onClaim: (id: string) => void; onAction: (id: string) => void; onNotice: (text: string) => void;
}) {
  const server = app.server;
  const daily = server?.daily;
  const rewards = daily?.rewards ?? PREVIEW_REWARDS;
  const streakDay = daily?.streak_day ?? 1;
  const claimedToday = Boolean(daily?.claimed_today);
  const streak = claimedToday ? streakDay : Math.max(0, streakDay - 1);
  const nextReward = rewards[(claimedToday ? streakDay % 7 : streakDay - 1)];
  const untilNext = daily?.next_claim_at && now ? Date.parse(daily.next_claim_at) - now : 0;
  const localProgress = (id: string, fallback: number) =>
    id === "favorite" ? favorites : id === "pair" ? app.pairs.length : id === "messages" || id === "first_message" ? app.messagesTotal
      : id === "home_screen" ? (homeStatus === "added" ? 1 : 0) : id === "notifications" ? (localDone.has(id) ? 1 : 0) : fallback;
  const tasks = (server?.tasks ?? PREVIEW_TASKS)
    .filter((task) => task.id !== "home_screen" || homeStatus !== "hidden")
    .map((task) => ({ ...task, progress: task.claimed ? task.goal : task.id === "invite" ? task.progress : Math.min(localProgress(task.id, task.progress), task.goal) }));
  const referral = server?.referral;
  const streakWord = streak === 1 ? "день" : streak >= 2 && streak <= 4 ? "дня" : "дней";
  return (
    <section className="screen">
      <h1 className="screen-title">Задания</h1>
      <section className="sec">
        <SectionHead title="Ежедневный подарок"><span className="note">Серия: {streak} {streakWord}</span></SectionHead>
        <div className="days">
          {rewards.map((reward, index) => {
            const day = index + 1;
            const done = day < streakDay || (day === streakDay && claimedToday);
            const current = day === streakDay && !claimedToday;
            return (
              <span className={current ? "day current" : done ? "day done" : "day"} key={day} aria-label={`День ${day}: ${rewardText(reward)}${done ? ", получено" : ""}`}>
                <CurrencyIcon currency={reward.currency} size={14} />
                <b>{reward.amount}</b>
                {done ? <AppIcon id="check" size={12} /> : <span>{day}</span>}
              </span>
            );
          })}
        </div>
        <button className="btn primary block" onClick={onDaily} disabled={claimedToday || !daily}>
          {claimedToday ? <><AppIcon id="check" size={16} /> Получено сегодня</> : <>Получить +{rewards[streakDay - 1]?.amount ?? 5} {rewards[streakDay - 1] && <CurrencyIcon currency={rewards[streakDay - 1].currency} />}</>}
        </button>
        <p className="note">
          {claimedToday && nextReward && untilNext > 0 ? <>Завтра +{nextReward.amount} через {hoursMinutes(untilNext)}. </> : null}
          Пропуск дня обнуляет серию.
        </p>
      </section>
      <section className="sec">
        <SectionHead title="Задания" />
        <ul className="list">
          {tasks.map((task) => {
            if (task.id === "invite") {
              return (
                <li key={task.id}>
                  <div className="row">
                    <span className="ava"><AppIcon id="users" size={22} /></span>
                    <span className="row-body">
                      <span className="row-title"><span>{task.title}</span></span>
                      <span className="row-sub wrap">{task.text}</span>
                      <span className="row-sub">Приглашено {referral?.invited ?? 0} · Активировали {referral?.activated ?? 0}</span>
                    </span>
                    <span className="row-end">
                      <Reward rewards={task.rewards} />
                      <button className="btn secondary sm" onClick={() => shareReferral(referral?.link ?? "", onNotice)}>Поделиться</button>
                    </span>
                  </div>
                </li>
              );
            }
            const done = task.progress >= task.goal;
            const actionLabel = ACTION_LABEL[task.id];
            // Telegram-prompt tasks: the action comes first, the claim follows (channel: open, then verify).
            const needsAction = Boolean(actionLabel) && (task.id === "channel" || !done);
            return (
              <li key={task.id}>
                <div className="row">
                  <span className="ava"><AppIcon id={TASK_ICONS[task.id] ?? "sparkle"} size={22} /></span>
                  <span className="row-body">
                    <span className="row-title"><span>{task.title}</span></span>
                    <span className="row-sub wrap">{task.text}</span>
                    {task.goal > 1 && (
                      <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={task.goal} aria-valuenow={task.progress} aria-label={`Прогресс: ${task.progress} из ${task.goal}`}>
                        <i style={{ width: `${Math.min(100, (task.progress / task.goal) * 100)}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="row-end">
                    <Reward rewards={task.rewards} />
                    {task.claimed ? (
                      <button className="btn secondary sm" disabled aria-label="Получено"><AppIcon id="check" size={16} /></button>
                    ) : needsAction ? (
                      <>
                        <button className="btn secondary sm" onClick={() => onAction(task.id)}>{actionLabel}</button>
                        {task.id === "channel" && <button className="btn text sm" onClick={() => onClaim(task.id)}>Проверить</button>}
                      </>
                    ) : (
                      done ? <button className="btn primary sm" aria-label="Забрать награду" onClick={() => onClaim(task.id)}>Забрать</button>
                        : task.goal > 1 ? <span className="row-meta">{task.progress}/{task.goal}</span> : null
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </section>
  );
}

function UserAvatar({ user, name }: { user: TelegramUser; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="ava">
      {user.photo_url && !failed ? <img src={user.photo_url} alt="" onError={() => setFailed(true)} /> : <span className="ph">{name.slice(0, 1)}</span>}
    </span>
  );
}

function ProfileScreen({ user, app, onToggle, onShop, onNotice }: { user: TelegramUser; app: AppState; onToggle: (key: keyof AppState["settings"]) => void; onShop: () => void; onNotice: (text: string) => void }) {
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ") || "Гость";
  const toggles: { key: keyof AppState["settings"]; title: string; text: string }[] = [
    { key: "initiative", title: "Инициатива персонажа", text: "Персонаж сможет начать следующий разговор" },
    { key: "photos", title: "Фото персонажа", text: "Иногда присылает подходящие фото в чат" },
    { key: "rpg", title: "Варианты хода в RPG", text: "2–4 кнопки с вариантами продолжения" },
    { key: "noHints", title: "Без подсказок в конце", text: "Не завершает ответ списком вариантов" },
  ];
  return (
    <section className="screen">
      <h1 className="screen-title">Профиль</h1>
      <div className="list">
        <div className="row static">
          <UserAvatar user={user} name={name} />
          <span className="row-body">
            <span className="row-title"><span>{name}</span></span>
            <span className="row-sub">@{user.username || "telegram_user"}</span>
          </span>
        </div>
      </div>
      <section className="sec">
        <SectionHead title="Баланс" />
        <Balances energy={app.energy} coins={app.coins} />
        <button className="btn secondary block" onClick={onShop}><AppIcon id="plus" size={16} /> Пополнить</button>
      </section>
      <section className="sec">
        <SectionHead title="Настройки" />
        <ul className="list">
          {toggles.map((item) => (
            <li key={item.key}>
              <div className="row">
                <span className="row-body">
                  <span className="row-title"><span>{item.title}</span></span>
                  <span className="row-sub wrap">{item.text}</span>
                </span>
                <button className={app.settings[item.key] ? "switch on" : "switch"} role="switch" aria-checked={app.settings[item.key]} aria-label={item.title} onClick={() => onToggle(item.key)}>
                  <span />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </section>
      <section className="sec">
        <SectionHead title="Пригласи друга" />
        <div className="card">
          <p className="note">После первых 10 сообщений друга: тебе +30 энергии и +10 монет, ему +20 энергии</p>
          <button className="btn secondary block" onClick={() => copyReferral(app.server?.referral.link ?? "", onNotice)}>
            <AppIcon id="link" size={16} />
            Копировать ссылку
          </button>
        </div>
      </section>
      <ul className="list">
        <li>
          <button className="row" onClick={() => onNotice("Напиши администратору бота в Telegram")}>
            <span className="row-body"><span className="row-title"><span>Связаться с поддержкой</span></span></span>
            <span className="row-end"><AppIcon id="chevronRight" size={16} /></span>
          </button>
        </li>
        <li>
          <button className="row" onClick={() => onNotice("Поле промокода появится после подключения БД")}>
            <span className="row-body"><span className="row-title"><span>Промокоды</span></span></span>
            <span className="row-end"><AppIcon id="chevronRight" size={16} /></span>
          </button>
        </li>
      </ul>
    </section>
  );
}

function CharacterSheet({ character, unlocked, coins, config, paired, favorite, onConfig, onFavorite, onClose, onPair, onChat, onStart, onTelegram, onUnlock }: { character: Character; unlocked: number[]; coins: number; config: PairConfig; paired: boolean; favorite: boolean; onConfig: (value: PairConfig) => void; onFavorite: () => void; onClose: () => void; onPair: () => void; onChat: () => void; onStart: (story: Story) => void; onTelegram: (story: Story) => void; onUnlock: (index: number) => void }) {
  const storyList = stories[character.id] || [];
  const [peekId, setPeekId] = useState<string | null>(null);
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label={character.name}>
      <button className="dismiss" aria-label="Закрыть" onClick={onClose} />
      <section className="cs">
        <div className="cs-hero">
          <Photo character={character} sizes="(max-width: 520px) 100vw, 520px" priority alt={character.name} />
          <div className="scrim" />
          <button className="icon-btn glass cs-close" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
          <button className={favorite ? "icon-btn glass cs-fav active" : "icon-btn glass cs-fav"} aria-label={favorite ? "Убрать из избранного" : "В избранное"} aria-pressed={favorite} onClick={onFavorite}>
            <AppIcon id={favorite ? "heartFill" : "heart"} size={20} />
          </button>
        </div>
        <div className="cs-body">
          <div className="cs-name">
            <h1>{character.name}, {character.age}</h1>
            <p>{character.subtitle} · {fmt(character.chats)} чатов</p>
          </div>
          <div className="chips" aria-label="Черты характера">
            {character.types.map((type) => <span className="chip" key={type}>{type}</span>)}
          </div>
          <section className="sec">
            <SectionHead title="История" />
            <p>{character.description} {character.scenario}</p>
          </section>
          <section className="sec">
            <SectionHead title="Фото" />
            <div className="tiles">
              {(["top", "center", "bottom"] as const).map((pos, index) => unlocked.includes(index) ? (
                <div key={pos} className="tile"><Photo character={character} sizes="170px" position={pos} alt={`${character.name}, фото`} /></div>
              ) : (
                <div key={pos} className="tile locked">
                  <Photo character={character} sizes="170px" position={pos} />
                  <button className="lock" aria-label={`Открыть фото за ${PHOTO_UNLOCK_COST} монет`} onClick={() => onUnlock(index)}>
                    <AppIcon id="lock" size={18} />
                    <span className="num">{PHOTO_UNLOCK_COST} <CoinIcon size={13} /></span>
                  </button>
                </div>
              ))}
            </div>
            {coins < PHOTO_UNLOCK_COST && unlocked.length < 3 && <p className="note">Фото открываются за монеты — пополнить можно в магазине</p>}
          </section>
          <section className="sec">
            <SectionHead title="Истории" />
            {storyList.map((item) => {
              const peek = peekId === item.id;
              return (
                <article key={item.id} className="story">
                  <span className="label">{MODE_LABEL[item.mode]}</span>
                  <h3>{item.title}</h3>
                  <p className="note">{item.role} · {item.place}</p>
                  <p>{item.setup}</p>
                  <button className="link" aria-expanded={peek} onClick={() => setPeekId(peek ? null : item.id)}>
                    Читать завязку
                    <AppIcon id={peek ? "chevronDown" : "chevronRight"} size={14} />
                  </button>
                  {peek && (
                    <div className="opener" role="note">
                      {item.mode === "chat" ? item.opener.split("\n").filter((line) => line.trim()).map((line, index) => <p key={index} className="message theirs">{line}</p>) : <p className="message theirs">{renderMessage(item.opener)}</p>}
                    </div>
                  )}
                  <button className="btn secondary block" onClick={() => onStart(item)}>Начать эту историю</button>
                  <button className="btn text" onClick={() => onTelegram(item)}>Открыть в Telegram</button>
                </article>
              );
            })}
          </section>
          <section className="sec">
            <SectionHead title="Темп отношений" />
            <div className="seg" role="group" aria-label="Темп отношений">
              <button className={config.tone === "romance" ? "active" : ""} aria-pressed={config.tone === "romance"} onClick={() => onConfig({ ...config, tone: "romance" })}>Романтика</button>
              <button className={config.tone === "mature" ? "active" : ""} aria-pressed={config.tone === "mature"} onClick={() => onConfig({ ...config, tone: "mature" })}>Откровенный 18+</button>
            </div>
          </section>
          <section className="sec">
            <SectionHead title="Стиль ответа" />
            <div className="chips" role="group" aria-label="Стиль ответа">
              {responseStyles.map((style) => (
                <button key={style.id} className={config.style === style.id ? "chip active" : "chip"} aria-pressed={config.style === style.id} onClick={() => onConfig({ ...config, style: style.id })}>{style.name}</button>
              ))}
            </div>
          </section>
        </div>
        <div className="cs-bar">
          <button className="btn secondary" onClick={onPair} aria-label={paired ? "Сохранить настройки" : "Добавить в чаты"}>
            <AppIcon id={paired ? "check" : "plus"} size={18} />
            {paired ? "Сохранить" : "В чаты"}
          </button>
          <button className="btn primary" onClick={onChat}>Начать</button>
        </div>
      </section>
    </div>
  );
}

function ChatView({ character, story, chat, typing, message, energy, onMessage, onSubmit, onClose, onProfile, onEnergy, listRef }: { character: Character; story?: Story; chat?: ChatRecord; typing: boolean; message: string; energy: number; onMessage: (value: string) => void; onSubmit: (event: FormEvent) => void; onClose: () => void; onProfile: () => void; onEnergy: () => void; listRef: React.RefObject<HTMLDivElement | null> }) {
  const canSend = Math.floor(energy / ENERGY_PER_MESSAGE);
  const caption = typing ? "печатает…" : story ? (story.mode === "chat" ? "переписка" : "ролевая история") : "в сети";
  return (
    <section className="chat">
      <header className="chat-head">
        <div className="chat-head-in">
          <button className="icon-btn ghost" aria-label="Назад" onClick={onClose}><AppIcon id="back" size={22} /></button>
          <button className="chat-person" onClick={onProfile}>
            <Avatar character={character} />
            <span className="row-body">
              <span className="row-title"><span>{character.name}, {character.age}</span></span>
              <span className="row-sub">{caption}</span>
            </span>
          </button>
          <button className="balance-pill" onClick={onEnergy} aria-label={`Энергия: ${energy}. Сообщение стоит ${ENERGY_PER_MESSAGE}`}>
            <BoltIcon size={14} />
            <b>{energy}</b>
          </button>
        </div>
      </header>
      <div className="msgs" ref={listRef}>
        {chat?.messages.flatMap((item) => {
          const mine = item.role === "user";
          // Chat mode: every line of her reply is its own bubble, like several texts in a row.
          const parts = !mine && story?.mode === "chat" ? item.content.split("\n").filter((line) => line.trim()) : [item.content];
          return (parts.length ? parts : [item.content]).map((part, index) => (
            <div key={`${item.id}-${index}`} className={`message ${mine ? "mine" : "theirs"}`}>{renderMessage(part)}</div>
          ));
        })}
        {typing && <div className="message theirs typing" aria-label="печатает"><i /><i /><i /></div>}
        {canSend <= 5 && canSend > 0 && <p className="limit">Энергии хватит на {canSend} сообщ.</p>}
        {canSend === 0 && (
          <button className="limit" onClick={onEnergy}>
            Энергия закончилась
            <small>Пополнить или обменять монеты</small>
          </button>
        )}
      </div>
      <form className="composer" onSubmit={onSubmit}>
        <input aria-label="Сообщение" value={message} disabled={typing} onChange={(event) => onMessage(event.target.value)} placeholder={typing ? `${character.name} печатает…` : "Сообщение"} />
        <button type="submit" className="send" aria-label="Отправить" disabled={!message.trim() || typing}><AppIcon id="send" size={20} /></button>
      </form>
    </section>
  );
}

function EnergySheet({ energy, coins, regenAt, now, onShop, onExchange, onClose }: { energy: number; coins: number; regenAt: number; now: number; onShop: () => void; onExchange: () => void; onClose: () => void }) {
  return (
    <div className="overlay sheet-overlay" role="dialog" aria-modal="true" aria-label="Энергия закончилась">
      <button className="dismiss" aria-label="Закрыть" onClick={onClose} />
      <section className="sheet">
        <header className="sheet-head">
          <div>
            <h2>Энергия закончилась</h2>
            <p>Сообщение стоит {ENERGY_PER_MESSAGE} энергии, сейчас у тебя {energy}</p>
          </div>
          <button className="icon-btn" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
        </header>
        <div className="sheet-body">
          <p className="note">{regenAt && now ? `+1 через ${minutesUntil(regenAt, now)} мин` : "+1 скоро"} — бесплатно, пока энергии меньше 20</p>
          <p className="note">Можно не ждать: пополни пакетом или обменяй монеты{coins > 0 ? ` (у тебя ${coins})` : ""}.</p>
        </div>
        <footer className="sheet-foot">
          <button className="btn secondary" onClick={onExchange}>Обменять монеты</button>
          <button className="btn primary" onClick={onShop}>Пополнить</button>
        </footer>
      </section>
    </div>
  );
}

function FilterSheet({ genders, result, onGender, onReset, onClose }: { genders: Set<Gender>; result: number; onGender: (gender: Gender) => void; onReset: () => void; onClose: () => void }) {
  const genderData: { id: Gender; label: string }[] = [{ id: "female", label: "Женский" }, { id: "male", label: "Мужской" }, { id: "other", label: "Другое" }];
  return (
    <div className="overlay sheet-overlay" role="dialog" aria-modal="true" aria-label="Фильтры">
      <button className="dismiss" aria-label="Закрыть" onClick={onClose} />
      <section className="sheet">
        <header className="sheet-head">
          <div>
            <h2>Фильтры</h2>
            <p>Пол персонажа</p>
          </div>
          <button className="icon-btn" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
        </header>
        <div className="sheet-body">
          <div className="chips">
            {genderData.map((item) => (
              <button className={genders.has(item.id) ? "chip active" : "chip"} aria-pressed={genders.has(item.id)} key={item.id} onClick={() => onGender(item.id)}>{item.label}</button>
            ))}
          </div>
        </div>
        <footer className="sheet-foot">
          <button className="btn secondary" onClick={onReset}>Сбросить</button>
          <button className="btn primary" onClick={onClose}>Показать · {result}</button>
        </footer>
      </section>
    </div>
  );
}
