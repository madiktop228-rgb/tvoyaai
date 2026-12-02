"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AppIcon, BoltIcon, CoinIcon } from "./icons";
import { type Story } from "./stories";
import { Character, CharacterCategory, Gender, TYPE_OPTIONS, characters } from "./characters";
import { COINS_TO_ENERGY, ENERGY_PER_MESSAGE, PHOTO_UNLOCK_COST, ShopCategory, VIDEO_GEN_COST, VIDEO_UNLOCK_COST, responseStyles, shopCategories } from "./product-data";
import { callApi, mediaUrl, normPhoto, normVideo } from "./lib/api";
import { CustomCharacter, CustomEntry, getCharacter, getHook, getStories, isCustomId, registerCustom } from "./lib/registry";
import type { AppState, ChatMap, ChatPhoto, ChatRecord, ChatVideo, Economy, Me, Message, PairConfig, PairMap, ReplyQuote, Reward, TelegramUser, TelegramWebApp } from "./lib/types";
import { excerpt, parseThoughts, parseUserPhoto, prepareImage, readMs, spokenText, splitParts, typingMs } from "./lib/chat";
import { Avatar, Balances, Photo, Pic, SectionHead } from "./components/common";
import { Creator } from "./components/Creator";
import { PhotoBubble, PhotoViewer, PlayGlyph, VideoBubble, VideoViewer } from "./components/ChatPhoto";
import { MessageMenu, type MenuTarget } from "./components/MessageMenu";
import { RewardBurst, mergeLines, type Burst, type Celebrate } from "./components/RewardBurst";
import { ShopSheet, type ShopTab } from "./components/ShopSheet";
import { TasksSheet, availableCount, copyReferral, type HomeStatus } from "./components/TasksSheet";

type Section = "feed" | "pairs" | "profile";
type Sheet = null | "shop" | "tasks";
type CategoryFilter = "all" | CharacterCategory;
/** Gender chips on the home grid. Data-driven: a chip only shows when some character matches. «other» is the legacy value for trans characters. */
type GenderChip = "female" | "male" | "trans";
const GENDER_CHIPS: { id: GenderChip; label: string; values: string[] }[] = [
  { id: "female", label: "Девушки", values: ["female"] },
  { id: "male", label: "Парни", values: ["male"] },
  { id: "trans", label: "Транс", values: ["trans", "other"] },
];

const STORE_KEY = "tvoyaaibot:product:v6";
const GUEST_NOTICE = "Откройте приложение в Telegram, чтобы начать общение";
const AGE_KEY = "tvoya:age_ok";
const CHAT_KEY = "tvoyaaibot:chats:v3";
const FAVORITE_KEY = "tvoyaaibot:favorites:v2";
const PIN_KEY = "tvoyaaibot:pins:v1";
const PHOTO_PRICE = 3;
const PAYER_ONLY = "Видео открываются после первой покупки";
const VIDEO_POLL_MS = 5000;
const VIDEO_POLL_LIMIT_MS = 3 * 60 * 1000;
type Attachment = { base64: string; mime: "image/jpeg"; url: string };
type Editing = { id: string; serverId?: number; last: boolean; original: string };
const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const defaultConfig = (): PairConfig => ({ scenario: 0, tone: "mature", model: "qwen", style: "standard" });
const initialState = (): AppState => ({
  pairs: [], configs: {}, settings: { initiative: true, photos: true, rpg: false, noHints: false },
  energy: 0, coins: 0, regenAt: 0, regenCap: 20, regenInterval: 1800, owned: [], claimed: [], adultConfirmed: false, messagesTotal: 0, photoUnlocks: {}, photosEnabled: false, payer: false, videosEnabled: false, server: null,
});
const regenAtOf = (regen: Economy["regen"]) => (regen.next_in_seconds > 0 ? Date.now() + regen.next_in_seconds * 1000 : 0);
/** Whole minutes (at least 1) until a timestamp. */
const minutesUntil = (at: number, now: number) => Math.max(1, Math.ceil((at - now) / 60000));
const dayOfYear = () => { const now = new Date(); return Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(now.getFullYear(), 0, 0)) / 86400000); };
const TYPE_PRIORITY = ["Доминантная", "Покорная", "Милфа", "Суккуб", "Страстная", "Яндере", "Кэтгёрл", "Гяру", "Вампир", "Эльф", "Onee-сан", "Фембой"];
const orderedTypes: string[] = [...TYPE_PRIORITY, ...TYPE_OPTIONS.filter((type) => !TYPE_PRIORITY.includes(type))];
const popularTop = [...characters].sort((a, b) => b.chats - a.chats).slice(0, 5);
const featuredList = (() => { const shift = dayOfYear() % popularTop.length; return [...popularTop.slice(shift), ...popularTop.slice(0, shift)]; })();
const fmt = (value: number) => value >= 1000 ? `${(value / 1000).toFixed(1)}K` : `${value}`;
const isCustom = (character: Character): character is CustomCharacter => "custom" in character;
/** Story chosen in a pair config. Old localStorage pairs only have a scenario index, so fall back to it. */
const storyOf = (character: Character, config?: Pick<PairConfig, "scenario" | "storyId">): Story | undefined => {
  const list = getStories(character.id);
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
    const chatStories = getStories(character.id).filter((item) => item.mode === "chat");
    return { character, story: chatStories[(day + index) % chatStories.length], minutes };
  }).filter((item) => item.story);
};
const lastLine = (chat?: ChatRecord) => { const last = chat?.messages.at(-1); return last ? (last.content || (last.photo ? "Фото" : last.video ? "Видео" : "")) : ""; };

/** Render *действия* from the model as italics; everything else stays plain text. */
function renderMessage(text: string) {
  return text.split(/(\*[^*\n]{1,400}\*)/g).map((part, index) =>
    part.length > 2 && part.startsWith("*") && part.endsWith("*") ? <em key={index}>{part.slice(1, -1)}</em> : part,
  );
}

/** Her text with ((inner thoughts)) as a separate muted block; raw parentheses never show. */
function MessageText({ text }: { text: string }) {
  return <>{parseThoughts(text).map((block, index) => block.kind === "thought"
    ? <span key={index} className="thought"><span className="thought-label">думает</span>{block.text}</span>
    : <span key={index}>{renderMessage(block.text)}</span>)}</>;
}

/**
 * Message bubble gestures (Telegram-like): tap = actions menu, double tap = reply, long press / right click = menu,
 * swipe left = reply. Links and buttons inside the bubble keep their own behaviour.
 */
function Bubble({ className, mid, onMenu, onReply, children }: { className: string; mid: string; onMenu: (element: HTMLElement) => void; onReply: () => void; children: React.ReactNode }) {
  const node = useRef<HTMLDivElement>(null);
  const press = useRef(0);
  const single = useRef(0);
  const lastTap = useRef(0);
  const gesture = useRef({ x: 0, y: 0, active: false, moved: false, held: false, swiped: false, armed: false });
  const haptic = () => window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light");
  const reset = () => { window.clearTimeout(press.current); gesture.current.active = false; if (node.current) { node.current.style.transition = "transform 180ms var(--ease-out)"; node.current.style.transform = ""; } };
  useEffect(() => () => { window.clearTimeout(press.current); window.clearTimeout(single.current); }, []);
  const open = () => { if (node.current) onMenu(node.current); };
  return (
    <div
      ref={node}
      data-mid={mid}
      className={className}
      onPointerDown={(event) => {
        if (event.button !== 0 || (event.target as HTMLElement).closest("a, button, input, textarea")) return;
        const g = gesture.current;
        Object.assign(g, { x: event.clientX, y: event.clientY, active: true, moved: false, held: false, swiped: false, armed: false });
        if (node.current) node.current.style.transition = "none";
        window.clearTimeout(press.current);
        press.current = window.setTimeout(() => { if (g.active && !g.moved) { g.held = true; haptic(); open(); } }, 450);
      }}
      onPointerMove={(event) => {
        const g = gesture.current;
        if (!g.active) return;
        const dx = event.clientX - g.x;
        const dy = event.clientY - g.y;
        if (Math.hypot(dx, dy) > 10) { g.moved = true; window.clearTimeout(press.current); }
        if (event.pointerType === "mouse" || !node.current) return;
        if (!g.swiped && dx < -12 && Math.abs(dx) > Math.abs(dy) * 1.5) g.swiped = true;
        if (g.swiped) {
          const pull = Math.max(-72, dx);
          node.current.style.transform = `translateX(${pull}px)`;
          const armed = pull <= -56;
          if (armed && !g.armed) haptic();
          g.armed = armed;
        }
      }}
      onPointerUp={(event) => {
        const g = gesture.current;
        if (!g.active) return;
        const { moved, held, armed, swiped } = g;
        reset();
        if (held) return;
        if (swiped) { if (armed) onReply(); return; }
        if (moved || (event.target as HTMLElement).closest("a, button, input, textarea")) return;
        const now = Date.now();
        if (now - lastTap.current < 300) {
          lastTap.current = 0;
          window.clearTimeout(single.current);
          haptic();
          onReply();
          return;
        }
        lastTap.current = now;
        window.clearTimeout(single.current);
        single.current = window.setTimeout(open, 260);
      }}
      onPointerCancel={reset}
      onContextMenu={(event) => { event.preventDefault(); window.clearTimeout(press.current); window.clearTimeout(single.current); gesture.current.active = false; open(); }}
    >{children}</div>
  );
}

