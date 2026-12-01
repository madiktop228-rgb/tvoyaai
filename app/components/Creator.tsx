"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Character } from "../characters";
import { AppIcon, CoinIcon } from "../icons";
import { callApi } from "../lib/api";
import type { CustomEntry } from "../lib/registry";
import type { Story } from "../stories";
import { Pic, SectionHead } from "./common";

/* ---------- Types (shape of app/prompts/creator.json and the draft in app/creator.py) ---------- */

type Opt = { id: string; label: string; image?: string; color?: string; hint?: string };
type SingleKey = "style" | "type" | "age_range" | "eyes" | "hair_color" | "hair_length" | "hair_style" | "body" | "bust" | "hips" | "height" | "relation" | "format" | "heat" | "leads";
type MultiKey = "features" | "traits" | "turn_ons";
type StoryField = "who" | "where" | "start";
type Draft = Record<SingleKey, string> & Record<MultiKey, string[]> & {
  mode: string; own_story: Record<StoryField, string>; name: string; appearance_text: string; template_id: string; age?: number; name_random?: boolean;
};
type Template = { id: string; title: string; subtitle: string; image: string; style: string; draft: Partial<Draft> };
type Options = {
  price: number;
  limits: { max_traits: number; max_turn_ons: number; max_features: number; name_max: number; story_field_max: number; appearance_text_max: number };
  styles: Opt[]; types: Record<string, Opt[]>; ages: Opt[]; eyes: Opt[]; hair_colors: Opt[]; hair_lengths: Opt[]; hair_styles: Opt[];
  bodies: Opt[]; busts: Opt[]; hips: Opt[]; heights: Opt[]; features: Opt[]; traits: Opt[]; relations: Opt[]; formats: Opt[];
  heats: Opt[]; leads: Opt[]; turn_ons: Opt[]; defaults: Record<string, Draft>; templates: Template[];
};
type Created = { character: CustomEntry & Character; stories: Story[]; coins: number };

const DRAFT_KEY = "tvoya:creator:draft:v1";
const TOTAL = 7;
const NAMES = ["Алиса", "Вика", "Диана", "Ева", "Кира", "Лика", "Мира", "Нина", "Рада", "Софи", "Тая", "Яна", "Милена", "Ариана", "Эмилия", "Злата", "Лея", "Амина"];
const pick = <T,>(items: T[]) => items[Math.floor(Math.random() * items.length)];
const labelOf = (list: Opt[] | undefined, id: string) => list?.find((item) => item.id === id)?.label ?? "";
/** Field named in a server 422 -> wizard step that owns it. */
const stepOfField = (field?: string) => (!field ? 7 : field === "name" ? 7 : field === "appearance_text" || field === "age" ? 2 : field.startsWith("own_story") || field === "relation" ? 5 : 7);

type Saved = { draft: Draft; step: number };

function readSaved(): Saved | null {
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null") as Saved | null;
    return raw && raw.draft && typeof raw.step === "number" ? raw : null;
  } catch { return null; }
}

/* ---------- Small controls ---------- */

function PhotoTiles({ items, value, onPick, sizes = "33vw", label }: { items: Opt[]; value: string; onPick: (id: string) => void; sizes?: string; label: string }) {
  return (
    <div className="ptiles" role="radiogroup" aria-label={label}>
      {items.map((item) => (
        <button key={item.id} role="radio" aria-checked={item.id === value} className={item.id === value ? "ptile selected" : "ptile"} onClick={() => onPick(item.id)}>
          {item.image && <Pic src={item.image} fallback={item.label.slice(0, 1)} sizes={sizes} />}
          <span className="scrim" />
          <span className="ptile-label">{item.label}</span>
          {item.id === value && <span className="ptile-check"><AppIcon id="check" size={14} /></span>}
        </button>
      ))}
    </div>
  );
}

