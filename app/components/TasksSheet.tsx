"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AppIcon } from "../icons";
import { callApi } from "../lib/api";
import type { Currency } from "../product-data";
import type { AppState, Economy, Reward, ServerTask, SponsorTask } from "../lib/types";
import { CurrencyIcon, FullSheet, Pic, SectionHead } from "./common";
import type { IconId } from "../icons";
import type { Celebrate } from "./RewardBurst";

export type HomeStatus = "hidden" | "idle" | "added";

const currencyLabel = (currency: Currency) => (currency === "energy" ? "энергии" : "монет");
export const rewardText = (reward: Reward) => `${reward.amount} ${currencyLabel(reward.currency)}`;
/** «5ч 20м» / «20м». */
export const hoursMinutes = (ms: number) => { const total = Math.max(1, Math.ceil(ms / 60000)); const h = Math.floor(total / 60); const m = total % 60; return h ? `${h}ч ${m}м` : `${m}м`; };

/** Preview data so guests (outside Telegram) still see the gift and tasks; server data replaces it. */
export const PREVIEW_REWARDS: Reward[] = [
  { amount: 5, currency: "energy" }, { amount: 3, currency: "coins" }, { amount: 10, currency: "energy" },
  { amount: 5, currency: "coins" }, { amount: 15, currency: "energy" }, { amount: 8, currency: "coins" }, { amount: 25, currency: "coins" },
];
const previewTask = (id: string, title: string, text: string, amount: number, currency: Currency, goal: number): ServerTask =>
  ({ id, title, text, reward: amount, currency, rewards: [{ amount, currency }], progress: 0, goal, claimed: false, verified: true });
const PREVIEW_TASKS: ServerTask[] = [
  previewTask("first_message", "Начни первый диалог", "Напиши любой героине", 5, "energy", 1),
  previewTask("messages", "Дойди до 10 сообщений", "Общайся и получи бонус", 10, "energy", 10),
  previewTask("favorite", "Добавь 3 избранных", "Собери свою подборку", 5, "coins", 3),
  previewTask("pair", "Начни первую историю", "Выбери героиню и историю", 5, "energy", 1),
  previewTask("invite", "Пригласи друга", "30 энергии и 10 монет за друга", 30, "energy", 1),
];

type TaskCtx = { app: AppState; favorites: number; homeStatus: HomeStatus; localDone: Set<string> };

/** Server tasks with progress that only the client knows (favourites, pairs, home screen…) filled in. */
export function computeTasks({ app, favorites, homeStatus, localDone }: TaskCtx): ServerTask[] {
  const localProgress = (id: string, fallback: number) =>
    id === "favorite" ? favorites : id === "pair" ? app.pairs.length : id === "messages" || id === "first_message" ? app.messagesTotal
      : id === "home_screen" ? (homeStatus === "added" ? 1 : 0) : id === "notifications" ? (localDone.has(id) ? 1 : 0) : fallback;
  return (app.server?.tasks ?? PREVIEW_TASKS)
    .filter((task) => task.id !== "home_screen" || homeStatus !== "hidden")
    .map((task) => ({ ...task, progress: task.claimed ? task.goal : task.id === "invite" ? task.progress : Math.min(localProgress(task.id, task.progress), task.goal) }));
}

/** Rewards ready to take: today's gift plus finished, unclaimed tasks. */
export function availableCount(ctx: TaskCtx): number {
  if (!ctx.app.server) return 0;
  const gift = ctx.app.server.daily.claimed_today ? 0 : 1;
  const done = computeTasks(ctx).filter((task) => !task.claimed && task.id !== "invite" && !["home_screen", "notifications", "channel"].includes(task.id) && task.progress >= task.goal).length;
  return gift + done;
}

const TASK_ICONS: Record<string, IconId> = { first_message: "message", messages: "message", favorite: "heart", pair: "sparkle", invite: "users", home_screen: "home", notifications: "bell", channel: "send" };
const ACTION_LABEL: Record<string, string> = { home_screen: "Добавить", notifications: "Разрешить", channel: "Открыть" };

export function copyReferral(link: string, onNotice: (text: string) => void) {
  if (!link) return onNotice("Ссылка пока недоступна");
  void Promise.resolve(navigator.clipboard?.writeText(link)).then(() => onNotice("Ссылка скопирована"), () => onNotice("Не удалось скопировать"));
}

