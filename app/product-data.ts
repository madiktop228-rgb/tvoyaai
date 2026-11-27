import type { IconId } from "./icons";

export type PlanId = "free" | "basic" | "premium" | "vip" | "elite" | "ultimate";
export type ModelId = "qwen" | "gemini" | "aion" | "grok";
export type ResponseStyleId = "standard" | "conversational" | "relaxed" | "short" | "cinematic";
export type RelationshipTone = "romance" | "mature";
export type BillingPeriod = "month" | "year";

export type Plan = {
  id: PlanId;
  name: string;
  icon: IconId;
  monthlyStars: number;
  yearlyStars: number;
  messageLimit: number;
  photoLimit: number;
  voiceLimit: number;
  videoLimit: number;
  characterLimit: number;
  memoryFacts: number;
  features: string[];
  badge?: string;
};

export const PLAN_ORDER: PlanId[] = ["free", "basic", "premium", "vip", "elite", "ultimate"];

export const plans: Plan[] = [
  {
    id: "free", name: "Free", icon: "sparkle", monthlyStars: 0, yearlyStars: 0,
    messageLimit: 15, photoLimit: 1, voiceLimit: 0, videoLimit: 0, characterLimit: 2, memoryFacts: 3,
    features: ["15 сообщений в сутки", "Базовая модель Qwen3", "2 активные пары", "Короткая память отношений"],
  },
  {
    id: "basic", name: "Basic", icon: "heart", monthlyStars: 99, yearlyStars: 999,
    messageLimit: 60, photoLimit: 5, voiceLimit: 3, videoLimit: 0, characterLimit: 4, memoryFacts: 8,
    features: ["60 сообщений в сутки", "5 фото и 3 голосовых", "4 активные пары", "До 8 фактов памяти"],
  },
  {
    id: "premium", name: "Premium", icon: "gem", monthlyStars: 199, yearlyStars: 1999,
    messageLimit: 9999, photoLimit: 20, voiceLimit: 15, videoLimit: 2, characterLimit: 10, memoryFacts: 15,
    features: ["Безлимит сообщений", "20 фото, 15 голосовых, 2 видео", "Романтический и взрослый режимы", "10 пар и расширенная память"],
    badge: "Популярный",
  },
  {
    id: "vip", name: "VIP", icon: "star", monthlyStars: 399, yearlyStars: 3999,
    messageLimit: 9999, photoLimit: 40, voiceLimit: 30, videoLimit: 4, characterLimit: 16, memoryFacts: 25,
    features: ["Gemini 3.1 Flash Lite", "Instant-режим Grok 4.1 Fast", "40 фото и 30 голосовых", "16 пар и глубокая память"],
  },
  {
    id: "elite", name: "Elite", icon: "crown", monthlyStars: 699, yearlyStars: 6999,
    messageLimit: 9999, photoLimit: 80, voiceLimit: 60, videoLimit: 8, characterLimit: 24, memoryFacts: 40,
    features: ["Aion 2.0 Roleplay", "Все стили ответа", "80 фото, 60 голосовых, 8 видео", "24 пары и 40 фактов памяти"],
  },
  {
    id: "ultimate", name: "Ultimate", icon: "layers", monthlyStars: 999, yearlyStars: 9999,
    messageLimit: 9999, photoLimit: 150, voiceLimit: 100, videoLimit: 16, characterLimit: 999, memoryFacts: 60,
    features: ["Все модели без переключательных лимитов", "Максимальный приоритет генерации", "150 фото, 100 голосовых, 16 видео", "Безлимит пар и максимальная память"],
    badge: "Максимум",
  },
];

export const planById = Object.fromEntries(plans.map((plan) => [plan.id, plan])) as Record<PlanId, Plan>;

export const models: { id: ModelId; name: string; note: string; icon: IconId; required: PlanId }[] = [
  { id: "qwen", name: "Qwen3 235B MoE", note: "Сбалансированный диалог", icon: "sparkle", required: "free" },
  { id: "gemini", name: "Gemini 3.1 Flash Lite", note: "Быстрый и живой ответ", icon: "wand", required: "vip" },
  { id: "grok", name: "Grok 4.1 Fast", note: "Instant-режим", icon: "bolt", required: "vip" },
  { id: "aion", name: "Aion 2.0 Roleplay", note: "Глубокая ролевая сцена", icon: "film", required: "elite" },
];

