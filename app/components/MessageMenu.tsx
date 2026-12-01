"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { AppIcon, type IconId } from "../icons";
import { MORE_REACTIONS, REACTIONS } from "../lib/chat";

export type MenuTarget = {
  messageId: string; text: string; mine: boolean; reactions: string[];
  /** Her very last message: «Изменить ответ» (regenerate). */
  last: boolean;
  /** Her message that is not the very last one: «Вернуться сюда». */
  canRewind: boolean;
  /** The user's own text message: «Изменить». */
  canEdit: boolean;
  pinned: boolean;
  /** Screen rect and markup of the tapped bubble, to lift a copy of it above the backdrop. */
  rect: { top: number; left: number; width: number; height: number };
  className: string;
  html: string;
};

type Action = { id: string; icon: IconId; label: string; danger?: boolean; run: () => void };
const GAP = 8;
const EDGE = 8;
const CLOSE_MS = 170;

/** Telegram-style message menu: the bubble is lifted over a blurred backdrop, reactions above, actions below (or flipped when they do not fit). */
export function MessageMenu({ target, onClose, onReact, onReply, onCopy, onPin, onEdit, onDelete, onRewind, onRegenerate }: {
  target: MenuTarget; onClose: () => void; onReact: (emoji: string) => void; onReply: () => void; onCopy: () => void; onPin: () => void;
  onEdit: () => void; onDelete: () => void; onRewind: () => void; onRegenerate: () => void;
}) {
  const [confirm, setConfirm] = useState<null | "rewind" | "delete">(null);
  const [more, setMore] = useState(false);
  const [closing, setClosing] = useState(false);
  const [shown, setShown] = useState(false);
  const [layout, setLayout] = useState<null | { top: number; left: number; width: number; shift: number; maxBubble: number }>(null);
  const stack = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const timer = useRef(0);
  const openedAt = useRef(Date.now());

  /** Play the closing transition, then run the action. */
  const leave = (then: () => void) => {
    if (closing) return;
    setClosing(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(then, CLOSE_MS);
  };
  const dismiss = () => leave(onClose);
  const dismissRef = useRef(dismiss);
  dismissRef.current = dismiss;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") dismissRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); window.clearTimeout(timer.current); };
  }, []);

  // Measure once the content is in the DOM, place the stack inside the viewport, then start the open transition.
  useLayoutEffect(() => {
    const node = stack.current;
    if (!node) return;
    const barH = (bar.current?.offsetHeight ?? 0) + GAP;
    const listH = (list.current?.offsetHeight ?? 0) + GAP;
    const width = Math.min(window.innerWidth - EDGE * 2, Math.max(bar.current?.offsetWidth ?? 0, list.current?.offsetWidth ?? 0, target.rect.width));
    const viewH = window.innerHeight;
    const topLimit = Math.max(EDGE, (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--app-safe-top")) || 0) + 56);
    const room = viewH - EDGE - topLimit;
    const maxBubble = Math.max(120, room - barH - listH);
    const bubbleH = Math.min(target.rect.height, maxBubble);
    const total = barH + bubbleH + listH;
    let top = target.rect.top - barH;
    if (top < topLimit) top = topLimit;
    if (top + total > viewH - EDGE) top = viewH - EDGE - total;
    const rawLeft = target.mine ? target.rect.left + target.rect.width - width : target.rect.left;
    const left = Math.min(Math.max(EDGE, rawLeft), window.innerWidth - EDGE - width);
    setLayout({ top, left, width, shift: target.rect.top - (top + barH), maxBubble });
    const frame = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more, confirm]);

  const actions: Action[] = [
    { id: "reply", icon: "reply", label: "Ответить", run: onReply },
    { id: "copy", icon: "copy", label: "Копировать", run: onCopy },
    { id: "pin", icon: "pin", label: target.pinned ? "Открепить" : "Закрепить", run: onPin },
    ...(target.canEdit ? [{ id: "edit", icon: "pencil" as const, label: "Изменить", run: onEdit }] : []),
    ...(target.last ? [{ id: "regen", icon: "refresh" as const, label: "Изменить ответ", run: onRegenerate }] : []),
    ...(target.canRewind ? [{ id: "rewind", icon: "undo" as const, label: "Вернуться сюда", run: () => setConfirm("rewind") }] : []),
    { id: "delete", icon: "trash", label: "Удалить", danger: true, run: () => setConfirm("delete") },
  ];
  const picks = more ? [...REACTIONS, ...MORE_REACTIONS] : REACTIONS;
  const state = closing ? "closing" : shown ? "open" : "";

  return (
    <div className={`mm ${state}`} role="presentation" onClick={() => { if (Date.now() - openedAt.current > 250) dismiss(); }} onContextMenu={(event) => event.preventDefault()}>
      {confirm ? (
        <div className="mm-dialog" role="alertdialog" aria-modal="true" aria-label={confirm === "delete" ? "Удалить сообщение" : "Вернуться к сообщению"} onClick={(event) => event.stopPropagation()}>
          <p className="mm-title">{confirm === "delete" ? "Удалить сообщение?" : "Вернуться к этому сообщению?"}</p>
          <p className="mm-text">{confirm === "delete" ? "Оно исчезнет из переписки." : "Всё, что после этого сообщения, исчезнет."}</p>
          <div className="mm-btns">
            <button className="btn secondary" onClick={() => setConfirm(null)}>Отмена</button>
            <button className="btn primary" onClick={() => leave(confirm === "delete" ? onDelete : onRewind)}>{confirm === "delete" ? "Удалить" : "Вернуться"}</button>
          </div>
        </div>
      ) : (
        <div
          ref={stack}
          className={`mm-stack ${target.mine ? "mine" : "theirs"}`}
          role="dialog" aria-modal="true" aria-label="Действия с сообщением"
          style={layout ? { top: layout.top, left: layout.left, width: layout.width } : { top: 0, left: 0, visibility: "hidden" }}
          onClick={(event) => event.stopPropagation()}
        >
          {!target.mine && (
            <div ref={bar} className={`mm-react${more ? " wide" : ""}`} role="group" aria-label="Реакция">
              {picks.map((emoji) => (
                <button key={emoji} className={target.reactions.includes(emoji) ? "on" : undefined} aria-pressed={target.reactions.includes(emoji)} aria-label={`Реакция ${emoji}`} onClick={() => leave(() => onReact(emoji))}>{emoji}</button>
              ))}
              {!more && <button className="more" aria-label="Больше реакций" onClick={() => setMore(true)}><AppIcon id="chevronDown" size={20} /></button>}
            </div>
          )}
          <div
            className={`mm-bubble ${target.className}`}
            style={layout ? { width: target.rect.width, maxHeight: layout.maxBubble, transform: shown && !closing ? "none" : `translateY(${layout.shift}px)` } : undefined}
            aria-hidden="true"
            dangerouslySetInnerHTML={{ __html: target.html }}
          />
          <div ref={list} className="mm-list">
            {actions.map((action) => (
              <button key={action.id} className={`mm-row${action.danger ? " danger" : ""}`} onClick={() => (action.id === "rewind" || action.id === "delete" ? action.run() : leave(action.run))}>
                <span>{action.label}</span>
                <AppIcon id={action.icon} size={20} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