function ColorDots({ items, value, onPick, label }: { items: Opt[]; value: string; onPick: (id: string) => void; label: string }) {
  return (
    <div className="dots" role="radiogroup" aria-label={label}>
      {items.map((item) => (
        <button key={item.id} role="radio" aria-checked={item.id === value} aria-label={item.label} className={item.id === value ? "dotbtn selected" : "dotbtn"} onClick={() => onPick(item.id)}>
          <i style={{ background: item.color }} />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}

function Chips({ items, value, onPick, label }: { items: Opt[]; value: string | string[]; onPick: (id: string) => void; label: string }) {
  const has = (id: string) => (Array.isArray(value) ? value.includes(id) : value === id);
  return (
    <div className="chips wrap" role="group" aria-label={label}>
      {items.map((item) => (
        <button key={item.id} className={has(item.id) ? "chip active" : "chip"} aria-pressed={has(item.id)} onClick={() => onPick(item.id)}>{item.label}</button>
      ))}
    </div>
  );
}

/* ---------- Wizard ---------- */

export function Creator({ coins, onClose, onShop, onCreated, toast, applyCoins }: {
  coins: number; onClose: () => void; onShop: () => void; onCreated: (created: Created) => void; toast: (text: string) => void; applyCoins: (coins: number) => void;
}) {
  const [options, setOptions] = useState<Options | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [step, setStep] = useState(0);
  const [templates, setTemplates] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState<{ step: number; message: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    setLoadFailed(false);
    const result = await callApi<Options>("creator/options");
    if (!result.ok || !result.data.defaults) { setLoadFailed(true); return; }
    const data = result.data as Options;
    setOptions(data);
    const local = readSaved();
    const remote = await callApi<{ draft: Partial<Draft> | null }>("creator/draft/get");
    if (local) setSaved(local);
    else if (remote.ok && remote.data.draft && Object.keys(remote.data.draft).length) {
      const base = data.defaults[remote.data.draft.style || "realistic"] ?? data.defaults.realistic;
      setSaved({ draft: { ...base, ...remote.data.draft } as Draft, step: 1 });
    }
  }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); }, [step, templates]);

  const persist = (next: Draft, at: number) => {
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ draft: next, step: at })); } catch { /* storage unavailable */ }
    void callApi("creator/draft", { draft: next });
  };
  const goTo = (at: number, current = draft) => {
    if (current && at >= 1) persist(current, at);
    setProblem(null); setStep(at);
  };
  const start = (next: Draft, at = 1) => { setDraft(next); setTemplates(false); persist(next, at); setStep(at); setProblem(null); };

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => (current ? { ...current, [key]: value } : current));
  const setSingle = (key: SingleKey, value: string) => setDraft((current) => {
    if (!current || !options) return current;
    const next = { ...current, [key]: value } as Draft;
    if (key === "age_range") delete next.age; // a template's exact age no longer applies
    if (key === "style" && value !== current.style) {
      const base = options.defaults[value] ?? current;
      next.type = base.type; next.hair_color = base.hair_color; next.hair_style = base.hair_style;
    }
    return next;
  });
  const toggle = (key: MultiKey, id: string, max: number) => {
    if (!draft) return;
    const current = draft[key];
    if (current.includes(id)) return set(key, current.filter((item) => item !== id));
    if (current.length >= max) return toast(`Не больше ${max}`);
    set(key, [...current, id]);
  };
  const storyField = (key: StoryField, value: string) => setDraft((current) => (current ? { ...current, own_story: { ...current.own_story, [key]: value } } : current));
  const randomLook = () => {
    if (!draft || !options) return;
    setDraft({ ...draft, type: pick(options.types[draft.style]).id, age_range: pick(options.ages).id, eyes: pick(options.eyes).id, age: undefined });
  };

  async function create() {
    if (!draft || !options || creating) return;
    // The server is the source of truth for the balance (it may have changed since /me); it answers 402 if short.
    persist(draft, step);
    setCreating(true); setProblem(null);
    const { age, ...rest } = draft;
    const result = await callApi<{ character?: Created["character"]; stories?: Story[]; coins?: number; field?: string }>("creator/create", { draft: age ? draft : rest });
    const data = result.data;
    if (result.ok && data.character && data.stories) {
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* storage unavailable */ }
      if (typeof data.coins === "number") applyCoins(data.coins);
      return onCreated({ character: data.character, stories: data.stories, coins: data.coins ?? coins });
    }
    setCreating(false);
    if (typeof data.coins === "number") applyCoins(data.coins);
    if (result.status === 402) { toast("Не хватает монет"); return onShop(); }
    if (result.status === 422 || data.code === "unsafe") {
      const at = stepOfField(data.field);
      setProblem({ step: at, message: data.error || "Поправь описание и попробуй снова" });
      return setStep(at);
    }
    if (result.status === 502 && data.code === "llm") return toast("Не получилось, монеты вернули");
    if (result.status === 429) return toast(data.error || "Героиня уже создаётся. Подождите немного");
    if (result.status === 400 && data.field) { const at = stepOfField(data.field); setProblem({ step: at, message: data.error || "Проверь поле" }); return setStep(at); }
    toast(data.error || "Не получилось, попробуй ещё раз");
  }

  const back = () => {
    if (creating) return;
    if (templates) return setTemplates(false);
    if (step <= 1) { if (draft && step === 1) persist(draft, 1); return step === 0 ? onClose() : setStep(0); }
    goTo(step - 1);
  };

  /* ----- waiting screen ----- */
  if (creating && draft && options) {
    const avatar = options.types[draft.style]?.find((item) => item.id === draft.type)?.image;
    return (
      <div className="cr" role="dialog" aria-modal="true" aria-label="Создаём героиню">
        <div className="cr-wait" aria-live="polite">
          <span className="cr-wait-ava">{avatar && <Pic src={avatar} sizes="128px" />}</span>
          <h2>Пишем её историю…</h2>
          <p>Характер, первая встреча и три истории. Это займёт до минуты</p>
        </div>
      </div>
    );
  }

  return (
    <div className="cr" role="dialog" aria-modal="true" aria-label="Новая героиня">
      <header className="cr-head">
        <div className="cr-head-in">
          <button className="icon-btn ghost" aria-label="Назад" onClick={back}><AppIcon id="back" size={22} /></button>
          <h1>Новая героиня</h1>
          {step >= 1 && <span className="cr-count num">{step}/{TOTAL}</span>}
        </div>
        {step >= 1 && (
          <div className="cr-progress" role="progressbar" aria-valuemin={1} aria-valuemax={TOTAL} aria-valuenow={step} aria-label={`Шаг ${step} из ${TOTAL}`}>
            {Array.from({ length: TOTAL }, (_, index) => <i key={index} className={index < step ? "on" : ""} />)}
          </div>
        )}
      </header>

      <div className="cr-body" ref={bodyRef}>
        {!options ? (
          <div className="empty">
            {loadFailed ? (<><p>Не удалось загрузить конструктор</p><button className="btn secondary" onClick={() => void load()}>Повторить</button></>) : <p>Загружаю…</p>}
          </div>
        ) : step === 0 && !templates ? (
          <StepStart options={options} saved={saved}
            onOwn={() => start({ ...options.defaults.realistic, mode: "tiles" })}
            onWords={() => start({ ...options.defaults.realistic, mode: "words" })}
            onTemplates={() => setTemplates(true)}
            onResume={() => { if (saved) { setDraft({ ...(options.defaults[saved.draft.style] ?? options.defaults.realistic), ...saved.draft }); setStep(Math.min(Math.max(saved.step, 1), TOTAL)); } }} />
        ) : templates ? (
          <StepTemplates options={options} onPick={(tpl) => start({ ...(options.defaults[tpl.style] ?? options.defaults.realistic), ...tpl.draft, mode: "template", template_id: tpl.id } as Draft)} />
        ) : draft ? (
          <>
            {problem && problem.step === step && <p className="cr-problem" role="alert">{problem.message}</p>}
            {step === 1 && <StepStyle options={options} draft={draft} setSingle={setSingle} />}
            {step === 2 && <StepLook options={options} draft={draft} setSingle={setSingle} onRandom={randomLook} onText={(value) => set("appearance_text", value)} />}
            {step === 3 && <StepHair options={options} draft={draft} setSingle={setSingle} />}
            {step === 4 && <StepBody options={options} draft={draft} setSingle={setSingle} toggle={toggle} />}
            {step === 5 && <StepCharacter options={options} draft={draft} setSingle={setSingle} toggle={toggle} onStory={storyField} />}
            {step === 6 && <StepHeat options={options} draft={draft} setSingle={setSingle} toggle={toggle} />}
            {step === 7 && <StepFinish options={options} draft={draft} onName={(value) => setDraft({ ...draft, name: value, name_random: false })} onEdit={(at) => goTo(at)} />}
          </>
        ) : null}
      </div>

      {options && draft && step >= 1 && !templates && (
        <div className="cr-bar">
          {step < TOTAL ? (
            <button className="btn primary block" onClick={() => goTo(step + 1)}>Дальше →</button>
          ) : (
            <button className="btn primary block" onClick={() => void create()}>Оживить героиню · <span className="num">{options.price}</span> <CoinIcon size={16} /></button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------- Steps ---------- */

type StepProps = { options: Options; draft: Draft; setSingle: (key: SingleKey, value: string) => void };
type ToggleProps = { toggle: (key: MultiKey, id: string, max: number) => void };

function Title({ title, text }: { title: string; text?: string }) {
  return (
    <div className="cr-title">
      <h2>{title}</h2>
      {text && <p className="note">{text}</p>}
    </div>
  );
}

function StepStart({ options, saved, onOwn, onWords, onTemplates, onResume }: { options: Options; saved: Saved | null; onOwn: () => void; onWords: () => void; onTemplates: () => void; onResume: () => void }) {
  return (
    <div className="cr-step">
      <Title title="Кого создаём?" text={`Собери героиню бесплатно. Платишь один раз в конце — ${options.price} монет.`} />
      {saved && (
        <button className="btn secondary block" onClick={onResume}>Продолжить черновик · шаг {Math.min(Math.max(saved.step, 1), TOTAL)}/{TOTAL}</button>
      )}
      <div className="cr-choices">
        <button className="cr-choice" onClick={onOwn}>
          <Pic src="/creator/real-brunette.jpg" sizes="50vw" />
          <span className="scrim" />
          <span className="cr-choice-copy"><b>Своя героиня</b><small>Внешность и характер плитками</small></span>
        </button>
        <button className="cr-choice" onClick={onTemplates}>
          <Pic src="/creator/tmpl-succubus.jpg" sizes="50vw" />
          <span className="scrim" />
          <span className="cr-choice-copy"><b>По шаблону</b><small>Готовые идеи, всё можно поменять</small></span>
        </button>
      </div>
      <button className="btn text block" onClick={onWords}>Описать словами</button>
    </div>
  );
}

function StepTemplates({ options, onPick }: { options: Options; onPick: (tpl: Template) => void }) {
  return (
    <div className="cr-step">
      <Title title="Выбери основу" text="Заполним все шаги — можно поменять что угодно" />
      <div className="tpls">
        {options.templates.map((tpl) => (
          <article key={tpl.id} className="tpl">
            <div className="tpl-photo">
              <Pic src={tpl.image} fallback={tpl.title.slice(0, 1)} sizes="50vw" />
              <span className="scrim" />
              <span className="tpl-copy"><b>{tpl.title}</b><small>{tpl.subtitle}</small></span>
            </div>
            <button className="btn secondary sm block" onClick={() => onPick(tpl)}>Взять за основу</button>
          </article>
        ))}
      </div>
    </div>
  );
}

function StepStyle({ options, draft, setSingle }: StepProps) {
  return (
    <div className="cr-step">
      <Title title="Стиль" text="Реализм или аниме — дальше плитки подстроятся" />
      <div className="cr-choices">
        {options.styles.map((style) => (
          <button key={style.id} role="radio" aria-checked={draft.style === style.id} className={draft.style === style.id ? "cr-choice selected" : "cr-choice"} onClick={() => setSingle("style", style.id)}>
            {style.image && <Pic src={style.image} sizes="50vw" />}
            <span className="scrim" />
            <span className="cr-choice-copy"><b>{style.label}</b></span>
            {draft.style === style.id && <span className="ptile-check"><AppIcon id="check" size={14} /></span>}
          </button>
        ))}
      </div>
    </div>
  );
}

function StepLook({ options, draft, setSingle, onRandom, onText }: StepProps & { onRandom: () => void; onText: (value: string) => void }) {
  return (
    <div className="cr-step">
      <Title title="Внешность" />
      {draft.mode === "words" && (
        <section className="sec">
          <SectionHead title="Опиши словами" />
          <label className="field area">
            <textarea aria-label="Описание внешности" rows={4} maxLength={options.limits.appearance_text_max} value={draft.appearance_text} onChange={(event) => onText(event.target.value)} placeholder="Например: высокая, строгий взгляд, тёмное каре, очки" />
          </label>
          <p className="note">Остальное можно выбрать плитками ниже</p>
        </section>
      )}
      <section className="sec">
        <SectionHead title="Типаж"><button className="link" onClick={onRandom}>Случайно</button></SectionHead>
        <PhotoTiles items={options.types[draft.style] ?? []} value={draft.type} onPick={(id) => setSingle("type", id)} label="Типаж" />
      </section>
      <section className="sec">
        <SectionHead title="Возраст" />
        <Chips items={options.ages} value={draft.age ? "" : draft.age_range} onPick={(id) => setSingle("age_range", id)} label="Возраст" />
        {draft.age ? <p className="note">Возраст из шаблона: {draft.age}. Выбери диапазон, чтобы поменять</p> : null}
      </section>
      <section className="sec">
        <SectionHead title="Цвет глаз" />
        <ColorDots items={options.eyes} value={draft.eyes} onPick={(id) => setSingle("eyes", id)} label="Цвет глаз" />
      </section>
    </div>
  );
}

function StepHair({ options, draft, setSingle }: StepProps) {
  return (
    <div className="cr-step">
      <Title title="Волосы" />
      <section className="sec">
        <SectionHead title="Цвет" />
        <ColorDots items={options.hair_colors} value={draft.hair_color} onPick={(id) => setSingle("hair_color", id)} label="Цвет волос" />
      </section>
      <section className="sec">
        <SectionHead title="Длина" />
        <Chips items={options.hair_lengths} value={draft.hair_length} onPick={(id) => setSingle("hair_length", id)} label="Длина волос" />
      </section>
      <section className="sec">
        <SectionHead title="Причёска" />
        <Chips items={options.hair_styles} value={draft.hair_style} onPick={(id) => setSingle("hair_style", id)} label="Причёска" />
      </section>
    </div>
  );
}

function StepBody({ options, draft, setSingle, toggle }: StepProps & ToggleProps) {
  return (
    <div className="cr-step">
      <Title title="Фигура" />
      <section className="sec"><SectionHead title="Телосложение" /><Chips items={options.bodies} value={draft.body} onPick={(id) => setSingle("body", id)} label="Телосложение" /></section>
      <section className="sec"><SectionHead title="Грудь" /><Chips items={options.busts} value={draft.bust} onPick={(id) => setSingle("bust", id)} label="Грудь" /></section>
      <section className="sec"><SectionHead title="Бёдра" /><Chips items={options.hips} value={draft.hips} onPick={(id) => setSingle("hips", id)} label="Бёдра" /></section>
      <section className="sec"><SectionHead title="Рост" /><Chips items={options.heights} value={draft.height} onPick={(id) => setSingle("height", id)} label="Рост" /></section>
      <section className="sec">
        <SectionHead title="Особенности"><span className="note">до {options.limits.max_features}</span></SectionHead>
        <Chips items={options.features} value={draft.features} onPick={(id) => toggle("features", id, options.limits.max_features)} label="Особенности" />
      </section>
    </div>
  );
}

function StepCharacter({ options, draft, setSingle, toggle, onStory }: StepProps & ToggleProps & { onStory: (key: StoryField, value: string) => void }) {
  const relation = options.relations.find((item) => item.id === draft.relation);
  const fields: { key: StoryField; label: string; placeholder: string }[] = [
    { key: "who", label: "Кто ты в истории", placeholder: "Например: новый сосед по этажу" },
    { key: "where", label: "Где вы", placeholder: "Например: лифт в старом доме, поздний вечер" },
    { key: "start", label: "С чего начинается", placeholder: "Например: лифт застрял между этажами" },
  ];
  return (
    <div className="cr-step">
      <Title title="Характер и встреча" />
      <section className="sec">
        <SectionHead title="Характер"><span className="note">до {options.limits.max_traits}</span></SectionHead>
        <Chips items={options.traits} value={draft.traits} onPick={(id) => toggle("traits", id, options.limits.max_traits)} label="Характер" />
      </section>
      <section className="sec">
        <SectionHead title="Кто она тебе" />
        <Chips items={options.relations} value={draft.relation} onPick={(id) => setSingle("relation", id)} label="Кто она тебе" />
        {relation?.hint && <p className="note">{relation.hint[0].toUpperCase() + relation.hint.slice(1)}</p>}
      </section>
      <section className="sec">
        <SectionHead title="Формат" />
        <Chips items={options.formats} value={draft.format} onPick={(id) => setSingle("format", id)} label="Формат" />
        <p className="note">Переписка — короткие сообщения. Ролевая — сцены с действиями</p>
      </section>
      <section className="sec">
        <SectionHead title="Своя история"><span className="note">необязательно</span></SectionHead>
        {fields.map((field) => (
          <label key={field.key} className="fld">
            <span className="note">{field.label}</span>
            <span className="field area">
              <textarea rows={2} maxLength={options.limits.story_field_max} value={draft.own_story[field.key]} onChange={(event) => onStory(field.key, event.target.value)} placeholder={field.placeholder} />
            </span>
          </label>
        ))}
        <p className="note">Если заполнить, первая история героини будет по ней</p>
      </section>
    </div>
  );
}

function StepHeat({ options, draft, setSingle, toggle }: StepProps & ToggleProps) {
  return (
    <div className="cr-step">
      <Title title="Насколько горячо" text="Задаёт, как быстро героиня переходит к откровенному. Всё только между взрослыми и по взаимному согласию." />
      <div className="opts" role="radiogroup" aria-label="Насколько горячо">
        {options.heats.map((heat) => (
          <button key={heat.id} role="radio" aria-checked={draft.heat === heat.id} className={draft.heat === heat.id ? "opt selected" : "opt"} onClick={() => setSingle("heat", heat.id)}>
            <span className="opt-body"><b>{heat.label}</b><small>{heat.hint}</small></span>
            {draft.heat === heat.id && <span className="ptile-check inline"><AppIcon id="check" size={14} /></span>}
          </button>
        ))}
      </div>
      <section className="sec">
        <SectionHead title="Кто ведёт" />
        <Chips items={options.leads} value={draft.leads} onPick={(id) => setSingle("leads", id)} label="Кто ведёт" />
      </section>
      <section className="sec">
        <SectionHead title="Что её заводит"><span className="note">до {options.limits.max_turn_ons}</span></SectionHead>
        <Chips items={options.turn_ons} value={draft.turn_ons} onPick={(id) => toggle("turn_ons", id, options.limits.max_turn_ons)} label="Что её заводит" />
      </section>
    </div>
  );
}

function StepFinish({ options, draft, onName, onEdit }: { options: Options; draft: Draft; onName: (value: string) => void; onEdit: (step: number) => void }) {
  const names = useMemo(() => NAMES, []);
  const list = (items: Opt[], ids: string[]) => ids.map((id) => labelOf(items, id)).filter(Boolean).join(", ");
  const age = draft.age ? `${draft.age}` : labelOf(options.ages, draft.age_range);
  const own = Object.values(draft.own_story).some(Boolean);
  const blocks: { step: number; title: string; lines: string[] }[] = [
    { step: 1, title: "Стиль", lines: [labelOf(options.styles, draft.style)] },
    { step: 2, title: "Внешность", lines: [[labelOf(options.types[draft.style], draft.type), age, `${labelOf(options.eyes, draft.eyes).toLowerCase()} глаза`].filter(Boolean).join(" · "), draft.appearance_text] },
    { step: 3, title: "Волосы", lines: [[labelOf(options.hair_colors, draft.hair_color), labelOf(options.hair_lengths, draft.hair_length), labelOf(options.hair_styles, draft.hair_style)].filter(Boolean).join(" · ")] },
    { step: 4, title: "Фигура", lines: [[labelOf(options.bodies, draft.body), `грудь: ${labelOf(options.busts, draft.bust).toLowerCase()}`, `бёдра: ${labelOf(options.hips, draft.hips).toLowerCase()}`, labelOf(options.heights, draft.height)].join(" · "), list(options.features, draft.features)] },
    { step: 5, title: "Характер и встреча", lines: [[list(options.traits, draft.traits), labelOf(options.relations, draft.relation), labelOf(options.formats, draft.format)].filter(Boolean).join(" · "), own ? "Своя история заполнена" : ""] },
    { step: 6, title: "Насколько горячо", lines: [[labelOf(options.heats, draft.heat), labelOf(options.leads, draft.leads)].join(" · "), list(options.turn_ons, draft.turn_ons)] },
  ];
  return (
    <div className="cr-step">
      <Title title="Почти готово" />
      <section className="sec">
        <SectionHead title="Имя" />
        <div className="field">
          <input aria-label="Имя героини" value={draft.name} maxLength={options.limits.name_max} onChange={(event) => onName(event.target.value.replace(/[^A-Za-zА-Яа-яЁё \-']/g, ""))} placeholder="Придумаем сами" />
          <button aria-label="Придумать имя" onClick={() => onName(pick(names.filter((name) => name !== draft.name)))}><AppIcon id="sparkle" size={20} /></button>
        </div>
      </section>
      <section className="sec">
        <SectionHead title="Сводка" />
        <div className="summary">
          {blocks.map((block) => (
            <div className="sum" key={block.step}>
              <div className="sum-body">
                <b>{block.title}</b>
                {block.lines.filter(Boolean).map((line, index) => <span className="note" key={index}>{line}</span>)}
              </div>
              <button className="link" onClick={() => onEdit(block.step)}>Изменить</button>
            </div>
          ))}
        </div>
      </section>
      <p className="note">Входит: характер, первая встреча, 3 истории, аватар</p>
    </div>
  );
}