export default function Home() {
  const [section, setSection] = useState<Section>("feed");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [creatorOpen, setCreatorOpen] = useState(false);
  const [customChars, setCustomChars] = useState<CustomCharacter[]>([]);
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [sort, setSort] = useState<"popular" | "new">("popular");
  const [query, setQuery] = useState("");
  const [genderChip, setGenderChip] = useState<GenderChip | null>(null);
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
  /** Request in flight (read pause + waiting for the model): the input is locked. */
  const [busy, setBusy] = useState(false);
  /** Her reply being revealed part by part. */
  const [reveal, setReveal] = useState<{ characterId: string; id: string; shown: number } | null>(null);
  const [replyTo, setReplyTo] = useState<ReplyQuote | null>(null);
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [attach, setAttach] = useState<Attachment | null>(null);
  /** One pinned message per chat: characterId → local message id. */
  const [pins, setPins] = useState<Record<string, string>>({});
  const turn = useRef<{ token: number; photo: { characterId: string; storyId?: string; msg: Message } | null }>({ token: 0, photo: null });
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);
  const [viewer, setViewer] = useState<ChatPhoto | null>(null);
  const [videoViewer, setVideoViewer] = useState<ChatVideo | null>(null);
  /** Character whose on-demand video is being made (the server works 1–2 min; the client polls video/list). */
  const [videoJob, setVideoJob] = useState<string | null>(null);
  const [videoOffer, setVideoOffer] = useState<string | null>(null);
  const [shopFilter, setShopFilter] = useState<Set<ShopCategory>>(new Set(shopCategories.map((item) => item.id)));
  const [shopTab, setShopTab] = useState<ShopTab>("packs");
  const botUsername = useRef("VelvetRusBot");
  const [selectedPack, setSelectedPack] = useState("pack_romance");
  const [paying, setPaying] = useState(false);
  const [energyOut, setEnergyOut] = useState(false);
  const [homeStatus, setHomeStatus] = useState<HomeStatus>("hidden");
  const [localDone, setLocalDone] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(0);
  const [notice, setNotice] = useState("");
  const [hydrated, setHydrated] = useState(false);
  /** «Открыть чат» on her pinned card in the bot opens the Mini App at ?chat=<id>&story=<id>: go straight into that chat. */
  const [pendingChat, setPendingChat] = useState<{ id: string; story?: string } | null>(null);
  const [user, setUser] = useState<TelegramUser>({ first_name: "Гость" });
  const [guest, setGuest] = useState(false);
  const [adultOpen, setAdultOpen] = useState(false);
  const [ageState, setAgeState] = useState<"pending" | "ask" | "denied" | "ok">("pending");
  const listRef = useRef<HTMLDivElement>(null);

  const active = activeId ? getCharacter(activeId) : undefined;
  const detail = detailId ? getCharacter(detailId) : undefined;
  const [galleries, setGalleries] = useState<Record<string, ChatPhoto[]>>({});
  const activeChat = activeId ? chats[activeId] : undefined;
  const lowEnergy = app.energy < ENERGY_PER_MESSAGE;
  const available = availableCount({ app, favorites: favorites.size, homeStatus, localDone });

  const [burst, setBurst] = useState<Burst | null>(null);
  const balanceRef = useRef({ energy: app.energy, coins: app.coins });
  balanceRef.current = { energy: app.energy, coins: app.coins }; // value of the last render = balance before this reward lands
  const burstSeq = useRef(0);
  /** Reward overlay: `celebrate({ amount, currency, from? })`, or an array for one merged burst. Call right after applyEconomy. */
  const celebrate = useCallback<Celebrate>((input) => {
    const list = Array.isArray(input) ? input : [input];
    const lines = mergeLines(list);
    if (!lines.length) return;
    const from = list.find((item) => item.from)?.from ?? null;
    setBurst((current) => ({ id: ++burstSeq.current, lines: current ? mergeLines([...current.lines, ...lines]) : lines, from, before: current ? current.before : { ...balanceRef.current } }));
  }, []);
  const applyEconomy = useCallback((economy: Partial<Economy>) => {
    if (typeof economy.energy !== "number" || typeof economy.coins !== "number" || !economy.regen) return;
    const { energy, coins, regen } = economy as Economy;
    setApp((current) => ({ ...current, energy, coins, regenAt: regenAtOf(regen), regenCap: regen.cap, regenInterval: regen.interval_seconds }));
  }, []);
  const applyCoins = useCallback((coins: number) => setApp((current) => ({ ...current, coins })), []);
  const applyMe = useCallback((me: Me) => {
    applyEconomy(me);
    setApp((current) => ({
      ...current, settings: me.settings ? { ...current.settings, initiative: me.settings.initiative } : current.settings,
      owned: me.owned, adultConfirmed: me.adult_confirmed, claimed: me.claimed_tasks, messagesTotal: me.messages_total,
      photoUnlocks: me.photo_unlocks, photosEnabled: Boolean(me.photos_enabled),
      payer: Boolean(me.payer), videosEnabled: Boolean(me.videos_enabled), server: { daily: me.daily, tasks: me.tasks, referral: me.referral },
    }));
  }, [applyEconomy]);
  const refreshMe = useCallback(async () => {
    const result = await callApi<Me>("me");
    if (result.ok) { applyMe(result.data); if (result.data.bot_username) botUsername.current = result.data.bot_username; }
    return result.ok ? result.data : null;
  }, [applyMe]);
  const loadCustom = useCallback(async () => {
    const result = await callApi<{ characters?: CustomEntry[] }>("creator/list");
    if (result.ok && Array.isArray(result.data.characters)) setCustomChars(result.data.characters.map(registerCustom));
  }, []);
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
      // Bot buttons open «?tab=shop» / «?tab=exchange» (or startapp=shop) straight on the shop sheet.
      try {
        const wanted = new URLSearchParams(window.location.search).get("tab") || webApp?.initDataUnsafe?.start_param;
        const params = new URLSearchParams(window.location.search);
        const chatId = params.get("chat");
        if (chatId) setPendingChat({ id: chatId, story: params.get("story") || undefined });
        if (wanted === "shop" || wanted === "exchange") { setShopTab(wanted === "exchange" ? "exchange" : "packs"); setSheet("shop"); }
        else if (wanted === "tasks") setSheet("tasks");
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
        void loadCustom();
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
      // Characters can be removed from the roster: drop stale ids so old pairs/chats/favorites never crash the UI. Own characters (u_…) stay.
      const known = (id: unknown): id is string => typeof id === "string" && (characters.some((item) => item.id === id) || isCustomId(id));
      const configs = Object.fromEntries(Object.entries(stored?.configs || {}).filter(([id]) => known(id))) as PairMap;
      const chatsKnown = Object.fromEntries(Object.entries(storedChats || {}).filter(([id, chat]) => known(id) && chat && known(chat.characterId) && Array.isArray(chat.messages)).map(([id, chat]) => [id, chat.storyId && !isCustomId(id) && !getStories(id).some((s) => s.id === chat.storyId) ? { ...chat, storyId: undefined } : chat])) as ChatMap;
      if (stored) setApp((current) => ({ ...current, pairs: (stored.pairs || []).filter(known), configs, settings: { ...current.settings, ...stored.settings } }));
      setChats(chatsKnown); setFavorites(new Set((Array.isArray(storedFavorites) ? storedFavorites : []).filter(known)));
    } catch { /* Device-local data can safely reset. */ }
    try { const storedPins = JSON.parse(localStorage.getItem(PIN_KEY) || "{}"); if (storedPins && typeof storedPins === "object") setPins(storedPins as Record<string, string>); } catch { /* pins are optional */ }
    try { setAgeState(localStorage.getItem(AGE_KEY) === "1" ? "ok" : "ask"); } catch { setAgeState("ask"); }
    setHydrated(true);
    return () => { cancelled = true; webApp?.offEvent?.("safeAreaChanged", applySafeArea); webApp?.offEvent?.("contentSafeAreaChanged", applySafeArea); webApp?.offEvent?.("homeScreenAdded", onHomeAdded); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (hydrated) localStorage.setItem(STORE_KEY, JSON.stringify({ pairs: app.pairs, configs: app.configs, settings: app.settings })); }, [app.pairs, app.configs, app.settings, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(CHAT_KEY, JSON.stringify(chats)); }, [chats, hydrated]);
  useEffect(() => { if (hydrated) localStorage.setItem(PIN_KEY, JSON.stringify(pins)); }, [pins, hydrated]);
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
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" }); }, [activeChat?.messages.length, typing, reveal?.shown]);
  useEffect(() => { document.body.style.overflow = detailId || activeId || filterOpen || energyOut || sheet || creatorOpen || viewer ? "hidden" : ""; return () => { document.body.style.overflow = ""; }; }, [detailId, activeId, filterOpen, energyOut, sheet, creatorOpen, viewer]);

  const filtered = useMemo(() => [...customChars, ...characters].filter((character) => {
    const text = `${character.name} ${character.subtitle} ${character.types.join(" ")} ${character.traits.join(" ")}`.toLowerCase();
    return (category === "all" || character.category === category) && selectedGenders.has(character.gender)
      && (!genderChip || GENDER_CHIPS.find((chip) => chip.id === genderChip)!.values.includes(String(character.gender)))
      && (!selectedTypes.size || [...selectedTypes].some((type) => character.types.includes(type)))
      && (!query.trim() || text.includes(query.trim().toLowerCase()));
  }).sort((a, b) => Number(isCustom(b)) - Number(isCustom(a)) || (sort === "popular" ? b.chats - a.chats : b.created - a.created)), [category, query, genderChip, selectedGenders, selectedTypes, sort, customChars]);
  const genderChips = useMemo(() => GENDER_CHIPS.filter((chip) => [...customChars, ...characters].some((character) => chip.values.includes(String(character.gender)))), [customChars]);

  const chatList = useMemo(() => Object.values(chats).filter((chat) => chat.messages.length).sort((a, b) => b.updatedAt - a.updatedAt), [chats]);
  useEffect(() => {
    if (!pendingChat || !hydrated || guest) return;
    const character = getCharacter(pendingChat.id);
    if (!character) return; // a user-created heroine appears once loadCustom() finishes; this effect re-runs then
    setPendingChat(null);
    const stories = getStories(character.id);
    const story = stories.find((item) => item.id === pendingChat.story);
    void enterChat(character, { ...(app.configs[character.id] || defaultConfig()), ...(story ? { storyId: story.id, scenario: Math.max(0, stories.indexOf(story)) } : {}) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingChat, hydrated, guest, customChars]);

  const openDetail = (character: Character) => { setDetailId(character.id); setDraftConfig(app.configs[character.id] || defaultConfig()); };
  const go = (next: Section) => { setSection(next); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const goShop = (tab: ShopTab = "packs") => { setShopTab(tab); setDetailId(null); setActiveId(null); setEnergyOut(false); setSheet("shop"); };
  const toast = (text: string) => { setNotice(text); window.setTimeout(() => setNotice(""), 3500); };
  const toggleFavorite = (id: string) => setFavorites((value) => { const next = new Set(value); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const openCreator = () => { if (requireTelegram()) setCreatorOpen(true); };

  function addPair(character: Character, cfg: PairConfig = draftConfig): boolean {
    setApp((current) => ({ ...current, pairs: current.pairs.includes(character.id) ? current.pairs : [...current.pairs, character.id], configs: { ...current.configs, [character.id]: cfg } }));
    window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
    toast(`${character.name} добавлена в пары`);
    return true;
  }

  const pushMessages = (characterId: string, storyId: string | undefined, ...added: Message[]) =>
    setChats((current) => ({ ...current, [characterId]: { characterId, storyId: storyId ?? current[characterId]?.storyId, updatedAt: Date.now(), messages: [...(current[characterId]?.messages || []), ...added] } }));
  const patchMessage = (characterId: string, messageId: string, patch: Partial<Message>) =>
    setChats((current) => {
      const chat = current[characterId];
      return chat ? { ...current, [characterId]: { ...chat, messages: chat.messages.map((item) => (item.id === messageId ? { ...item, ...patch } : item)) } } : current;
    });
  const photoMessage = (photo: ChatPhoto): Message => { const normal = normPhoto(photo); return { id: uid(), role: "assistant", content: normal.caption ?? "", createdAt: Date.now(), photo: normal }; };
  const videoMessage = (video: ChatVideo): Message => { const normal = normVideo(video); return { id: uid(), role: "assistant", content: normal.caption ?? "", createdAt: Date.now(), video: normal }; };
  /** Gallery slide for one of her clips: the poster stands in for the photo. */
  const videoSlide = (video: ChatVideo): ChatPhoto => { const normal = normVideo(video); return { id: normal.id, url: normal.poster, locked: normal.locked, price: normal.price, caption: normal.caption, video: normal }; };

  /** Bought or generated clips: refresh locked video bubbles of this chat. */
  async function syncVideos(characterId: string, messages: Message[]) {
    if (guest || !messages.some((item) => item.video?.locked)) return;
    const result = await callApi<{ videos?: ChatVideo[] }>("video/list", { characterId });
    const open = new Map((result.ok ? result.data.videos || [] : []).filter((item) => !item.locked).map((item) => [item.id, normVideo(item)]));
    if (!open.size) return;
    setChats((current) => {
      const chat = current[characterId];
      return chat ? { ...current, [characterId]: { ...chat, messages: chat.messages.map((item) => (item.video && open.has(item.video.id) ? { ...item, video: open.get(item.video.id) } : item)) } } : current;
    });
  }

  /** The server knows which photos are already open: refresh locked bubbles of this chat. */
  async function syncPhotos(characterId: string, storyId: string | undefined, messages: Message[]) {
    if (!storyId || guest || !messages.some((item) => item.photo?.locked)) return;
    const result = await callApi<{ photos?: ChatPhoto[] }>("photo/list", { characterId, storyId });
    const open = new Map((result.ok ? result.data.photos || [] : []).filter((item) => !item.locked).map((item) => [item.id, normPhoto(item)]));
    if (!open.size) return;
    setChats((current) => {
      const chat = current[characterId];
      return chat ? { ...current, [characterId]: { ...chat, messages: chat.messages.map((item) => (item.photo && open.has(item.photo.id) ? { ...item, photo: open.get(item.photo.id) } : item)) } } : current;
    });
  }

  async function enterChat(character: Character, cfg?: PairConfig) {
    if (!requireTelegram() || !addPair(character, cfg)) return;
    const picked = cfg ?? draftConfig;
    const story = storyOf(character, picked);
    setDetailId(null); setActiveId(character.id);
    const existing = chats[character.id];
    if (existing?.messages.length && (!picked.storyId || !story || existing.storyId === story.id)) { void syncPhotos(character.id, existing.storyId, existing.messages); void syncVideos(character.id, existing.messages); return; }
    // Server-side in-character opener for the chosen story; fall back to the bundled text.
    const result = await callApi<{ opener?: string; photo?: ChatPhoto | null }>("opener", { characterId: character.id, storyId: story?.id });
    const content = result.ok && result.data.opener ? result.data.opener : story?.opener ?? character.opening;
    const opener: Message = { id: uid(), role: "assistant", content, createdAt: Date.now() };
    const extra = result.ok && result.data.photo ? [photoMessage(result.data.photo)] : [];
    // A different story on an existing chat continues it: she just writes again.
    setChats((current) => ({ ...current, [character.id]: { characterId: character.id, storyId: story?.id, updatedAt: Date.now(), messages: [...(current[character.id]?.messages || []), opener, ...extra] } }));
  }

  /** Show whatever is still queued right away (new message from the user, leaving the chat, rewind). */
  function flushReveal() {
    turn.current.token += 1;
    const pending = turn.current.photo;
    turn.current.photo = null;
    setReveal(null); setTyping(false);
    if (pending) pushMessages(pending.characterId, pending.storyId, pending.msg);
  }

  /** One model turn: read pause → typing bubble (the API call runs meanwhile) → parts revealed one by one. */
  async function ask(character: Character, history: Message[], extra: { reply?: ReplyQuote | null; reactions?: { emoji: string; text_excerpt: string }[]; regenerate?: boolean; photo?: { base64: string; mime: string; caption: string }; undo: (code?: string) => void }) {
    flushReveal();
    const token = turn.current.token;
    const last = history[history.length - 1];
    setBusy(true);
    const config = app.configs[character.id] || defaultConfig();
    const story = storyOf(character, config);
    const call = callApi<{ reply?: string; photo?: ChatPhoto | null; video?: ChatVideo | null; video_offer?: boolean; user_message_id?: number; assistant_message_id?: number; user_text?: string } & Partial<Economy>>(extra.photo ? "chat/photo" : "chat", {
      characterId: character.id, modelId: config.model, tone: config.tone, style: config.style,
      storyId: story?.id, scenario: character.scenario,
      messages: (extra.photo ? history.slice(0, -1) : history).filter((item) => item.content.trim()).map(({ role, content }) => ({ role, content })),
      ...(extra.photo ? { image: extra.photo.base64, mime: extra.photo.mime, caption: extra.photo.caption } : {}),
      ...(extra.reply ? { reply_to: { role: extra.reply.role, text_excerpt: excerpt(extra.reply.text) } } : {}),
      ...(extra.reactions?.length ? { reactions: extra.reactions } : {}),
      ...(extra.regenerate ? { regenerate: true } : {}),
    });
    await new Promise((resolve) => window.setTimeout(resolve, readMs()));
    setTyping(true);
    const started = Date.now();
    const result = await call;
    if (!(result.ok && result.data.reply)) {
      // Nothing was charged: put everything back so the user can retry.
      setTyping(false); setBusy(false);
      const code = result.data.code;
      extra.undo(code);
      if (code === "energy") {
        applyEconomy(result.data);
        const teaser = (result.data as { teaser?: ChatPhoto | null }).teaser;
        if (teaser && active) pushMessages(active.id, activeChat?.storyId, photoMessage(teaser));
        setEnergyOut(true);
      }
      else if (code === "coins") { toast("Не хватает монет — загляни в пакеты"); goShop("packs"); }
      else if (code === "adult_required") setAdultOpen(true);
      else toast(result.data.error || "Не удалось получить ответ");
      return;
    }
    const answer: Message = { id: uid(), role: "assistant", content: result.data.reply, createdAt: Date.now(), serverId: result.data.assistant_message_id };
    const parts = splitParts(answer.content, story?.mode);
    const media = result.data.photo ? photoMessage(result.data.photo) : result.data.video ? videoMessage(result.data.video) : null;
    turn.current.photo = media ? { characterId: character.id, storyId: story?.id, msg: media } : null;
    setVideoOffer(result.data.video_offer ? character.id : null);
    setChats((current) => {
      const chat = current[character.id];
      const base = (chat?.messages || history).map((item) =>
        item.id === last.id ? { ...item, serverId: result.data.user_message_id ?? item.serverId, ...(result.data.user_text ? { content: result.data.user_text } : {}) }
          : item.role === "assistant" && item.reactions?.length ? { ...item, reactionsSent: item.reactions } : item);
      return { ...current, [character.id]: { characterId: character.id, storyId: chat?.storyId, updatedAt: Date.now(), messages: [...base, answer] } };
    });
    setReveal({ characterId: character.id, id: answer.id, shown: 0 });
    applyEconomy(result.data);
    setApp((current) => ({ ...current, messagesTotal: current.messagesTotal + 1 }));
    if (typeof result.data.energy === "number" && result.data.energy < ENERGY_PER_MESSAGE) setEnergyOut(true);
    setBusy(false);
    for (let index = 0; index < parts.length; index += 1) {
      const wait = typingMs(parts[index]) - (index === 0 ? Date.now() - started : 0);
      if (wait > 0) await new Promise((resolve) => window.setTimeout(resolve, wait));
      if (turn.current.token !== token) return; // flushed meanwhile
      setReveal({ characterId: character.id, id: answer.id, shown: index + 1 });
      setTyping(index < parts.length - 1);
    }
    flushReveal();
  }

  /** Out of energy: she «sends» her next photo locked (server throttles to once per 20 min), then the energy sheet. */
  async function energyOutTeaser() {
    setEnergyOut(true);
    if (!active || !activeChat?.storyId) return;
    const result = await callApi<{ photo?: ChatPhoto | null }>("photo/teaser", { characterId: active.id, storyId: activeChat.storyId });
    if (result.ok && result.data.photo) pushMessages(active.id, activeChat.storyId, photoMessage(result.data.photo));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const photo = attach;
    const text = message.trim();
    if (!active || busy || (!text && !photo)) return;
    if (!requireTelegram()) return;
    if (lowEnergy) { void energyOutTeaser(); return; }
    if (editing) { await saveEdit(text); return; }
    if (photo && app.coins < PHOTO_PRICE) { toast("Не хватает монет — загляни в пакеты"); goShop("packs"); return; }
    flushReveal();
    const reply = replyTo;
    const mine: Message = { id: uid(), role: "user", content: photo ? `[фото]${text ? `\n${text}` : ""}` : text, createdAt: Date.now(), ...(reply ? { replyTo: reply } : {}) };
    const previous = activeChat?.messages || [];
    // Reactions placed since the last send go to the model as a hint.
    const reactions = previous.flatMap((item) => item.role === "assistant" ? (item.reactions || []).filter((emoji) => !(item.reactionsSent || []).includes(emoji)).map((emoji) => ({ emoji, text_excerpt: excerpt(spokenText(item.content)) })) : []).slice(-5);
    const history = [...previous, mine];
    setChats((current) => ({ ...current, [active.id]: { characterId: active.id, storyId: current[active.id]?.storyId, messages: [...(current[active.id]?.messages || previous), mine], updatedAt: Date.now() } }));
    setMessage(""); setReplyTo(null); setAttach(null);
    let restored = false;
    await ask(active, history, {
      reply, reactions,
      ...(photo ? { photo: { base64: photo.base64, mime: photo.mime, caption: text } } : {}),
      undo: (code) => {
        setChats((current) => ({ ...current, [active.id]: { ...(current[active.id] || { characterId: active.id }), updatedAt: Date.now(), messages: (current[active.id]?.messages || []).filter((item) => item.id !== mine.id) } }));
        setMessage(text); setReplyTo(reply);
        // A refused photo is gone for good; any other failure keeps it attached so the user can retry.
        if (photo && !["minor", "third_party", "illegal", "unreadable"].includes(code || "")) { setAttach(photo); restored = true; }
      },
    });
    if (photo && !restored) URL.revokeObjectURL(photo.url);
  }

  async function pickPhoto(file: File) {
    if (!requireTelegram()) return;
    try {
      const prepared = await prepareImage(file);
      setAttach((current) => { if (current) URL.revokeObjectURL(current.url); return { base64: prepared.base64, mime: prepared.mime, url: URL.createObjectURL(prepared.blob) }; });
      setEditing(null);
    } catch { toast("Не получилось открыть фото, попробуй другое"); }
  }
  function clearAttach() { setAttach((current) => { if (current) URL.revokeObjectURL(current.url); return null; }); }

  function startEdit(messageId: string) {
    const item = activeChat?.messages.find((entry) => entry.id === messageId);
    if (!item || item.role !== "user" || busy) return;
    flushReveal();
    clearAttach(); setReplyTo(null);
    setEditing({ id: item.id, serverId: item.serverId, last: false, original: item.content });
    setMessage(item.content);
    window.setTimeout(() => document.querySelector<HTMLInputElement>(".composer input")?.focus(), 0);
  }
  function cancelEdit() { setEditing(null); setMessage(""); }

  /** Save an edited user message: the last one is resent (she answers again), an older one is only rewritten. */
  async function saveEdit(text: string) {
    if (!active || !activeChat || !editing) return;
    const edit = editing;
    const all = activeChat.messages;
    const at = all.findIndex((item) => item.id === edit.id);
    if (at < 0 || !text || text === edit.original.trim()) { cancelEdit(); return; }
    const owner = active.id;
    let lastUser = -1;
    for (let index = all.length - 1; index >= 0; index -= 1) if (all[index].role === "user") { lastUser = index; break; }
    if (at !== lastUser) {
      patchMessage(owner, edit.id, { content: text, edited: true });
      cancelEdit();
      if (edit.serverId && !guest) void callApi("chat/edit", { characterId: owner, messageId: edit.serverId, text });
      return;
    }
    flushReveal();
    // Message ids grow monotonically, so «everything after id-1» removes this message and her reply.
    if (!guest && edit.serverId) {
      const result = await callApi("chat/rewind", { characterId: owner, messageId: Math.max(0, edit.serverId - 1) });
      if (!result.ok) { toast("Не удалось изменить. Попробуйте ещё раз"); return; }
    }
    const original = all[at];
    const removed = all.slice(at);
    const mine: Message = { id: uid(), role: "user", content: text, createdAt: Date.now(), ...(original.replyTo ? { replyTo: original.replyTo } : {}) };
    const history = [...all.slice(0, at), mine];
    setChats((current) => ({ ...current, [owner]: { ...(current[owner] || { characterId: owner }), updatedAt: Date.now(), messages: history } }));
    setEditing(null); setMessage("");
    await ask(active, history, {
      reply: original.replyTo,
      undo: () => {
        setChats((current) => ({ ...current, [owner]: { ...(current[owner] || { characterId: owner }), messages: [...history.slice(0, at), ...removed] } }));
        setEditing(edit); setMessage(text);
      },
    });
  }

  /** «Удалить»: one message, locally and on the server (messages without a server id are local only). */
  async function deleteMessage(messageId: string) {
    if (!active || !activeChat) return;
    if (busy) { toast("Подожди ответ"); return; }
    const item = activeChat.messages.find((entry) => entry.id === messageId);
    if (!item) return;
    flushReveal();
    if (item.serverId && !guest) {
      const result = await callApi("chat/delete", { characterId: active.id, messageId: item.serverId });
      if (!result.ok) { toast("Не удалось удалить. Попробуйте ещё раз"); return; }
    }
    const owner = active.id;
    setChats((current) => {
      const chat = current[owner];
      return chat ? { ...current, [owner]: { ...chat, updatedAt: Date.now(), messages: chat.messages.filter((entry) => entry.id !== messageId) } } : current;
    });
    if (editing?.id === messageId) cancelEdit();
    toast("Сообщение удалено");
  }

  const togglePin = (messageId: string) => {
    if (!active) return;
    const owner = active.id;
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light");
    setPins((current) => {
      if (current[owner] === messageId) { const next = { ...current }; delete next[owner]; return next; }
      return { ...current, [owner]: messageId };
    });
  };
  const unpin = () => { if (active) setPins((current) => { const next = { ...current }; delete next[active.id]; return next; }); };

  function replyTarget(item: Message, part: string) {
    const photo = parseUserPhoto(item.content);
    const text = photo ? (photo.caption || (photo.description ? `Фото: ${photo.description}` : "Фото")) : item.role === "assistant" ? spokenText(part) || part : part;
    setReplyTo({ role: item.role, text });
    if (editing) { setEditing(null); setMessage(""); }
    document.querySelector<HTMLInputElement>(".composer input")?.focus();
  }

  /** «Другой ответ»: drop her last reply and ask again for the same user message (costs energy like a normal send). */
  async function regenerate() {
    if (!active || !activeChat || busy || !requireTelegram()) return;
    if (lowEnergy) { setEnergyOut(true); return; }
    const all = activeChat.messages;
    let at = -1;
    for (let index = all.length - 1; index >= 0; index -= 1) if (all[index].role === "user") { at = index; break; }
    if (at < 0 || at === all.length - 1) return;
    const history = all.slice(0, at + 1);
    const removed = all.slice(at + 1);
    flushReveal();
    const owner = active.id;
    setChats((current) => ({ ...current, [owner]: { ...(current[owner] || { characterId: owner }), updatedAt: Date.now(), messages: history } }));
    await ask(active, history, {
      regenerate: true, reply: history[history.length - 1].replyTo,
      undo: () => setChats((current) => ({ ...current, [owner]: { ...(current[owner] || { characterId: owner }), messages: [...(current[owner]?.messages || history), ...removed] } })),
    });
  }

  /** «Вернуться сюда»: forget everything after her message, locally and on the server (free). */
  async function rewind(messageId: string) {
    if (!active || !activeChat || busy) return;
    const all = activeChat.messages;
    const at = all.findIndex((item) => item.id === messageId);
    if (at < 0) return;
    flushReveal();
    let serverId: number | undefined;
    for (let index = at; index >= 0 && serverId === undefined; index -= 1) serverId = all[index].serverId;
    // Chats from before server ids existed: only touch the server when no earlier user turn could be lost.
    const legacy = serverId === undefined && all.slice(0, at + 1).some((item) => item.role === "user");
    if (!guest && !legacy) {
      const result = await callApi("chat/rewind", { characterId: active.id, messageId: serverId ?? 0 });
      if (!result.ok) { toast("Не удалось вернуться. Попробуйте ещё раз"); return; }
    }
    const owner = active.id;
    setChats((current) => {
      const chat = current[owner];
      return chat ? { ...current, [owner]: { ...chat, updatedAt: Date.now(), messages: chat.messages.slice(0, chat.messages.findIndex((item) => item.id === messageId) + 1) } } : current;
    });
    setReplyTo(null);
    toast("Вернулись к этому сообщению");
  }

  function react(messageId: string, emoji: string) {
    if (!active) return;
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light");
    const owner = active.id;
    setChats((current) => {
      const chat = current[owner];
      if (!chat) return current;
      return { ...current, [owner]: { ...chat, messages: chat.messages.map((item) => {
        if (item.id !== messageId) return item;
        const has = (item.reactions || []).includes(emoji);
        return { ...item, reactions: has ? (item.reactions || []).filter((value) => value !== emoji) : [...(item.reactions || []), emoji], reactionsSent: (item.reactionsSent || []).filter((value) => value !== emoji) };
      }) } };
    });
    setMenu((current) => current && current.messageId === messageId ? { ...current, reactions: current.reactions.includes(emoji) ? current.reactions.filter((value) => value !== emoji) : [...current.reactions, emoji] } : current);
  }

  function openMenu(item: Message, part: string, element: HTMLElement) {
    const rect = element.getBoundingClientRect();
    const texts = item.role === "assistant" ? spokenText(part) : part;
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.("light");
    const msgs = activeChat?.messages || [];
    const lastText = [...msgs].reverse().find((entry) => !entry.photo);
    const hers = item.role === "assistant";
    setMenu({
      messageId: item.id, text: texts || part, mine: !hers, reactions: item.reactions || [],
      last: !busy && hers && lastText?.id === item.id && msgs.some((entry) => entry.role === "user"),
      canRewind: !busy && hers && lastText?.id !== item.id,
      canEdit: !busy && !hers && !parseUserPhoto(item.content),
      pinned: !!active && pins[active.id] === item.id,
      rect: { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
      className: element.className, html: element.innerHTML,
    });
  }

  async function copyText(text: string) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const area = document.createElement("textarea");
      area.value = text; area.style.position = "fixed"; area.style.opacity = "0";
      document.body.appendChild(area); area.select();
      try { document.execCommand("copy"); } catch { /* clipboard unavailable */ }
      area.remove();
    }
    toast("Скопировано");
  }

  /** Locked photo bubble: pay once, then the blur comes off. */
  /** Profile carousel: 2–3 free photos + locked ones, loaded when a profile opens. */
  useEffect(() => {
    if (!detailId || guest || galleries[detailId]) return;
    let cancelled = false;
    void callApi<{ photos?: ChatPhoto[]; videos?: ChatVideo[] }>("photo/gallery", { characterId: detailId }).then((result) => {
      if (!cancelled && result.ok && result.data.photos) {
        const slides = [...result.data.photos.map(normPhoto), ...(result.data.videos ?? []).filter((item) => item.poster).map(videoSlide)];
        setGalleries((current) => ({ ...current, [detailId]: slides }));
      }
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailId, guest]);

  async function openGalleryPhoto(characterId: string, photo: ChatPhoto) {
    if (!requireTelegram() || photoBusy) return;
    setPhotoBusy(photo.id);
    const result = await callApi<{ photo?: ChatPhoto; coins?: number }>("photo/open", { photoId: photo.id });
    setPhotoBusy(null);
    if (typeof result.data.coins === "number") applyCoins(result.data.coins);
    if (result.ok && result.data.photo) {
      const opened = normPhoto(result.data.photo);
      setGalleries((current) => ({ ...current, [characterId]: (current[characterId] ?? []).map((item) => (item.id === opened.id ? opened : item)) }));
      return setViewer(opened);
    }
    if (result.status === 402) { toast("Не хватает монет — загляни в пакеты"); return goShop("packs"); }
    toast(result.data.error || "Не удалось открыть фото");
  }

  async function openPhoto(characterId: string, messageId: string, photo: ChatPhoto) {
    if (!requireTelegram() || photoBusy) return;
    setPhotoBusy(photo.id);
    const result = await callApi<{ photo?: ChatPhoto; coins?: number }>("photo/open", { photoId: photo.id });
    setPhotoBusy(null);
    if (typeof result.data.coins === "number") applyCoins(result.data.coins);
    if (result.ok && result.data.photo) return patchMessage(characterId, messageId, { photo: normPhoto(result.data.photo) });
    if (result.status === 402) { toast("Не хватает монет — загляни в пакеты"); return goShop("packs"); }
    toast(result.status === 404 ? "Фото недоступно" : result.data.error || "Не удалось открыть фото");
  }

  /** «Фото сейчас»: a fresh photo for the current scene, PHOTO_UNLOCK_COST coins. */
  async function requestPhoto(character: Character) {
    if (!requireTelegram() || photoBusy) return;
    const story = storyOf(character, app.configs[character.id]);
    const storyId = activeChat?.storyId ?? story?.id;
    setPhotoBusy("request");
    const result = await callApi<{ photo?: ChatPhoto; coins?: number }>("photo/request", { characterId: character.id, storyId });
    setPhotoBusy(null);
    if (typeof result.data.coins === "number") applyCoins(result.data.coins);
    if (result.ok && result.data.photo) return pushMessages(character.id, storyId, photoMessage(result.data.photo));
    if (result.status === 409) return toast("Скоро будет — фото готовятся");
    if (result.status === 402) { toast("Не хватает монет — загляни в пакеты"); return goShop("packs"); }
    if (result.status === 429) return toast("Подожди немного — фото уже готовится");
    toast(result.status === 502 ? "Не получилось, монеты вернули" : result.data.error || "Не удалось получить фото");
  }

  function payerOnly() {
    toast(PAYER_ONLY);
    goShop("packs");
  }

  /** Locked clip (chat bubble or profile slide): paying users only, VIDEO_UNLOCK_COST once. */
  async function openVideo(video: ChatVideo): Promise<ChatVideo | null> {
    if (!requireTelegram() || photoBusy) return null;
    if (!app.payer) { payerOnly(); return null; }
    setPhotoBusy(video.id);
    const result = await callApi<{ video?: ChatVideo; coins?: number }>("video/open", { videoId: video.id });
    setPhotoBusy(null);
    if (typeof result.data.coins === "number") applyCoins(result.data.coins);
    if (result.ok && result.data.video) return normVideo(result.data.video);
    if (result.data.code === "payer_only") { payerOnly(); return null; }
    if (result.status === 402) { toast("Не хватает монет — загляни в пакеты"); goShop("packs"); return null; }
    toast(result.status === 404 ? "Видео недоступно" : result.data.error || "Не удалось открыть видео");
    return null;
  }

  async function openChatVideo(characterId: string, messageId: string, video: ChatVideo) {
    const opened = await openVideo(video);
    if (opened) patchMessage(characterId, messageId, { video: opened });
  }

  async function openGalleryVideo(characterId: string, slide: ChatPhoto) {
    if (!slide.video) return;
    const opened = await openVideo(slide.video);
    if (!opened) return;
    setGalleries((current) => ({ ...current, [characterId]: (current[characterId] ?? []).map((item) => (item.id === opened.id ? videoSlide(opened) : item)) }));
    setVideoViewer(opened);
  }

  /** «Видео сейчас»: paying users only, VIDEO_GEN_COST coins; the clip arrives in 1–2 minutes (poll video/list). */
  async function requestVideo(character: Character) {
    if (!requireTelegram() || videoJob) return;
    if (!app.payer) return payerOnly();
    const story = storyOf(character, app.configs[character.id]);
    const storyId = activeChat?.storyId ?? story?.id;
    setVideoOffer(null);
    const result = await callApi<{ status?: string; coins?: number }>("video/request", { characterId: character.id, storyId });
    if (typeof result.data.coins === "number") applyCoins(result.data.coins);
    if (!result.ok) {
      if (result.data.code === "payer_only") return payerOnly();
      if (result.status === 402) { toast("Не хватает монет — загляни в пакеты"); return goShop("packs"); }
      if (result.status === 429) return toast("Она уже снимает видео — подожди немного");
      return toast(result.data.error || "Не удалось заказать видео");
    }
    toast("Снимает для тебя видео — минутку");
    setVideoJob(character.id);
    const started = Date.now();
    while (Date.now() - started < VIDEO_POLL_LIMIT_MS) {
      await new Promise((resolve) => window.setTimeout(resolve, VIDEO_POLL_MS));
      const poll = await callApi<{ videos?: ChatVideo[]; job?: { status: string; video_id?: string | null } | null; coins?: number }>("video/list", { characterId: character.id });
      const job = poll.ok ? poll.data.job : null;
      if (!job || job.status === "running") continue;
      if (typeof poll.data.coins === "number") applyCoins(poll.data.coins);
      setVideoJob(null);
      const made = job.status === "done" ? poll.data.videos?.find((item) => item.id === job.video_id) : undefined;
      if (made) return pushMessages(character.id, storyId, videoMessage(made));
      return toast("Видео не получилось — монеты вернули");
    }
    setVideoJob(null);
    toast("Видео ещё готовится — загляни в чат чуть позже");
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


  async function claimDaily(from?: DOMRect) {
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
      celebrate({ amount: reward.amount, currency: reward.currency, from });
    } else {
      if (result.data.code === "already_claimed") void refreshMe();
      toast(result.data.error || "Не удалось получить подарок");
    }
  }

  async function claimTask(id: string, override?: number, from?: DOMRect) {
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
      celebrate({ amount: reward.amount, currency: reward.currency, from });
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

  const nav: { id: Section; icon: "home" | "chats" | "user"; label: string }[] = [
    { id: "feed", icon: "home", label: "Девушки" },
    { id: "pairs", icon: "chats", label: "Чаты" },
    { id: "profile", icon: "user", label: "Профиль" },
  ];

  return (
    <main className="app">
      <header className="topbar">
        <div className="topbar-in">
          <span className="wordmark">velvet<i aria-hidden="true">.</i></span>
          <div className="topbar-end">
            <button className="icon-btn gift-btn" onClick={() => setSheet("tasks")} aria-label={available ? `Задания и подарки: доступно ${available}` : "Задания и подарки"}>
              <AppIcon id="gift" size={20} />
              {Boolean(app.server && !app.server.daily.claimed_today) && <i className="unread" aria-hidden="true" />}
            </button>
            <button className="balance-pill" onClick={() => goShop("packs")} aria-label={`Энергия ${app.energy}, монеты ${app.coins}. Открыть магазин`}>
              <BoltIcon size={14} />
              <b>{app.energy}</b>
              <i className="sep" aria-hidden="true">·</i>
              <CoinIcon size={14} />
              <b>{app.coins}</b>
            </button>
          </div>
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
          genderChips={genderChips}
          genderChip={genderChip}
          setGenderChip={setGenderChip}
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
          onClearAll={() => { setSelectedTypes(new Set()); setCategory("all"); setGenderChip(null); }}
          onReply={(character) => enterChat(character, app.configs[character.id] || defaultConfig())}
          onStory={(character, story) => enterChat(character, { ...(app.configs[character.id] || defaultConfig()), storyId: story.id, scenario: Math.max(0, getStories(character.id).indexOf(story)) })}
          onCreate={openCreator}
        />
      )}
      {section === "pairs" && (
        <PairsScreen pairIds={app.pairs} chats={chatList} mine={customChars} onChat={(id) => setActiveId(id)} onOpenMine={openDetail} onCatalog={() => go("feed")} />
      )}
      {section === "profile" && (
        <ProfileScreen
          user={user}
          app={app}
          available={available}
          mine={customChars}
          onToggle={(key) => {
            if (key === "initiative" && !guest) void callApi("settings", { initiative: !app.settings.initiative });
            setApp((current) => ({ ...current, settings: { ...current.settings, [key]: !current.settings[key] } }));
          }}
          onShop={() => goShop("packs")}
          onTasks={() => setSheet("tasks")}
          onOpenMine={openDetail}
          onCreate={openCreator}
          onNotice={toast}
        />
      )}

      <div className="dock">
        <nav className="main-nav" aria-label="Разделы">
          {nav.map((item) => (
            <button key={item.id} className={section === item.id ? "active" : ""} aria-current={section === item.id ? "page" : undefined} onClick={() => go(item.id)}>
              <AppIcon id={item.icon} size={22} />
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
        <button className="plus-btn" aria-label="Создать героиню" onClick={openCreator}><AppIcon id="plus" size={24} /></button>
      </div>
      {detail && (
        <CharacterSheet
          character={detail}
          gallery={galleries[detail.id] ?? []}
          busyPhoto={photoBusy}
          config={draftConfig}
          paired={app.pairs.includes(detail.id)}
          favorite={favorites.has(detail.id)}
          onConfig={(next) => { if (next.tone === "mature" && !app.adultConfirmed) { if (requireTelegram()) setAdultOpen(true); return; } setDraftConfig(next); }}
          onFavorite={() => toggleFavorite(detail.id)}
          onClose={() => setDetailId(null)}
          onPair={() => addPair(detail)}
          onChat={() => enterChat(detail)}
          onStart={(story) => enterChat(detail, { ...draftConfig, storyId: story.id, scenario: Math.max(0, getStories(detail.id).indexOf(story)) })}
          onTelegram={(story) => {
            if (!requireTelegram()) return;
            const webApp = window.Telegram?.WebApp;
            webApp?.openTelegramLink?.(`https://t.me/${botUsername.current}?start=story_${detail.id}__${story.id}`);
            webApp?.close?.();
          }}
          onOpenLocked={(photo) => (photo.video ? openGalleryVideo(detail.id, photo) : openGalleryPhoto(detail.id, photo))}
          onView={(photo) => (photo.video ? setVideoViewer(photo.video) : setViewer(photo))}
        />
      )}
      {active && (
        <ChatView
          character={active}
          story={getStories(active.id).find((item) => item.id === activeChat?.storyId) ?? storyOf(active, app.configs[active.id])}
          chat={activeChat}
          typing={typing}
          busy={busy}
          reveal={reveal && reveal.characterId === active.id ? reveal : null}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          onMenu={openMenu}
          onReplyTo={replyTarget}
          pinnedId={pins[active.id]}
          onUnpin={unpin}
          editing={editing}
          onCancelEdit={cancelEdit}
          attach={attach}
          onPick={pickPhoto}
          onClearAttach={clearAttach}
          message={message}
          energy={app.energy}
          photosEnabled={app.photosEnabled}
          videosEnabled={app.videosEnabled}
          videoJob={videoJob === active.id}
          videoOffer={videoOffer === active.id && app.videosEnabled}
          photoBusy={photoBusy}
          onMessage={setMessage}
          onSubmit={submit}
          onClose={() => { flushReveal(); setMenu(null); setReplyTo(null); if (editing) { setEditing(null); setMessage(""); } clearAttach(); setActiveId(null); }}
          onProfile={() => openDetail(active)}
          onEnergy={() => (lowEnergy ? setEnergyOut(true) : goShop("packs"))}
          onOpenPhoto={(messageId, photo) => openPhoto(active.id, messageId, photo)}
          onRequestPhoto={() => requestPhoto(active)}
          onViewPhoto={setViewer}
          onOpenVideo={(messageId, video) => openChatVideo(active.id, messageId, video)}
          onRequestVideo={() => requestVideo(active)}
          onViewVideo={setVideoViewer}
          listRef={listRef}
        />
      )}
      {active && menu && (
        <MessageMenu
          target={menu}
          onClose={() => setMenu(null)}
          onReact={(emoji) => { react(menu.messageId, emoji); setMenu(null); }}
          onReply={() => { const item = activeChat?.messages.find((entry) => entry.id === menu.messageId); setMenu(null); if (item) replyTarget(item, menu.text); }}
          onCopy={() => { void copyText(menu.text); setMenu(null); }}
          onPin={() => { togglePin(menu.messageId); setMenu(null); }}
          onEdit={() => { const id = menu.messageId; setMenu(null); startEdit(id); }}
          onDelete={() => { const id = menu.messageId; setMenu(null); void deleteMessage(id); }}
          onRewind={() => { const id = menu.messageId; setMenu(null); void rewind(id); }}
          onRegenerate={() => { setMenu(null); void regenerate(); }}
        />
      )}
      {creatorOpen && (
        <Creator
          coins={app.coins}
          toast={toast}
          applyCoins={applyCoins}
          onClose={() => setCreatorOpen(false)}
          onShop={() => goShop("packs")}
          onCreated={({ character, stories: list }) => {
            const created = registerCustom({ ...character, stories: list });
            setCustomChars((current) => [created, ...current.filter((item) => item.id !== created.id)]);
            setCreatorOpen(false);
            window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
            openDetail(created);
            toast(`${created.name} ожила`);
          }}
        />
      )}
      {sheet === "shop" && (
        <ShopSheet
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
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === "tasks" && (
        <TasksSheet onEconomy={applyEconomy} app={app} now={now} favorites={favorites.size} homeStatus={homeStatus} localDone={localDone} onCelebrate={celebrate} onDaily={claimDaily} onClaim={(id, from) => void claimTask(id, undefined, from)} onAction={taskAction} onNotice={toast} onClose={() => setSheet(null)} />
      )}
      {burst && <RewardBurst burst={burst} energy={app.energy} coins={app.coins} onDone={() => setBurst(null)} />}
      {viewer && <PhotoViewer photo={viewer} onClose={() => setViewer(null)} />}
      {videoViewer?.url && <VideoViewer video={videoViewer} onClose={() => setVideoViewer(null)} />}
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

/* ---------- Screens ---------- */

const COLLAGE = ["/creator/real-brunette.jpg", "/creator/anime-pink.jpg", "/creator/tmpl-kitsune.jpg"];

function CreateCard({ onCreate }: { onCreate: () => void }) {
  return (
    <article className="create-card">
      <div className="collage" aria-hidden="true">
        {COLLAGE.map((src) => <span className="collage-tile" key={src}><Pic src={src} sizes="33vw" /></span>)}
      </div>
      <div className="create-copy">
        <h3>Создай свою</h3>
        <p>Аниме или реализм — собери внешность и характер плитками</p>
        <button className="btn primary block" onClick={onCreate}>Создать</button>
      </div>
    </article>
  );
}

function FeedScreen({ filtered, genderChips, genderChip, setGenderChip, category, sort, query, searchOpen, genderFilterOn, favorites, setCategory, setSort, setQuery, setSearchOpen, openFilters, openDetail, toggleFavorite, guest, selectedTypes, onToggleType, onClearAll, onReply, onStory, onCreate }: {
  filtered: Character[]; genderChips: typeof GENDER_CHIPS; genderChip: GenderChip | null; setGenderChip: (value: GenderChip | null) => void; category: CategoryFilter; sort: "popular" | "new"; query: string; searchOpen: boolean; genderFilterOn: boolean; favorites: Set<string>;
  setCategory: (value: CategoryFilter) => void; setSort: (value: "popular" | "new") => void; setQuery: (value: string) => void; setSearchOpen: (value: boolean) => void;
  openFilters: () => void; openDetail: (value: Character) => void; toggleFavorite: (id: string) => void; guest: boolean;
  selectedTypes: Set<string>; onToggleType: (type: string) => void; onClearAll: () => void; onReply: (c: Character) => void; onStory: (c: Character, story: Story) => void; onCreate: () => void;
}) {
  const [heroId, setHeroId] = useState(featuredList[0].id);
  const styleChips: { id: CharacterCategory; label: string }[] = [
    { id: "anime", label: "Аниме" },
    { id: "realistic", label: "Реализм" },
    { id: "roleplay", label: "Ролевые" },
  ];
  const cards = filtered.map((character) => (
    <CharacterCard key={character.id} character={character} favorite={favorites.has(character.id)} onFavorite={() => toggleFavorite(character.id)} onOpen={() => openDetail(character)} />
  ));
  // One full-width «Создай свою» card sits in the grid after the 6th heroine.
  const at = Math.min(6, cards.length);
  const gridNodes = query.trim() ? cards : [...cards.slice(0, at), <CreateCard key="create" onCreate={onCreate} />, ...cards.slice(at)];
  return (
    <section className="screen feed">
      {guest && <p className="note" role="status">{GUEST_NOTICE}</p>}
      <FeaturedHero onOpen={openDetail} onReply={onReply} onPage={setHeroId} />
      <InboxBlock exclude={heroId} onOpen={onStory} />
      <div className="chips" role="group" aria-label="Фильтр по стилю и типажу">
        <button className={category === "all" && !selectedTypes.size && !genderChip ? "chip active" : "chip"} aria-pressed={category === "all" && !selectedTypes.size && !genderChip} onClick={onClearAll}>Все</button>
        {genderChips.map((item) => (
          <button key={item.id} className={genderChip === item.id ? "chip active" : "chip"} aria-pressed={genderChip === item.id} onClick={() => setGenderChip(genderChip === item.id ? null : item.id)}>{item.label}</button>
        ))}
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
          <div className="grid">{gridNodes}</div>
        ) : (
          <div className="empty"><p>Никого не нашли. Попробуй изменить фильтры.</p></div>
        )}
      </section>
    </section>
  );
}

function InboxBlock({ exclude, onOpen }: { exclude: string; onOpen: (c: Character, story: Story) => void }) {
  const [now, setNow] = useState<Date | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => { setNow(new Date()); }, []); // client only: avoids a server/client clock mismatch on hydration
  const items = useMemo(inboxItems, []).filter((item) => item.character.id !== exclude);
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
                <time>{now ? clock(new Date(now.getTime() - minutes * 60000)) : " "}</time>
                <i className="unread" aria-hidden="true" />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function FeaturedHero({ onOpen, onReply, onPage }: { onOpen: (c: Character) => void; onReply: (c: Character) => void; onPage: (id: string) => void }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const go = (index: number) => { const el = trackRef.current; if (el) el.scrollTo({ left: index * el.clientWidth, behavior: "smooth" }); };
  return (
    <section className="hero" aria-label="Выбор дня">
      <div className="hero-track" ref={trackRef} onScroll={(event) => {
        const el = event.currentTarget;
        const index = Math.min(featuredList.length - 1, Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
        setPage(index); onPage(featuredList[index].id);
      }}>
        {featuredList.map((character, index) => (
          <article className="hero-slide" key={character.id} aria-label={`${character.name}, ${character.age}`}>
            <Photo character={character} sizes="(max-width: 520px) 100vw, 520px" priority={index === 0} />
            <button className="hero-cover" aria-label={`Открыть профиль: ${character.name}`} onClick={() => onOpen(character)} />
            <div className="scrim" />
            <span className="hero-label">Выбор дня</span>
            <div className="hero-copy">
              <h2>{character.name}, <span>{character.age}</span></h2>
              <p>{getHook(character.id)}</p>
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
          <p>{getHook(character.id)}</p>
        </span>
      </button>
      <button className={favorite ? "heart active" : "heart"} aria-label={favorite ? "Убрать из избранного" : "В избранное"} aria-pressed={favorite} onClick={onFavorite}>
        <AppIcon id={favorite ? "heartFill" : "heart"} size={16} />
      </button>
    </article>
  );
}

function PairsScreen({ pairIds, chats, mine, onChat, onOpenMine, onCatalog }: { pairIds: string[]; chats: ChatRecord[]; mine: CustomCharacter[]; onChat: (id: string) => void; onOpenMine: (c: Character) => void; onCatalog: () => void }) {
  const rows = pairIds.map((id) => ({ c: getCharacter(id), chat: chats.find((item) => item.characterId === id) })).filter((row): row is { c: Character; chat: ChatRecord | undefined } => Boolean(row.c));
  return (
    <section className="screen">
      <h1 className="screen-title">Чаты</h1>
      {mine.length > 0 && (
        <section className="sec" aria-label="Мои героини">
          <SectionHead title="Мои героини" />
          <div className="my-row">
            {mine.map((character) => (
              <button key={character.id} className="mine-item" onClick={() => onOpenMine(character)}>
                <Avatar character={character} size={56} />
                <span>{character.name}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {rows.length ? (
        <ul className="list">
          {rows.map(({ c, chat }) => (
            <li key={c.id}>
              <button className="row" onClick={() => onChat(c.id)}>
                <Avatar character={c} />
                <span className="row-body">
                  <span className="row-title"><span>{c.name}, {c.age}</span></span>
                  <span className="row-sub">{lastLine(chat) || c.opening}</span>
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

function UserAvatar({ user, name }: { user: TelegramUser; name: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="ava">
      {user.photo_url && !failed ? <img src={user.photo_url} alt="" onError={() => setFailed(true)} /> : <span className="ph">{name.slice(0, 1)}</span>}
    </span>
  );
}

function ProfileScreen({ user, app, available, mine, onToggle, onShop, onTasks, onOpenMine, onCreate, onNotice }: {
  user: TelegramUser; app: AppState; available: number; mine: CustomCharacter[]; onToggle: (key: keyof AppState["settings"]) => void;
  onShop: () => void; onTasks: () => void; onOpenMine: (c: Character) => void; onCreate: () => void; onNotice: (text: string) => void;
}) {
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
        <Balances energy={app.energy} coins={app.coins} />
        <button className="btn secondary block" onClick={onShop}><AppIcon id="plus" size={16} /> Пополнить</button>
      </section>
      <ul className="list">
        <li>
          <button className="row" onClick={onTasks}>
            <span className="row-body"><span className="row-title"><span>Задания и подарки</span></span></span>
            <span className="row-end inline">
              {available > 0 && <em className="pill">+{available} доступно</em>}
              <AppIcon id="chevronRight" size={16} />
            </span>
          </button>
        </li>
      </ul>
      <section className="sec">
        <SectionHead title="Мои героини" />
        <ul className="list">
          {mine.map((character) => (
            <li key={character.id}>
              <button className="row" onClick={() => onOpenMine(character)}>
                <Avatar character={character} />
                <span className="row-body">
                  <span className="row-title"><span>{character.name}, {character.age}</span></span>
                  <span className="row-sub">{character.subtitle}</span>
                </span>
                <span className="row-end"><AppIcon id="chevronRight" size={16} /></span>
              </button>
            </li>
          ))}
          <li>
            <button className="row" onClick={onCreate}>
              <span className="ava"><AppIcon id="plus" size={22} /></span>
              <span className="row-body"><span className="row-title"><span>{mine.length ? "Создать ещё" : "Создать героиню"}</span></span></span>
              <span className="row-end"><AppIcon id="chevronRight" size={16} /></span>
            </button>
          </li>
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

function ChatView({ character, story, chat, typing, busy, reveal, replyTo, onCancelReply, onMenu, onReplyTo, pinnedId, onUnpin, editing, onCancelEdit, attach, onPick, onClearAttach, message, energy, photosEnabled, videosEnabled, videoJob, videoOffer, photoBusy, onMessage, onSubmit, onClose, onProfile, onEnergy, onOpenPhoto, onRequestPhoto, onViewPhoto, onOpenVideo, onRequestVideo, onViewVideo, listRef }: {
  character: Character; story?: Story; chat?: ChatRecord; typing: boolean; busy: boolean; reveal: { id: string; shown: number } | null; replyTo: ReplyQuote | null; onCancelReply: () => void; onMenu: (item: Message, part: string, element: HTMLElement) => void; onReplyTo: (item: Message, part: string) => void; pinnedId?: string; onUnpin: () => void; editing: Editing | null; onCancelEdit: () => void; attach: Attachment | null; onPick: (file: File) => void; onClearAttach: () => void; message: string; energy: number; photosEnabled: boolean; videosEnabled: boolean; videoJob: boolean; videoOffer: boolean; photoBusy: string | null;
  onMessage: (value: string) => void; onSubmit: (event: FormEvent) => void; onClose: () => void; onProfile: () => void; onEnergy: () => void;
  onOpenPhoto: (messageId: string, photo: ChatPhoto) => void; onRequestPhoto: () => void; onViewPhoto: (photo: ChatPhoto) => void;
  onOpenVideo: (messageId: string, video: ChatVideo) => void; onRequestVideo: () => void; onViewVideo: (video: ChatVideo) => void; listRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [camOpen, setCamOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [flash, setFlash] = useState("");
  const pinned = pinnedId ? chat?.messages.find((item) => item.id === pinnedId) : undefined;
  const jumpToPin = () => {
    if (!pinned) return;
    document.querySelector<HTMLElement>(`[data-mid="${pinned.id}"]`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    setFlash(pinned.id);
    window.setTimeout(() => setFlash(""), 1200);
  };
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
      {pinned && (
        <div className="pin-bar">
          <button type="button" className="pin-jump" aria-label="Перейти к закреплённому сообщению" onClick={jumpToPin}>
            <span className="pin-label">Закреплённое сообщение</span>
            <span className="pin-text">{excerpt(pinned.video ? "Видео" : pinned.photo || parseUserPhoto(pinned.content) ? "Фото" : (spokenText(pinned.content) || pinned.content).replace(/\*/g, ""), 100)}</span>
          </button>
          <button type="button" className="icon-btn ghost" aria-label="Открепить" onClick={onUnpin}><AppIcon id="close" size={18} /></button>
        </div>
      )}
      <div className="msgs" ref={listRef}>
        <div className="chat-intro">
          <button type="button" className="chat-intro-photo" onClick={onProfile} aria-label={`Профиль: ${character.name}`}>
            <Photo character={character} sizes="104px" alt={character.name} />
          </button>
          <div className="chat-intro-name">{character.name}, {character.age}</div>
          {character.subtitle && <div className="chat-intro-sub">{character.subtitle}</div>}
          {story ? (
            <div className="chat-intro-story">
              <span className="chat-intro-tag">{story.mode === "chat" ? "Переписка" : "Ролевая история"} · {story.title}</span>
              {story.setup && <p>{story.setup}</p>}
              <dl>
                {story.role && <><dt>Ты</dt><dd>{story.role.replace(/^ты\s*[—–-]?\s*/i, "").replace(/^./, (c) => c.toUpperCase())}</dd></>}
                {story.place && <><dt>Где</dt><dd>{story.place}</dd></>}
              </dl>
            </div>
          ) : (
            character.description && <p className="chat-intro-desc">{character.description}</p>
          )}
          <button type="button" className="chat-intro-link" onClick={onProfile}>Профиль и все истории</button>
        </div>
        {chat?.messages.flatMap((item) => {
          if (item.video) {
            const video = item.video;
            return [<VideoBubble key={item.id} video={video} busy={photoBusy === video.id} onOpen={() => onOpenVideo(item.id, video)} onView={() => onViewVideo(video)} />];
          }
          if (item.photo) {
            const photo = item.photo;
            return [<PhotoBubble key={item.id} photo={photo} busy={photoBusy === photo.id} onOpen={() => onOpenPhoto(item.id, photo)} onView={() => onViewPhoto(photo)} />];
          }
          const mine = item.role === "user";
          const quote = item.replyTo && (
            <span className="quote"><b>{item.replyTo.role === "assistant" ? character.name : "Вы"}</b><span>{item.replyTo.text}</span></span>
          );
          const reacts = item.reactions?.length ? (
            <div key={`${item.id}-reacts`} className={`reacts ${mine ? "mine" : "theirs"}`}>
              {item.reactions.map((emoji) => <span key={emoji} className="react-pill">{emoji}</span>)}
            </div>
          ) : null;
          if (mine) {
            const sent = parseUserPhoto(item.content);
            const body = sent ? (
              <>
                <span className="sent-photo"><AppIcon id="image" size={16} /><span>Фото</span></span>
                {sent.description && <span className="sent-desc">{sent.description}</span>}
                {sent.caption && <span className="sent-caption">{renderMessage(sent.caption)}</span>}
              </>
            ) : renderMessage(item.content);
            return [<Bubble key={item.id} mid={item.id} className={`message mine${flash === item.id ? " flash" : ""}`} onMenu={(el) => onMenu(item, item.content, el)} onReply={() => onReplyTo(item, item.content)}>{quote}{body}{item.edited && <small className="edited">изменено</small>}</Bubble>, ...(reacts ? [reacts] : [])];
          }
          // Her reply arrives in parts: chat mode = a bubble per line, roleplay = paragraphs of one bubble. Parts not yet revealed stay hidden.
          const all = splitParts(item.content, story?.mode);
          const shown = reveal?.id === item.id ? reveal.shown : all.length;
          const parts = all.slice(0, shown);
          const bubbles = story?.mode === "chat"
            ? parts.map((part, index) => <Bubble key={`${item.id}-${index}`} mid={index === 0 ? item.id : `${item.id}-${index}`} className={`message theirs${flash === item.id && index === 0 ? " flash" : ""}`} onMenu={(el) => onMenu(item, part, el)} onReply={() => onReplyTo(item, part)}>{index === 0 && quote}<MessageText text={part} /></Bubble>)
            : parts.length ? [<Bubble key={item.id} mid={item.id} className={`message theirs${flash === item.id ? " flash" : ""}`} onMenu={(el) => onMenu(item, parts.join("\n\n"), el)} onReply={() => onReplyTo(item, parts.join("\n\n"))}>{quote}<MessageText text={parts.join("\n\n")} /></Bubble>] : [];
          return [...bubbles, ...(reacts && bubbles.length ? [reacts] : [])];
        })}
        {typing && <div className="message theirs typing" role="status" aria-label={`${character.name} печатает`}><span className="typing-label">{character.name} печатает</span><i /><i /><i /></div>}
        {photoBusy === "request" && <div className="message theirs typing" aria-label="готовит фото"><i /><i /><i /></div>}
        {videoJob && <div className="message theirs typing" role="status" aria-label={`${character.name} снимает видео`}><span className="typing-label">{character.name} снимает видео</span><i /><i /><i /></div>}
        {videoOffer && !videoJob && (
          <button type="button" className="btn secondary video-offer" onClick={onRequestVideo}>
            <AppIcon id="video" size={18} /> Видео сейчас · <span className="num">{VIDEO_GEN_COST}</span> <CoinIcon size={16} />
          </button>
        )}
        {canSend <= 5 && canSend > 0 && <p className="limit">Энергии хватит на {canSend} сообщ.</p>}
        {canSend === 0 && (
          <button className="limit" onClick={onEnergy}>
            Энергия закончилась
            <small>Пополнить или обменять монеты</small>
          </button>
        )}
      </div>
      <form className="composer" onSubmit={onSubmit}>
        {editing && (
          <div className="reply-bar">
            <span className="reply-text"><b>Изменение сообщения</b><span>{excerpt(editing.original, 120)}</span></span>
            <button type="button" className="icon-btn ghost" aria-label="Отменить изменение" onClick={onCancelEdit}><AppIcon id="close" size={18} /></button>
          </div>
        )}
        {!editing && replyTo && (
          <div className="reply-bar">
            <span className="reply-text"><b>{replyTo.role === "assistant" ? character.name : "Вы"}</b><span>{excerpt(replyTo.text, 120)}</span></span>
            <button type="button" className="icon-btn ghost" aria-label="Отменить ответ" onClick={onCancelReply}><AppIcon id="close" size={18} /></button>
          </div>
        )}
        {attach && (
          <div className="attach-chip">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={attach.url} alt="Прикреплённое фото" />
            <span className="attach-text"><b>Фото</b><span>Подпись можно добавить ниже</span></span>
            <button type="button" className="icon-btn ghost" aria-label="Убрать фото" onClick={onClearAttach}><AppIcon id="close" size={18} /></button>
          </div>
        )}
        {camOpen && (photosEnabled || videosEnabled) && (
          <div className="cam-pop">
            {photosEnabled && (
              <button type="button" className="btn secondary" disabled={photoBusy !== null} onClick={() => { setCamOpen(false); onRequestPhoto(); }}>
                Фото сейчас · <span className="num">{PHOTO_UNLOCK_COST}</span> <CoinIcon size={16} />
              </button>
            )}
            {videosEnabled && (
              <button type="button" className="btn secondary" disabled={videoJob} onClick={() => { setCamOpen(false); onRequestVideo(); }}>
                <AppIcon id="video" size={18} /> {videoJob ? "Снимает видео…" : <>Видео сейчас · <span className="num">{VIDEO_GEN_COST}</span> <CoinIcon size={16} /></>}
              </button>
            )}
          </div>
        )}
        {(photosEnabled || videosEnabled) && !attach && !editing && (
          <button type="button" className="cam" aria-label="Фото сейчас" aria-expanded={camOpen} onClick={() => setCamOpen(!camOpen)}><AppIcon id="image" size={20} /></button>
        )}
        {!editing && (
          <button type="button" className="cam" aria-label="Прикрепить своё фото" disabled={busy} onClick={() => { setCamOpen(false); fileRef.current?.click(); }}><AppIcon id="paperclip" size={20} /></button>
        )}
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onPick(file); }} />
        <input aria-label="Сообщение" value={message} disabled={busy} onFocus={() => setCamOpen(false)} onChange={(event) => onMessage(event.target.value)} placeholder={busy ? `${character.name} печатает…` : attach ? "Подпись к фото" : editing ? "Изменить сообщение" : "Сообщение"} />
        {attach ? (
          <button type="submit" className="send wide" aria-label={`Отправить фото за ${PHOTO_PRICE} монеты`} disabled={busy}>Отправить · <span className="num">{PHOTO_PRICE}</span> <CoinIcon size={16} /></button>
        ) : (
          <button type="submit" className="send" aria-label={editing ? "Сохранить" : "Отправить"} disabled={!message.trim() || busy}><AppIcon id={editing ? "check" : "send"} size={20} /></button>
        )}
      </form>
    </section>
  );
}


function CharacterSheet({ character, gallery, busyPhoto, config, paired, favorite, onConfig, onFavorite, onClose, onPair, onChat, onStart, onTelegram, onOpenLocked, onView }: { character: Character; gallery: ChatPhoto[]; busyPhoto: string | null; config: PairConfig; paired: boolean; favorite: boolean; onConfig: (value: PairConfig) => void; onFavorite: () => void; onClose: () => void; onPair: () => void; onChat: () => void; onStart: (story: Story) => void; onTelegram: (story: Story) => void; onOpenLocked: (photo: ChatPhoto) => void; onView: (photo: ChatPhoto) => void }) {
  const storyList = getStories(character.id);
  const [peekId, setPeekId] = useState<string | null>(null);
  const [slide, setSlide] = useState(0);
  const slides: (ChatPhoto | null)[] = [null, ...gallery]; // null = the welcome cover
  const index = Math.min(slide, slides.length - 1);
  const current = slides[index];
  useEffect(() => { setSlide(0); }, [character.id]);
  const onHeroTap = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width;
    if (x < 0.3) return setSlide(Math.max(0, index - 1));
    if (x > 0.7) return setSlide(index + 1 < slides.length ? index + 1 : 0);
    if (!current) return onView({ id: `cover-${character.id}`, url: character.image, locked: false, caption: character.name });
    return current.locked ? onOpenLocked(current) : onView(current);
  };
  return (
    <div className="overlay cs-overlay" role="dialog" aria-modal="true" aria-label={character.name}>
      <button className="dismiss" aria-label="Закрыть" onClick={onClose} />
      <section className="cs">
        <div className="cs-hero">
          {current ? (
            <span className={current.locked ? "photo gallery-shot locked" : "photo gallery-shot"}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={current.url} alt={current.video ? (current.locked ? "Закрытое видео" : `${character.name}, видео`) : current.locked ? "Закрытое фото" : `${character.name}, фото`} />
            </span>
          ) : (
            <Photo character={character} sizes="(max-width: 520px) 100vw, 520px" priority alt={character.name} />
          )}
          <div className="scrim" />
          <div className="cs-tap" onClick={onHeroTap} role="button" tabIndex={0} aria-label="Листать фото: справа следующее, слева предыдущее, по центру открыть" />
          {slides.length > 1 && (
            <div className="cs-segments" aria-hidden="true">
              {slides.map((_, i) => <span key={i} className={i <= index ? "on" : ""} />)}
            </div>
          )}
          {current?.video && <span className="vplay cs-play" aria-hidden="true"><PlayGlyph /></span>}
          {current?.locked && (
            <button className="cs-unlock" onClick={() => onOpenLocked(current)} disabled={busyPhoto === current.id}>
              <AppIcon id="lock" size={16} />
              <span>{busyPhoto === current.id ? "Открываем…" : <>Открыть · {current.price ?? (current.video ? VIDEO_UNLOCK_COST : PHOTO_UNLOCK_COST)} <CoinIcon size={13} /></>}</span>
            </button>
          )}
          <button className="icon-btn glass cs-close" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
          <button className={favorite ? "icon-btn glass cs-fav active" : "icon-btn glass cs-fav"} aria-label={favorite ? "Убрать из избранного" : "В избранное"} aria-pressed={favorite} onClick={onFavorite}>
            <AppIcon id={favorite ? "heartFill" : "heart"} size={20} />
          </button>
        </div>
        <div className="cs-body">
          <div className="cs-name">
            <h1>{character.name}, {character.age}</h1>
            <p>{isCustom(character) ? character.subtitle : `${character.subtitle} · ${fmt(character.chats)} чатов`}</p>
          </div>
          <div className="chips" aria-label="Черты характера">
            {character.types.map((type) => <span className="chip" key={type}>{type}</span>)}
          </div>
          <section className="sec">
            <SectionHead title="История" />
            <p>{character.description} {character.scenario}</p>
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