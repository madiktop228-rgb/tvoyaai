"use client";

import { useEffect, useRef, useState } from "react";

import { REACTIONS } from "../lib/chat";

export type MenuTarget = { messageId: string; text: string; mine: boolean; reactions: string[]; last: boolean };

/** Bottom sheet with message actions: reactions, reply, copy, and (on her messages) rewind / another answer. */
export function MessageMenu({ target, onClose, onReact, onReply, onCopy, onRewind, onRegenerate }: {
  target: MenuTarget; onClose: () => void; onReact: (emoji: string) => void; onReply: () => void; onCopy: () => void; onRewind: () => void; onRegenerate: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const openedAt = useRef(0);
  useEffect(() => {
    openedAt.current = Date.now();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  // The finger that opened the menu lifts over the overlay: ignore that first tap.
  const dismiss = () => { if (Date.now() - openedAt.current > 350) onClose(); };
  return (
    <div className="mm" role="presentation" onClick={dismiss} onContextMenu={(event) => event.preventDefault()}>
      <div className="mm-sheet" role="dialog" aria-modal="true" aria-label="Действия с сообщением" onClick={(event) => event.stopPropagation()}>
        {confirm ? (
          <>
            <p className="mm-title">Вернуться к этому сообщению?</p>
            <p className="mm-text">Всё, что после этого сообщения, исчезнет.</p>
            <div className="mm-btns">
              <button className="btn secondary" onClick={() => setConfirm(false)}>Отмена</button>
              <button className="btn primary" onClick={onRewind}>Вернуться</button>
            </div>
          </>
        ) : (
          <>
            {!target.mine && (
              <div className="mm-react" role="group" aria-label="Реакция">
                {REACTIONS.map((emoji) => (
                  <button key={emoji} className={target.reactions.includes(emoji) ? "on" : undefined} aria-pressed={target.reactions.includes(emoji)} aria-label={`Реакция ${emoji}`} onClick={() => onReact(emoji)}>{emoji}</button>
                ))}
              </div>
            )}
            <button className="mm-row" onClick={onReply}>Ответить</button>
            <button className="mm-row" onClick={onCopy}>Копировать</button>
            {!target.mine && <button className="mm-row" onClick={() => setConfirm(true)}>Вернуться сюда</button>}
            {!target.mine && target.last && <button className="mm-row" onClick={onRegenerate}>Другой ответ</button>}
          </>
        )}
      </div>
    </div>
  );
}
