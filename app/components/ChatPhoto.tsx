"use client";

import { useEffect, useRef, useState } from "react";

import { AppIcon, CoinIcon } from "../icons";
import { PHOTO_UNLOCK_COST } from "../product-data";
import type { ChatPhoto } from "../lib/types";

/** Photo message: blurred preview with an unlock button, or the open photo (tap = fullscreen). The caption sits under it. */
export function PhotoBubble({ photo, busy, onOpen, onView }: { photo: ChatPhoto; busy: boolean; onOpen: () => void; onView: () => void }) {
  const [failed, setFailed] = useState(false);
  const [reveal, setReveal] = useState(false);
  const wasLocked = useRef(photo.locked);
  // Locked -> open: let the sharp photo come out of the blur.
  useEffect(() => {
    if (wasLocked.current && !photo.locked) {
      setReveal(true);
      const timer = window.setTimeout(() => setReveal(false), 900);
      wasLocked.current = false;
      return () => window.clearTimeout(timer);
    }
    wasLocked.current = photo.locked;
  }, [photo.locked]);
  useEffect(() => { setFailed(false); }, [photo.url]);
  const price = photo.price ?? PHOTO_UNLOCK_COST;
  return (
    <div className="pmsg">
      <div className="pbubble">
        {failed ? <span className="ph" aria-hidden="true" /> : (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={reveal ? "reveal" : undefined} src={photo.url} alt={photo.locked ? "" : photo.caption || "Фото"} onError={() => setFailed(true)} />
        )}
        {photo.locked ? (
          <button className="punlock" disabled={busy} onClick={onOpen} aria-label={`Открыть фото за ${price} монет`}>
            <span className="punlock-pill">
              <AppIcon id="lock" size={16} />
              <span className="num">{busy ? "Открываю…" : <>Открыть · {price} <CoinIcon size={14} /></>}</span>
            </span>
          </button>
        ) : (
          <button className="pview" onClick={onView} aria-label="Открыть фото на весь экран" />
        )}
      </div>
      {photo.caption && <p className="pcap">{photo.caption}</p>}
    </div>
  );
}

export function PhotoViewer({ photo, onClose }: { photo: ChatPhoto; onClose: () => void }) {
  // Pinch to zoom, double-tap to toggle 2.5×, drag to pan while zoomed, tap to close when not zoomed.
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; scale: number; x: number; y: number; px: number; py: number; moved: boolean; lastTap: number }>({ dist: 0, scale: 1, x: 0, y: 0, px: 0, py: 0, moved: false, lastTap: 0 });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const clamp = (scale: number) => Math.min(4, Math.max(1, scale));
  const spread = () => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onDown = (event: React.PointerEvent) => {
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    g.dist = spread(); g.scale = view.scale; g.x = view.x; g.y = view.y; g.px = event.clientX; g.py = event.clientY; g.moved = false;
  };
  const onMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const g = gesture.current;
    if (pointers.current.size >= 2 && g.dist > 0) {
      g.moved = true;
      const scale = clamp(g.scale * (spread() / g.dist));
      setView((v) => ({ scale, x: scale === 1 ? 0 : v.x, y: scale === 1 ? 0 : v.y }));
    } else if (view.scale > 1) {
      const dx = event.clientX - g.px, dy = event.clientY - g.py;
      if (Math.abs(dx) + Math.abs(dy) > 4) g.moved = true;
      setView((v) => ({ ...v, x: g.x + dx, y: g.y + dy }));
    } else if (Math.abs(event.clientX - g.px) + Math.abs(event.clientY - g.py) > 8) {
      g.moved = true;
    }
  };
  const onUp = (event: React.PointerEvent) => {
    pointers.current.delete(event.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) { g.dist = spread(); g.scale = view.scale; return; }
    if (g.moved) return;
    const now = Date.now();
    if (now - g.lastTap < 280) {  // double tap
      g.lastTap = 0;
      setView((v) => (v.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 }));
      return;
    }
    g.lastTap = now;
    window.setTimeout(() => { if (gesture.current.lastTap === now && view.scale === 1) onClose(); }, 290);
  };
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Фото">
      <div className="viewer-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={photo.url} alt={photo.caption || "Фото"} draggable={false}
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
      </div>
      <button className="icon-btn glass viewer-close" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
      {view.scale === 1 && <p className="viewer-hint">Два касания — приблизить</p>}
    </div>
  );
}
