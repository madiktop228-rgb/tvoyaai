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
  return (
    <div className="viewer" role="dialog" aria-modal="true" aria-label="Фото" onClick={onClose}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt={photo.caption || "Фото"} />
      <button className="icon-btn glass viewer-close" aria-label="Закрыть" onClick={onClose}><AppIcon id="close" size={20} /></button>
    </div>
  );
}
