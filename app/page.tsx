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
type ServerRewards = {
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
      if (stored) setApp((current) => ({ ...current, pairs: stored.pairs || [], configs: stored.configs || {}, settings: { ...current.settings, ...stored.settings } }));
      setChats(storedChats); setFavorites(new Set(storedFavorites));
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
    <main className="product-app">
      <header className="topbar">
        <div className="topbrand">
          <img src="/brand-avatar.png" alt="" />
          <span>TvoyaAIbot</span>
          <small>18+</small>
        </div>
      </header>
      <ResourceDock energy={app.energy} coins={app.coins} onEnergy={() => goShop("packs")} onCoins={() => goShop("exchange")} />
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
          goShop={() => goShop("packs")}
          guest={guest}
          selectedTypes={selectedTypes}
          onToggleType={(type) => setSelectedTypes((value) => { const next = new Set(value); next.has(type) ? next.delete(type) : next.add(type); return next; })}
          onClearTypes={() => setSelectedTypes(new Set())}
          onReply={(character) => enterChat(character, app.configs[character.id] || defaultConfig())}
          onStory={(character, story) => enterChat(character, { ...(app.configs[character.id] || defaultConfig()), storyId: story.id, scenario: Math.max(0, (stories[character.id] || []).indexOf(story)) })}
        />
      )}
      {section === "pairs" && (
        <PairsScreen pairIds={app.pairs} chats={chatList} onOpen={openDetail} onChat={(id) => setActiveId(id)} onCatalog={() => go("feed")} />
      )}
      {section === "shop" && (
        <ShopScreen
          energy={app.energy}
          coins={app.coins}
          tab={shopTab}
          setTab={setShopTab}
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
          <button key={item.id} className={section === item.id ? "active" : ""} aria-current={section === item.id ? "page" : undefined} onClick={() => go(item.id)}>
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

function ResourceDock({ energy, coins, onEnergy, onCoins }: { energy: number; coins: number; onEnergy: () => void; onCoins: () => void }) {
  return (
    <div className="resource-dock">
      <button className="dock-coins" onClick={onEnergy} aria-label={`Энергия: ${energy}. Пополнить`}>
        <BoltIcon size={16} />
        <b>{energy}</b>
        <AppIcon id="plus" size={14} />
      </button>
      <button className="dock-coins" onClick={onCoins} aria-label={`Монеты: ${coins}. Обменять на энергию`}>
        <CoinIcon size={16} />
        <b>{coins}</b>
        <AppIcon id="plus" size={14} />
      </button>
    </div>
  );
}

function FeedScreen({ filtered, category, sort, query, searchOpen, filterCount, favorites, setCategory, setSort, setQuery, setSearchOpen, openFilters, openDetail, toggleFavorite, goShop, guest, selectedTypes, onToggleType, onClearTypes, onReply, onStory }: {
  filtered: Character[]; category: CategoryFilter; sort: "popular" | "new"; query: string; searchOpen: boolean; filterCount: number; favorites: Set<string>;
  setCategory: (value: CategoryFilter) => void; setSort: (value: "popular" | "new") => void; setQuery: (value: string) => void; setSearchOpen: (value: boolean) => void;
  openFilters: () => void; openDetail: (value: Character) => void; toggleFavorite: (id: string) => void; goShop: () => void; guest: boolean;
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
      <button className="offer-link" onClick={goShop}>
        <span>Пакет «Роман» — хит: 600 энергии и 200 монет</span>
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

function PairsScreen({ pairIds, chats, onOpen, onChat, onCatalog }: { pairIds: string[]; chats: ChatRecord[]; onOpen: (c: Character) => void; onChat: (id: string) => void; onCatalog: () => void }) {
  return (
    <section className="screen">
      <div className="title-row">
        <h1>Чаты</h1>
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
        <Empty icon="heart" title="Пока нет чатов" text="Выбери персонажа, историю и стиль общения" action={onCatalog} button="Найти компаньона" />
      )}
    </section>
  );
}

function ShopScreen({ energy, coins, tab, setTab, selectedPack, onSelectPack, paying, onPay, onExchange, filters, owned, onFilter, onBuy }: {
  energy: number; coins: number; tab: ShopTab; setTab: (tab: ShopTab) => void; selectedPack: string; onSelectPack: (id: string) => void; paying: boolean; onPay: () => void;
  onExchange: (amount: number) => void; filters: Set<ShopCategory>; owned: string[]; onFilter: (id: ShopCategory) => void; onBuy: (id: string, price: number) => void;
}) {
  const [amount, setAmount] = useState(1);
  const chosen = packs.find((pack) => pack.id === selectedPack) ?? packs[0];
  const maxAmount = Math.max(1, coins);
  const safeAmount = Math.min(Math.max(1, amount), maxAmount);
  return (
    <section className="screen">
      <div className="title-row"><h1>Магазин</h1></div>
      <div className="balance-head" aria-label="Баланс">
        <span><BoltIcon size={20} /><b>{energy}</b><small>энергия</small></span>
        <span><CoinIcon size={20} /><b>{coins}</b><small>монеты</small></span>
      </div>
      <div className="segmented" role="tablist" aria-label="Раздел магазина">
        <button role="tab" aria-selected={tab === "packs"} className={tab === "packs" ? "active" : ""} onClick={() => setTab("packs")}>Пакеты</button>
        <button role="tab" aria-selected={tab === "exchange"} className={tab === "exchange" ? "active" : ""} onClick={() => setTab("exchange")}>Обмен</button>
      </div>
      {tab === "packs" ? (
        <>
          <div className="pack-list" role="radiogroup" aria-label="Пакеты">
            {packs.map((pack, index) => (
              <button key={pack.id} role="radio" aria-checked={pack.id === chosen.id} className={pack.id === chosen.id ? "pack-row active" : "pack-row"} style={stagger(index)} onClick={() => onSelectPack(pack.id)}>
                <span className="pack-main">
                  <b>{pack.name}{pack.badge && <em>{pack.badge}</em>}</b>
                  <small>
                    <BoltIcon size={14} /> {pack.energy}
                    <CoinIcon size={14} /> {pack.coins}
                  </small>
                </span>
                <span className="pack-price">{pack.stars} <StarIcon size={16} /></span>
              </button>
            ))}
          </div>
          <button className="primary pay-button" disabled={paying} onClick={onPay}>
            {paying ? "Открываю счёт…" : <>Оплатить {chosen.stars} <StarIcon size={16} /></>}
          </button>
          <p className="shop-caption">Энергия — общение · Монеты — фото</p>
        </>
      ) : (
        <article className="exchange-card">
          <h2>Обмен монет на энергию</h2>
          <p>1 монета = {COINS_TO_ENERGY} энергии. Обратный обмен недоступен.</p>
          <div className="stepper" role="group" aria-label="Количество монет">
            <button aria-label="Меньше" disabled={safeAmount <= 1} onClick={() => setAmount(Math.max(1, safeAmount - 1))}><AppIcon id="back" size={18} /></button>
            <span><CoinIcon size={18} /><b>{safeAmount}</b></span>
            <button aria-label="Больше" disabled={safeAmount >= maxAmount || coins === 0} onClick={() => setAmount(Math.min(maxAmount, safeAmount + 1))}><AppIcon id="chevronRight" size={18} /></button>
          </div>
          <div className="exchange-quick">
            {[10, 50].filter((value) => value <= coins).map((value) => <button key={value} className="chip" onClick={() => setAmount(value)}>{value}</button>)}
            {coins > 1 && <button className="chip" onClick={() => setAmount(coins)}>Все</button>}
          </div>
          <p className="exchange-result">Получишь <BoltIcon size={16} /> <b>+{safeAmount * COINS_TO_ENERGY}</b></p>
          <button className="primary" disabled={coins < 1} onClick={() => { onExchange(safeAmount); setAmount(1); }}>{coins < 1 ? "Нет монет" : "Обменять"}</button>
        </article>
      )}
      <div className="shop-filters">
        <h2>Предметы за монеты</h2>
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
          const isOwned = owned.includes(item.id);
          return (
            <article key={item.id} style={stagger(index)}>
              <div className="shop-art"><AppIcon id={item.art} size={36} /></div>
              <h2>{item.title}</h2>
              <p>{item.description}</p>
              {item.preview && (
                <small className="shop-preview">
                  <AppIcon id="eye" size={12} /> Примерка доступна
                </small>
              )}
              <button disabled={isOwned} onClick={() => onBuy(item.id, item.price)}>
                {isOwned ? (
                  <><AppIcon id="check" size={16} /> В коллекции</>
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

const TASK_ICONS: Record<string, IconId> = { first_message: "message", messages: "message", favorite: "heart", pair: "sparkle", invite: "users", home_screen: "home", notifications: "bell", channel: "send" };
const ACTION_LABEL: Record<string, string> = { home_screen: "Добавить", notifications: "Разрешить", channel: "Открыть канал" };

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

function TasksScreen({ app, now, favorites, homeStatus, localDone, onDaily, onClaim, onAction, onNotice }: {
  app: AppState; now: number; favorites: number; homeStatus: "hidden" | "idle" | "added"; localDone: Set<string>;
  onDaily: () => void; onClaim: (id: string) => void; onAction: (id: string) => void; onNotice: (text: string) => void;
}) {
  const server = app.server;
  const daily = server?.daily;
  const rewards = daily?.rewards ?? [];
  const streakDay = daily?.streak_day ?? 1;
  const claimedToday = Boolean(daily?.claimed_today);
  const streak = claimedToday ? streakDay : Math.max(0, streakDay - 1);
  const nextReward = rewards[(claimedToday ? streakDay % 7 : streakDay - 1)] ;
  const untilNext = daily?.next_claim_at && now ? Date.parse(daily.next_claim_at) - now : 0;
  const localProgress = (id: string, fallback: number) =>
    id === "favorite" ? favorites : id === "pair" ? app.pairs.length : id === "messages" || id === "first_message" ? app.messagesTotal
      : id === "home_screen" ? (homeStatus === "added" ? 1 : 0) : id === "notifications" ? (localDone.has(id) ? 1 : 0) : fallback;
  const tasks = (server?.tasks ?? [])
    .filter((task) => task.id !== "home_screen" || homeStatus !== "hidden")
    .map((task) => ({ ...task, progress: task.claimed ? task.goal : task.id === "invite" ? task.progress : Math.min(localProgress(task.id, task.progress), task.goal) }));
  const pending = { energy: 0, coins: 0 };
  tasks.filter((task) => !task.repeatable && !task.claimed).forEach((task) => { pending[task.currency] += task.reward; });
  if (daily && !claimedToday && rewards[streakDay - 1]) pending[rewards[streakDay - 1].currency] += rewards[streakDay - 1].amount;
  const referral = server?.referral;
  return (
    <section className="screen">
      <div className="title-row"><h1>Задания</h1></div>
      <div className="reward-summary">
        <span>Сейчас доступно<b><BoltIcon size={16} /> +{pending.energy}<CoinIcon size={16} /> +{pending.coins}</b></span>
      </div>
      <article className="daily">
        <h2><AppIcon id="gift" size={18} /> Ежедневный подарок</h2>
        <div className="daily-days">
          {rewards.map((reward, index) => {
            const day = index + 1;
            const done = day < streakDay || (day === streakDay && claimedToday);
            return (
              <span className={day === streakDay ? (claimedToday ? "active done" : "active") : done ? "done" : ""} key={day} aria-label={`День ${day}: ${rewardText(reward)}${done ? ", получено" : ""}`}>
                <CurrencyIcon currency={reward.currency} size={16} />
                <b>{reward.amount}</b>
                {done ? <AppIcon id="check" size={12} /> : <small>День {day}</small>}
              </span>
            );
          })}
        </div>
        <p className="daily-streak">Серия: {streak} {streak === 1 ? "день" : streak >= 2 && streak <= 4 ? "дня" : "дней"} подряд</p>
        <button onClick={onDaily} disabled={claimedToday || !daily}>
          {claimedToday ? <><AppIcon id="check" size={16} /> Получено сегодня</> : <>Получить +{rewards[streakDay - 1]?.amount ?? 5} {rewards[streakDay - 1] && <CurrencyIcon currency={rewards[streakDay - 1].currency} />}</>}
        </button>
        {claimedToday && nextReward && untilNext > 0 && (
          <p className="daily-note">Завтра: +{nextReward.amount} <CurrencyIcon currency={nextReward.currency} size={14} /> через {hoursMinutes(untilNext)}</p>
        )}
        <p className="daily-note">Пропуск дня обнуляет серию.</p>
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
                  <b className="reward">{task.rewards.map((reward) => <span key={reward.currency}><CurrencyIcon currency={reward.currency} size={14} /> +{reward.amount}</span>)}</b>
                  <button className="link-chip" onClick={() => copyReferral(referral?.link ?? "", onNotice)} aria-label="Копировать ссылку">
                    <AppIcon id="link" size={14} /> <span>{referral?.link ?? "Ссылка загружается"}</span>
                  </button>
                  <small>Приглашено: {referral?.invited ?? 0} · Активировали: {referral?.activated ?? 0} · Заработано: {referral?.earned_energy ?? 0} энергии, {referral?.earned ?? 0} монет</small>
                </div>
                <button onClick={() => shareReferral(referral?.link ?? "", onNotice)}>Поделиться</button>
              </article>
            );
          }
          const done = task.progress >= task.goal;
          const actionLabel = ACTION_LABEL[task.id];
          // Telegram-prompt tasks: the action comes first, the claim follows (channel: open, then verify).
          const needsAction = Boolean(actionLabel) && (task.id === "channel" || !done);
          return (
            <article key={task.id} style={stagger(index)}>
              <AppIcon id={TASK_ICONS[task.id] ?? "sparkle"} size={20} className="task-icon" />
              <div>
                <h2>{task.title}</h2>
                <p>{task.text}</p>
                <b className="reward">{task.rewards.map((reward) => <span key={reward.currency}><CurrencyIcon currency={reward.currency} size={14} /> +{reward.amount}</span>)}</b>
                {task.goal > 1 && (
                  <>
                    <small>Прогресс: {task.progress}/{task.goal}</small>
                    <progress value={task.progress} max={task.goal} />
                  </>
                )}
              </div>
              {task.claimed ? (
                <button disabled aria-label="Получено"><AppIcon id="check" size={16} /></button>
              ) : needsAction && !task.claimed ? (
                task.id === "channel" ? (
                  <div className="task-actions">
                    <button onClick={() => onAction(task.id)}>{actionLabel}</button>
                    <button onClick={() => onClaim(task.id)}>Проверить</button>
                  </div>
                ) : (
                  <button onClick={() => onAction(task.id)}>{actionLabel}</button>
                )
              ) : (
                <button disabled={!done} aria-label={done ? "Забрать награду" : "Не выполнено"} onClick={() => onClaim(task.id)}>
                  {done ? "Забрать" : "В процессе"}
                </button>
              )}
            </article>
          );
        })}
      </div>
    </section>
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
      <div className="title-row"><h1>Профиль</h1></div>
      <article className="profile-card">
        <div className="user-line">
          {user.photo_url ? <img src={user.photo_url} alt="" /> : <span>{name.slice(0, 1)}</span>}
          <div>
            <h2>{name}</h2>
            <p>@{user.username || "telegram_user"}</p>
          </div>
        </div>
        <div className="balance">
          <span><BoltIcon size={18} /> <b>{app.energy}</b> энергии</span>
          <span><CoinIcon size={18} /> <b>{app.coins}</b> монет</span>
          <button onClick={onShop}>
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
        <p>После первых 10 сообщений друга: тебе +30 энергии и +10 монет, ему +20 энергии</p>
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
    </section>
  );
}

function CharacterSheet({ character, unlocked, coins, config, paired, favorite, onConfig, onFavorite, onClose, onPair, onChat, onStart, onTelegram, onUnlock }: { character: Character; unlocked: number[]; coins: number; config: PairConfig; paired: boolean; favorite: boolean; onConfig: (value: PairConfig) => void; onFavorite: () => void; onClose: () => void; onPair: () => void; onChat: () => void; onStart: (story: Story) => void; onTelegram: (story: Story) => void; onUnlock: (index: number) => void }) {
  const storyList = stories[character.id] || [];
  const [peekId, setPeekId] = useState<string | null>(null);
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
            {(["top", "center", "bottom"] as const).map((pos, index) => unlocked.includes(index) ? (
              <div key={pos} className="photo-tile open"><img src={character.image} alt={`${character.name}, фото`} style={{ objectPosition: pos }} /></div>
            ) : (
              <button key={pos} className="photo-tile" aria-label={`Открыть фото за ${PHOTO_UNLOCK_COST} монет`} onClick={() => onUnlock(index)}>
                <img src={character.image} alt="" style={{ objectPosition: pos }} />
                <span><AppIcon id="lock" size={18} /><small className="unlock-price">{PHOTO_UNLOCK_COST} <CoinIcon size={13} /></small></span>
              </button>
            ))}
          </div>
          {coins < PHOTO_UNLOCK_COST && unlocked.length < 3 && <p className="hint">Фото открываются за монеты — пополнить можно в магазине</p>}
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
                  <button className="secondary" onClick={() => onTelegram(item)}>В Telegram</button>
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
              <span>Нужно подтвердить возраст</span>
            </button>
          </div>
          <h3>Стиль ответа</h3>
          <div className="style-grid">
            {responseStyles.map((style) => {
              const selected = config.style === style.id;
              return (
                <button key={style.id} className={selected ? "active" : ""} aria-pressed={selected} onClick={() => onConfig({ ...config, style: style.id })}>
                  <AppIcon id={style.icon} size={18} />
                  <span>{style.name}</span>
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

function ChatView({ character, story, chat, typing, message, energy, onMessage, onSubmit, onClose, onProfile, onEnergy, listRef }: { character: Character; story?: Story; chat?: ChatRecord; typing: boolean; message: string; energy: number; onMessage: (value: string) => void; onSubmit: (event: FormEvent) => void; onClose: () => void; onProfile: () => void; onEnergy: () => void; listRef: React.RefObject<HTMLDivElement | null> }) {
  const canSend = Math.floor(energy / ENERGY_PER_MESSAGE);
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
        {canSend <= 5 && canSend > 0 && <p className="limit-note">Энергии хватит на {canSend} сообщ.</p>}
        {canSend === 0 && (
          <button className="limit-card" onClick={onEnergy}>
            Энергия закончилась
            <small>Пополнить или обменять монеты</small>
          </button>
        )}
      </div>
      <form onSubmit={onSubmit}>
        <button type="button" className="chat-limit" aria-label={`Энергия: ${energy}. Сообщение стоит ${ENERGY_PER_MESSAGE}`} onClick={onEnergy}>
          <BoltIcon size={16} />
          {energy}
        </button>
        <input aria-label="Сообщение" value={message} disabled={typing} onChange={(event) => onMessage(event.target.value)} placeholder={typing ? `${character.name} печатает…` : "Сообщение"} />
        <button type="submit" className="send" aria-label="Отправить" disabled={!message.trim() || typing}><AppIcon id="send" size={20} /></button>
      </form>
    </section>
  );
}

function EnergySheet({ energy, coins, regenAt, now, onShop, onExchange, onClose }: { energy: number; coins: number; regenAt: number; now: number; onShop: () => void; onExchange: () => void; onClose: () => void }) {
  return (
    <div className="overlay sheet-overlay" role="dialog" aria-modal="true" aria-label="Энергия закончилась">
      <button className="overlay-dismiss" aria-label="Закрыть" onClick={onClose} />
      <section className="filter-sheet energy-sheet">
        <header>
          <div>
            <h2>Энергия закончилась</h2>
            <p>Сообщение стоит {ENERGY_PER_MESSAGE} энергии, сейчас у тебя {energy}</p>
          </div>
          <button className="icon-button" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
        </header>
        <div className="filter-body">
          <p className="regen-note">
            <BoltIcon size={16} />
            {regenAt && now ? `+1 через ${minutesUntil(regenAt, now)} мин` : "+1 скоро"} — бесплатно, пока энергии меньше 20
          </p>
          <p className="hint">Можно не ждать: пополни пакетом или обменяй монеты{coins > 0 ? ` (у тебя ${coins})` : ""}.</p>
        </div>
        <footer>
          <button className="secondary" onClick={onExchange}>Обменять монеты</button>
          <button className="primary" onClick={onShop}>Пополнить</button>
        </footer>
      </section>
    </div>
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
