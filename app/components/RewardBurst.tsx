"use client";

import { useEffect, useRef, useState } from "react";
import { BoltIcon, CoinIcon } from "../icons";

export type RewardCurrency = "energy" | "coins";
export type RewardLine = { amount: number; currency: RewardCurrency };
/** `celebrate({ amount, currency, from? })` — or an array of them for one merged burst. */
export type CelebrateInput = (RewardLine & { from?: DOMRect | null }) | (RewardLine & { from?: DOMRect | null })[];
export type Celebrate = (input: CelebrateInput) => void;
export type Burst = { id: number; lines: RewardLine[]; from?: DOMRect | null; before: { energy: number; coins: number } };

/** Sums amounts per currency (energy first), dropping empty lines. */
export function mergeLines(lines: RewardLine[]): RewardLine[] {
  const out: RewardLine[] = [];
  for (const currency of ["energy", "coins"] as const) {
    const amount = lines.filter((line) => line.currency === currency).reduce((sum, line) => sum + (line.amount > 0 ? line.amount : 0), 0);
    if (amount > 0) out.push({ amount, currency });
  }
  return out;
}

const LABEL: Record<RewardCurrency, string> = { energy: "энергии", coins: "монет" };
const Icon = ({ currency, size }: { currency: RewardCurrency; size: number }) => (currency === "energy" ? <BoltIcon size={size} /> : <CoinIcon size={size} />);
const ease = (t: number) => 1 - Math.pow(1 - t, 3);

const T_TOTAL = 1400;
const T_SPAWN = 180;
const T_OUT = 250; // outward burst
const T_FLY = 480; // flight into the pill

/** rAF number tween written straight to the DOM (no React re-render per frame). */
function useTween(ref: React.RefObject<HTMLElement | null>, from: number, to: number, delay: number, duration: number) {
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    node.textContent = String(from);
    let raf = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / duration));
      node.textContent = String(Math.round(from + (to - from) * ease(t)));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [ref, from, to, delay, duration]);
}

function Count({ to, reduced }: { to: number; reduced: boolean }) {
  const ref = useRef<HTMLElement>(null);
  useTween(ref, 0, to, reduced ? 0 : 120, reduced ? 280 : 560);
  return <b ref={ref} className="rb-num">0</b>;
}

/** Duplicate of the header pill drawn above any open sheet; counts from the old balance to the server's new one. */
function GhostPill({ rect, before, energy, coins, landAt }: { rect: DOMRect; before: { energy: number; coins: number }; energy: number; coins: number; landAt: number }) {
  const pill = useRef<HTMLDivElement>(null);
  const e = useRef<HTMLElement>(null);
  const c = useRef<HTMLElement>(null);
  useTween(e, before.energy, energy, landAt, 420);
  useTween(c, before.coins, coins, landAt, 420);
  useEffect(() => {
    const node = pill.current;
    if (!node?.animate) return;
    const anim = node.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.12)", offset: 0.4 }, { transform: "scale(1)" }],
      { duration: 380, delay: landAt, easing: "cubic-bezier(0.34, 1.35, 0.64, 1)", fill: "backwards" },
    );
    return () => anim.cancel();
  }, [landAt]);
  return (
    <div ref={pill} className="balance-pill rb-ghost" style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height, justifyContent: "center" }} aria-hidden="true">
      <BoltIcon size={14} /><b ref={e}>{before.energy}</b>
      <i className="sep">·</i>
      <CoinIcon size={14} /><b ref={c}>{before.coins}</b>
    </div>
  );
}

