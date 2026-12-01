"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { Character } from "../characters";
import { AppIcon, BoltIcon, CoinIcon } from "../icons";
import type { Currency } from "../product-data";
import { mediaUrl } from "../lib/api";

/** Image with a calm placeholder (initial on --surface-2) when the file is missing or fails to load. Fills its positioned parent. */
export function Pic({ src, fallback = "", sizes, priority, position, alt = "" }: { src: string; fallback?: string; sizes: string; priority?: boolean; position?: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // An error that fired before hydration never reaches onError: re-check the element once mounted.
  useEffect(() => { const el = ref.current; if (el && el.complete && el.naturalWidth === 0) setFailed(true); }, []);
  useEffect(() => { setFailed(false); }, [src]);
  const url = mediaUrl(src);
  return (
    <span className="photo">
      {failed ? (
        <span className="ph" role={alt ? "img" : undefined} aria-label={alt || undefined} aria-hidden={alt ? undefined : true}>{fallback}</span>
      ) : (
        <Image ref={ref} src={url} alt={alt} fill sizes={sizes} priority={priority} unoptimized={url.startsWith("/api/")} style={position ? { objectPosition: position } : undefined} onError={() => setFailed(true)} />
      )}
    </span>
  );
}

export function Photo({ character, sizes, priority, position, alt = "" }: { character: Character; sizes: string; priority?: boolean; position?: string; alt?: string }) {
  return <Pic src={character.image} fallback={character.name.slice(0, 1)} sizes={sizes} priority={priority} position={position} alt={alt} />;
}

export function Avatar({ character, size = 48 }: { character: Character; size?: number }) {
  return <span className="ava" style={size === 48 ? undefined : { width: size, height: size }}><Photo character={character} sizes={`${size}px`} /></span>;
}

export function SectionHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="sh">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function Balances({ energy, coins }: { energy: number; coins: number }) {
  return (
    <div className="balances" role="group" aria-label="Баланс">
      <div className="balance"><span className="big"><BoltIcon size={22} />{energy}</span><small>Энергия</small></div>
      <div className="balance"><span className="big"><CoinIcon size={22} />{coins}</span><small>Монеты</small></div>
    </div>
  );
}

export function CurrencyIcon({ currency, size = 16 }: { currency: Currency; size?: number }) {
  return currency === "energy" ? <BoltIcon size={size} /> : <CoinIcon size={size} />;
}

/** Full-screen sheet with a back button: the shop and the tasks live in it. */
export function FullSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fs" role="dialog" aria-modal="true" aria-label={title}>
      <header className="fs-head">
        <button className="icon-btn ghost" aria-label="Назад" onClick={onClose}><AppIcon id="back" size={22} /></button>
        <h1>{title}</h1>
      </header>
      <div className="fs-body">{children}</div>
    </div>
  );
}
