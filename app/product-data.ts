import type { IconId } from "./icons";

export type ModelId = "qwen" | "gemini" | "aion" | "grok";
export type ResponseStyleId = "standard" | "conversational" | "relaxed" | "short" | "cinematic";
export type RelationshipTone = "romance" | "mature";
export type Currency = "energy" | "coins";

export const ENERGY_PER_MESSAGE = 2;
export const COINS_TO_ENERGY = 3;
export const PHOTO_UNLOCK_COST = 5;
export const VIDEO_UNLOCK_COST = 15;
export const VIDEO_GEN_COST = 30;

/** One-time Telegram Stars packs. The server (app/plans.py) is the source of truth for prices and contents. */
export type Pack = { id: string; name: string; energy: number; coins: number; stars: number; badge?: string };
export const packs: Pack[] = [
  { id: "pack_newbie", name: "Новичок", energy: 60, coins: 20, stars: 199, badge: "Старт" },
  { id: "pack_spark", name: "Знакомство", energy: 150, coins: 55, stars: 399 },
  { id: "pack_date", name: "Свидание", energy: 320, coins: 105, stars: 799 },
  { id: "pack_romance", name: "Роман", energy: 600, coins: 200, stars: 1490, badge: "Хит" },
  { id: "pack_passion", name: "Страсть", energy: 1000, coins: 335, stars: 2490 },
  { id: "pack_obsession", name: "Одержимость", energy: 1620, coins: 535, stars: 3990 },
  { id: "pack_forever", name: "Навсегда", energy: 2830, coins: 940, stars: 6990 },
];

export const responseStyles: { id: ResponseStyleId; name: string; description: string; icon: IconId }[] = [
  { id: "standard", name: "Стандартный", description: "Естественно и сбалансированно", icon: "sparkle" },
  { id: "conversational", name: "Разговорный", description: "Живой бытовой диалог", icon: "message" },
  { id: "relaxed", name: "Раскованно", description: "Смелее и эмоциональнее", icon: "smile" },
  { id: "short", name: "Короткие реплики", description: "Быстрые ответы без полотен", icon: "bolt" },
  { id: "cinematic", name: "Кинематографичный", description: "Сцены, детали и атмосфера", icon: "film" },
];

export type ShopCategory = "extra" | "clothes" | "fantasy" | "accessories" | "toys" | "fetish" | "appearance";
export type ShopItem = {
  id: string;
  category: ShopCategory;
  title: string;
  description: string;
  art: IconId;
  price: number;
  preview?: boolean;
};

export const shopCategories: { id: ShopCategory; label: string; icon: IconId }[] = [
  { id: "extra", label: "Экстра", icon: "bolt" },
  { id: "clothes", label: "Одежда", icon: "shirt" },
  { id: "fantasy", label: "Фэнтези", icon: "wand" },
  { id: "accessories", label: "Аксессуары", icon: "gem" },
  { id: "toys", label: "Игрушки", icon: "box" },
  { id: "fetish", label: "Фетиши", icon: "lock" },
  { id: "appearance", label: "Облик", icon: "palette" },
];

export const shopItems: ShopItem[] = [
  { id: "photo25", category: "extra", title: "25 фото", description: "Дополнительные генерации фото", art: "image", price: 160 },
  { id: "photo100", category: "extra", title: "100 фото", description: "Большой пакет генераций", art: "image", price: 490 },
  { id: "voice_pack", category: "extra", title: "20 голосовых", description: "Дополнительные голосовые ответы", art: "mic", price: 220 },
  { id: "instant", category: "extra", title: "Приоритет на 30 дней", description: "Ответы и генерации вне общей очереди", art: "bolt", price: 450 },
  { id: "micro_bikini", category: "clothes", title: "Micro Bikini", description: "Смелый пляжный образ", art: "shirt", price: 180, preview: true },
  { id: "lingerie", category: "clothes", title: "Lingerie Set", description: "Кружевной комплект", art: "shirt", price: 250, preview: true },
  { id: "bunny", category: "clothes", title: "Bunny Suit", description: "Костюм для игровой сцены", art: "sparkle", price: 240, preview: true },
  { id: "maid", category: "clothes", title: "Maid Outfit", description: "Классический образ горничной", art: "shirt", price: 200, preview: true },
  { id: "nurse", category: "clothes", title: "Nurse Uniform", description: "Ролевой медицинский образ", art: "heart", price: 220, preview: true },
  { id: "elf", category: "fantasy", title: "Elven Night", description: "Лунная сцена в эльфийском лесу", art: "moon", price: 260 },
  { id: "vampire", category: "fantasy", title: "Vampire Ball", description: "Бал в готическом дворце", art: "wand", price: 320 },
  { id: "kemono", category: "accessories", title: "Kemonomimi", description: "Ушки и хвостик персонажа", art: "sparkle", price: 160, preview: true },
  { id: "piercing", category: "accessories", title: "Navel Piercing", description: "Акцент для нового образа", art: "gem", price: 100, preview: true },
  { id: "massage", category: "toys", title: "Massage Scene", description: "Расслабляющий взрослый сценарий", art: "leaf", price: 180 },
  { id: "roleplay_box", category: "toys", title: "Roleplay Box", description: "Набор реквизита для сценариев", art: "box", price: 280 },
  { id: "bdsm_light", category: "fetish", title: "BDSM Light", description: "Мягкая игровая динамика с границами", art: "lock", price: 300 },
  { id: "foot_focus", category: "fetish", title: "Foot Focus", description: "Фокус на эстетике ног", art: "user", price: 200 },
  { id: "yuri", category: "fetish", title: "Yuri Story", description: "Романтический сценарий девушка × девушка", art: "heart", price: 240 },
  { id: "cosplay", category: "appearance", title: "Cosplay RP", description: "Новый образ и ролевая подача", art: "palette", price: 250, preview: true },
  { id: "voice_design", category: "appearance", title: "Дизайн голоса", description: "Настройка тембра и манеры речи", art: "mic", price: 600 },
];