export function RewardBurst({ burst, energy, coins, onDone }: { burst: Burst; energy: number; coins: number; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const fly = useRef<HTMLDivElement>(null);
  const [reduced] = useState(() => typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches));
  const [pillRect, setPillRect] = useState<DOMRect | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const closing = useRef(false);
  const timer = useRef(0);

  const single = burst.lines.length === 1 ? burst.lines[0].currency : null;
  const particleCurrencies = burst.lines.map((line) => line.currency);
  const landAt = reduced ? 0 : T_SPAWN + T_OUT + T_FLY - 60;

  useEffect(() => {
    window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.("success");
    const pill = document.querySelector<HTMLElement>(".topbar .balance-pill");
    if (pill && !reduced) setPillRect(pill.getBoundingClientRect());
  }, [reduced]);

  function close(fast: boolean) {
    if (closing.current) return;
    closing.current = true;
    window.clearTimeout(timer.current);
    const node = root.current;
    if (!node?.animate) { done.current(); return; }
    const out = node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: fast ? 120 : 180, easing: "ease-out", fill: "forwards" });
    out.onfinish = () => done.current();
  }

  useEffect(() => {
    closing.current = false;
    timer.current = window.setTimeout(() => close(false), reduced ? 1000 : T_TOTAL - 180);
    const anims: Animation[] = [];
    const run = (el: Element | null, frames: Keyframe[], options: KeyframeAnimationOptions) => { if (el?.animate) anims.push(el.animate(frames, { fill: "both", ...options })); };
    const rootEl = root.current;
    const cardEl = card.current;
    run(rootEl?.querySelector(".rb-dim") ?? null, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: "ease-out" });
    run(cardEl, reduced
      ? [{ opacity: 0 }, { opacity: 1 }]
      : [{ opacity: 0, transform: "scale(0.8)" }, { opacity: 1, transform: "scale(1)" }],
    { duration: reduced ? 160 : 380, easing: "cubic-bezier(0.34, 1.45, 0.64, 1)" });
    if (!reduced) {
      run(rootEl?.querySelector(".rb-glow") ?? null, [{ opacity: 0, transform: "scale(0.6)" }, { opacity: 1, transform: "scale(1)", offset: 0.4 }, { opacity: 0.35, transform: "scale(1.25)" }], { duration: 1000, easing: "ease-out" });
      const cr = cardEl?.getBoundingClientRect();
      const origin = burst.from && burst.from.width ? { x: burst.from.left + burst.from.width / 2, y: burst.from.top + burst.from.height / 2 } : cr ? { x: cr.left + cr.width / 2, y: cr.top + cr.height / 2 } : { x: innerWidth / 2, y: innerHeight / 2 };
      const pill = document.querySelector<HTMLElement>(".topbar .balance-pill");
      const icons = pill ? pill.querySelectorAll("svg") : [];
      const count = Math.min(12, Math.max(8, 7 + Math.round(Math.log2(burst.lines.reduce((s, l) => s + l.amount, 1)) )));
      Array.from(fly.current?.children ?? []).forEach((el, i) => {
        if (i >= count) return;
        const currency = particleCurrencies[i % particleCurrencies.length];
        const target = icons[currency === "energy" ? 0 : 1]?.getBoundingClientRect() ?? pill?.getBoundingClientRect();
        const end = target ? { x: target.left + target.width / 2, y: target.top + target.height / 2 } : { x: innerWidth - 56, y: 40 };
        const angle = (i / count) * Math.PI * 2 + (i % 2 ? 0.25 : -0.2);
        const radius = 70 + (i % 3) * 22;
        const mid = { x: origin.x + Math.cos(angle) * radius, y: origin.y + Math.sin(angle) * radius };
        const bend = { x: (mid.x + end.x) / 2 + (i % 2 ? 60 : -60), y: (mid.y + end.y) / 2 + 40 };
        const delay = T_SPAWN + (i % 4) * 28;
        const total = T_OUT + T_FLY;
        const frames: Keyframe[] = [];
        const steps = 18;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps; const time = t * total; let x: number; let y: number; let scale: number;
          if (time <= T_OUT) { const u = ease(time / T_OUT); x = origin.x + (mid.x - origin.x) * u; y = origin.y + (mid.y - origin.y) * u; scale = 0.4 + 0.8 * u; }
          else { const u = ((time - T_OUT) / T_FLY) ** 1.7; x = (1 - u) ** 2 * mid.x + 2 * (1 - u) * u * bend.x + u * u * end.x; y = (1 - u) ** 2 * mid.y + 2 * (1 - u) * u * bend.y + u * u * end.y; scale = 1.2 - 0.75 * u; }
          const opacity = s === 0 ? 0 : s === steps ? 0 : 1;
          frames.push({ transform: `translate3d(${x}px, ${y}px, 0) translate(-50%, -50%) scale(${scale})`, opacity, offset: t });
        }
        run(el, frames, { duration: total, delay, easing: "linear" });
      });
      run(cardEl, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(0.96)" }], { duration: 160, delay: T_TOTAL - 340, easing: "ease-in", fill: "forwards" });
    }
    return () => { window.clearTimeout(timer.current); anims.forEach((a) => a.cancel()); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [burst.id]);

  const accessibleLabel = `Получено: ${burst.lines.map((l) => `${l.amount} ${LABEL[l.currency]}`).join(", ")}`;
  return (
    <div ref={root} className="rb" role="status" aria-label={accessibleLabel} onClick={() => close(true)}>
      <div className="rb-dim" />
      {!reduced && <div className="rb-glow" aria-hidden="true" />}
      <div ref={card} className="rb-card" key={burst.id}>
        {burst.lines.map((line) => (
          <div className="rb-line" key={line.currency}>
            <span className="rb-ic"><Icon currency={line.currency} size={single ? 32 : 26} /></span>
            <span className="rb-plus">+<Count to={line.amount} reduced={reduced} /></span>
            <span className="rb-label">{LABEL[line.currency]}</span>
          </div>
        ))}
      </div>
      {!reduced && (
        <div ref={fly} className="rb-fly" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => <span className="rb-p" key={i}><Icon currency={particleCurrencies[i % particleCurrencies.length]} size={16} /></span>)}
        </div>
      )}
      {pillRect && <GhostPill rect={pillRect} before={burst.before} energy={energy} coins={coins} landAt={landAt} />}
    </div>
  );
}