function shareReferral(link: string, onNotice: (text: string) => void) {
  if (!link) return onNotice("Ссылка пока недоступна");
  const url = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent("Познакомься с ней в Твоей — AI-собеседницы 18+")}`;
  const webApp = window.Telegram?.WebApp;
  if (webApp?.openTelegramLink) webApp.openTelegramLink(url);
  else window.open(url, "_blank", "noopener");
}

function RewardView({ rewards }: { rewards: Reward[] }) {
  return <span className="reward num">{rewards.map((reward) => <span key={reward.currency} style={{ display: "inline-flex", alignItems: "center", gap: 2 }}><CurrencyIcon currency={reward.currency} size={14} />+{reward.amount}</span>)}</span>;
}

const SPONSOR_REWARD = 3; // coins per subscription

function openSponsorLink(url: string) {
  const webApp = window.Telegram?.WebApp;
  if (/^https?:\/\/(t|telegram)\.me\//i.test(url) && webApp?.openTelegramLink) webApp.openTelegramLink(url);
  else if ((webApp as { openLink?: (url: string) => void } | undefined)?.openLink) (webApp as { openLink: (url: string) => void }).openLink(url);
  else window.open(url, "_blank", "noopener");
}

/** Sponsor subscription tasks: hidden when there are none (or providers are off); errors stay quiet. */
function SponsorsSection({ onEconomy, onNotice, onCelebrate }: { onEconomy: (economy: Partial<Economy>) => void; onNotice: (text: string) => void; onCelebrate: Celebrate }) {
  const [tasks, setTasks] = useState<SponsorTask[] | null>(null);
  const [checking, setChecking] = useState(false);
  const busy = useRef(false);
  const opened = useRef(false);
  const tasksRef = useRef<SponsorTask[]>([]);
  tasksRef.current = tasks ?? [];

  useEffect(() => {
    if (!window.Telegram?.WebApp?.initData) { setTasks([]); return; }
    let alive = true;
    void callApi<{ tasks?: SponsorTask[] }>("sponsors/list").then((result) => { if (alive) setTasks(result.ok && Array.isArray(result.data.tasks) ? result.data.tasks : []); });
    return () => { alive = false; };
  }, []);

  const check = useCallback(async (manual: boolean) => {
    if (busy.current) return;
    busy.current = true; setChecking(true);
    const result = await callApi<Partial<Economy> & { rewarded?: number[] }>("sponsors/check");
    busy.current = false; setChecking(false);
    if (!result.ok) { if (manual && result.status === 429) onNotice("Подожди пару секунд"); return; }
    const rewarded = result.data.rewarded ?? [];
    if (rewarded.length) {
      onEconomy(result.data);
      setTasks((current) => (current ?? []).filter((task) => !rewarded.includes(task.id)));
      const each = tasksRef.current.filter((task) => rewarded.includes(task.id));
      const lines = rewarded.map((id) => { const task = each.find((item) => item.id === id); return { amount: task?.reward || SPONSOR_REWARD, currency: task?.currency || ("coins" as const) }; });
      onCelebrate(lines);
    } else if (manual) onNotice("Подписка не найдена — подпишись и попробуй снова");
  }, [onEconomy, onNotice, onCelebrate]);

  useEffect(() => {
    const back = () => { if (document.visibilityState === "hidden" || !opened.current) return; opened.current = false; void check(false); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [check]);

  if (tasks === null) {
    return (
      <section className="sec" aria-hidden="true">
        <SectionHead title="Задания от спонсоров" />
        <div className="sk-list">{[0, 1].map((i) => <span className="sk" key={i} />)}</div>
      </section>
    );
  }
  if (!tasks.length) return null;
  return (
    <section className="sec">
      <SectionHead title="Задания от спонсоров"><span className="note">+{SPONSOR_REWARD} <CurrencyIcon currency="coins" size={12} /> за подписку</span></SectionHead>
      <ul className="list">
        {tasks.map((task) => (
          <li key={task.id}>
            <div className="row">
              <span className="row-body"><span className="row-title"><span>{task.title}</span></span></span>
              <span className="row-end">
                <RewardView rewards={[{ amount: task.reward || SPONSOR_REWARD, currency: task.currency || "coins" }]} />
                <button className="btn secondary sm" onClick={() => { opened.current = true; openSponsorLink(task.url); }}>Подписаться</button>
                <button className="btn text sm" disabled={checking} onClick={() => void check(true)}>Проверить</button>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

type TasksProps = TaskCtx & {
  onEconomy: (economy: Partial<Economy>) => void;
  onCelebrate: Celebrate;
  now: number; onDaily: (from?: DOMRect) => void; onClaim: (id: string, from?: DOMRect) => void; onAction: (id: string) => void; onNotice: (text: string) => void;
};

export function TasksSheet({ onClose, ...props }: TasksProps & { onClose: () => void }) {
  return (
    <FullSheet title="Задания и подарки" onClose={onClose}>
      <TasksScreen {...props} />
    </FullSheet>
  );
}

function TasksScreen({ onCelebrate, onEconomy, app, now, favorites, homeStatus, localDone, onDaily, onClaim, onAction, onNotice }: TasksProps) {
  const server = app.server;
  const daily = server?.daily;
  const rewards = daily?.rewards ?? PREVIEW_REWARDS;
  const streakDay = daily?.streak_day ?? 1;
  const claimedToday = Boolean(daily?.claimed_today);
  const streak = claimedToday ? streakDay : Math.max(0, streakDay - 1);
  const nextReward = rewards[(claimedToday ? streakDay % 7 : streakDay - 1)];
  const untilNext = daily?.next_claim_at && now ? Date.parse(daily.next_claim_at) - now : 0;
  const tasks = computeTasks({ app, favorites, homeStatus, localDone });
  const referral = server?.referral;
  const streakWord = streak === 1 ? "день" : streak >= 2 && streak <= 4 ? "дня" : "дней";
  return (
    <section className="screen">
      <SponsorsSection onEconomy={onEconomy} onNotice={onNotice} onCelebrate={onCelebrate} />
      <section className="sec">
        <SectionHead title="Ежедневный подарок"><span className="note">Серия: {streak} {streakWord}</span></SectionHead>
        <div className="days">
          {rewards.map((reward, index) => {
            const day = index + 1;
            const done = day < streakDay || (day === streakDay && claimedToday);
            const current = day === streakDay && !claimedToday;
            return (
              <span className={current ? "day current" : done ? "day done" : "day"} key={day} aria-label={`День ${day}: ${rewardText(reward)}${done ? ", получено" : ""}`}>
                <span className={done || current ? "day-art" : "day-art blurred"}><Pic src={`/gift/day${day}.jpg`} sizes="80px" /></span>
                <span className="day-in">
                  <CurrencyIcon currency={reward.currency} size={14} />
                  <b>{reward.amount}</b>
                  {done ? <AppIcon id="check" size={12} /> : <span>{day}</span>}
                </span>
              </span>
            );
          })}
        </div>
        <button className="btn primary block" onClick={(event) => onDaily(event.currentTarget.getBoundingClientRect())} disabled={claimedToday || !daily}>
          {claimedToday ? <><AppIcon id="check" size={16} /> Получено сегодня</> : <>Получить +{rewards[streakDay - 1]?.amount ?? 5} {rewards[streakDay - 1] && <CurrencyIcon currency={rewards[streakDay - 1].currency} />}</>}
        </button>
        <p className="note">
          {claimedToday && nextReward && untilNext > 0 ? <>Завтра +{nextReward.amount} через {hoursMinutes(untilNext)}. </> : null}
          Пропуск дня обнуляет серию.
        </p>
      </section>
      <section className="sec">
        <SectionHead title="Задания" />
        <ul className="list">
          {tasks.map((task) => {
            if (task.id === "invite") {
              return (
                <li key={task.id}>
                  <div className="row">
                    <span className="ava"><AppIcon id="users" size={22} /></span>
                    <span className="row-body">
                      <span className="row-title"><span>{task.title}</span></span>
                      <span className="row-sub wrap">{task.text}</span>
                      <span className="row-sub">Приглашено {referral?.invited ?? 0} · Активировали {referral?.activated ?? 0}</span>
                    </span>
                    <span className="row-end">
                      <RewardView rewards={task.rewards} />
                      <button className="btn secondary sm" onClick={() => shareReferral(referral?.link ?? "", onNotice)}>Поделиться</button>
                    </span>
                  </div>
                </li>
              );
            }
            const done = task.progress >= task.goal;
            const actionLabel = ACTION_LABEL[task.id];
            // Telegram-prompt tasks: the action comes first, the claim follows (channel: open, then verify).
            const needsAction = Boolean(actionLabel) && (task.id === "channel" || !done);
            return (
              <li key={task.id}>
                <div className="row">
                  <span className="ava"><AppIcon id={TASK_ICONS[task.id] ?? "sparkle"} size={22} /></span>
                  <span className="row-body">
                    <span className="row-title"><span>{task.title}</span></span>
                    <span className="row-sub wrap">{task.text}</span>
                    {task.goal > 1 && (
                      <span className="bar" role="progressbar" aria-valuemin={0} aria-valuemax={task.goal} aria-valuenow={task.progress} aria-label={`Прогресс: ${task.progress} из ${task.goal}`}>
                        <i style={{ width: `${Math.min(100, (task.progress / task.goal) * 100)}%` }} />
                      </span>
                    )}
                  </span>
                  <span className="row-end">
                    <RewardView rewards={task.rewards} />
                    {task.claimed ? (
                      <button className="btn secondary sm" disabled aria-label="Получено"><AppIcon id="check" size={16} /></button>
                    ) : needsAction ? (
                      <>
                        <button className="btn secondary sm" onClick={() => onAction(task.id)}>{actionLabel}</button>
                        {task.id === "channel" && <button className="btn text sm" onClick={(event) => onClaim(task.id, event.currentTarget.getBoundingClientRect())}>Проверить</button>}
                      </>
                    ) : (
                      done ? <button className="btn primary sm" aria-label="Забрать награду" onClick={(event) => onClaim(task.id, event.currentTarget.getBoundingClientRect())}>Забрать</button>
                        : task.goal > 1 ? <span className="row-meta">{task.progress}/{task.goal}</span> : null
                    )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </section>
  );
}