export const responseStyles: { id: ResponseStyleId; name: string; description: string; icon: IconId; required: PlanId }[] = [
  { id: "standard", name: "Стандартный", description: "Естественно и сбалансированно", icon: "sparkle", required: "free" },
  { id: "conversational", name: "Разговорный", description: "Живой бытовой диалог", icon: "message", required: "basic" },
  { id: "relaxed", name: "Раскованно", description: "Смелее и эмоциональнее", icon: "smile", required: "premium" },
  { id: "short", name: "Короткие реплики", description: "Быстрые ответы без полотен", icon: "bolt", required: "premium" },
  { id: "cinematic", name: "Кинематографичный", description: "Сцены, детали и атмосфера", icon: "film", required: "elite" },
];

export type ShopCategory = "extra" | "clothes" | "fantasy" | "accessories" | "toys" | "fetish" | "appearance";
export type ShopItem = {
  id: string;
  category: ShopCategory;
  title: string;
  description: string;
  art: IconId;
  price: number;
  required: PlanId;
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
  { id: "photo25", category: "extra", title: "25 фото", description: "Дополнительные генерации фото", art: "image", price: 160, required: "free" },
  { id: "photo100", category: "extra", title: "100 фото", description: "Большой пакет генераций", art: "image", price: 490, required: "basic" },
  { id: "voice_pack", category: "extra", title: "20 голосовых", description: "Дополнительные голосовые ответы", art: "mic", price: 220, required: "basic" },
  { id: "instant", category: "extra", title: "Приоритет на 30 дней", description: "Ответы и генерации вне общей очереди", art: "bolt", price: 450, required: "vip" },
  { id: "micro_bikini", category: "clothes", title: "Micro Bikini", description: "Смелый пляжный образ", art: "shirt", price: 180, required: "basic", preview: true },
  { id: "lingerie", category: "clothes", title: "Lingerie Set", description: "Кружевной комплект", art: "shirt", price: 250, required: "basic", preview: true },
  { id: "bunny", category: "clothes", title: "Bunny Suit", description: "Костюм для игровой сцены", art: "sparkle", price: 240, required: "premium", preview: true },
  { id: "maid", category: "clothes", title: "Maid Outfit", description: "Классический образ горничной", art: "shirt", price: 200, required: "basic", preview: true },
  { id: "nurse", category: "clothes", title: "Nurse Uniform", description: "Ролевой медицинский образ", art: "heart", price: 220, required: "premium", preview: true },
  { id: "elf", category: "fantasy", title: "Elven Night", description: "Лунная сцена в эльфийском лесу", art: "moon", price: 260, required: "basic" },
  { id: "vampire", category: "fantasy", title: "Vampire Ball", description: "Бал в готическом дворце", art: "wand", price: 320, required: "premium" },
  { id: "kemono", category: "accessories", title: "Kemonomimi", description: "Ушки и хвостик персонажа", art: "sparkle", price: 160, required: "basic", preview: true },
  { id: "piercing", category: "accessories", title: "Navel Piercing", description: "Акцент для нового образа", art: "gem", price: 100, required: "free", preview: true },
  { id: "massage", category: "toys", title: "Massage Scene", description: "Расслабляющий взрослый сценарий", art: "leaf", price: 180, required: "premium" },
  { id: "roleplay_box", category: "toys", title: "Roleplay Box", description: "Набор реквизита для сценариев", art: "box", price: 280, required: "vip" },
  { id: "bdsm_light", category: "fetish", title: "BDSM Light", description: "Мягкая игровая динамика с границами", art: "lock", price: 300, required: "premium" },
  { id: "foot_focus", category: "fetish", title: "Foot Focus", description: "Фокус на эстетике ног", art: "user", price: 200, required: "premium" },
  { id: "yuri", category: "fetish", title: "Yuri Story", description: "Романтический сценарий девушка × девушка", art: "heart", price: 240, required: "premium" },
  { id: "cosplay", category: "appearance", title: "Cosplay RP", description: "Новый образ и ролевая подача", art: "palette", price: 250, required: "basic", preview: true },
  { id: "voice_design", category: "appearance", title: "Дизайн голоса", description: "Настройка тембра и манеры речи", art: "mic", price: 600, required: "vip" },
];

export const planRank = (plan: PlanId) => PLAN_ORDER.indexOf(plan);
export const hasPlan = (current: PlanId, required: PlanId) => planRank(current) >= planRank(required);
