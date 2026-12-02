"use client";

import { useEffect, useRef, useState } from "react";

import { AppIcon, BoltIcon, CoinIcon, StarIcon } from "../icons";
import { COINS_TO_ENERGY, packs, shopCategories, shopItems, type ShopCategory } from "../product-data";
import { Balances, FullSheet, SectionHead } from "./common";

export type ShopTab = "packs" | "exchange";

type ShopProps = {
  energy: number; coins: number; tab: ShopTab; selectedPack: string; onSelectPack: (id: string) => void; paying: boolean; onPay: () => void;
  onExchange: (amount: number) => void; filters: Set<ShopCategory>; owned: string[]; onFilter: (id: ShopCategory) => void; onBuy: (id: string, price: number) => void;
};

export function ShopSheet({ onClose, ...props }: ShopProps & { onClose: () => void }) {
  return (
    <FullSheet title="Магазин" onClose={onClose}>
      <ShopScreen {...props} />
    </FullSheet>
  );
}

function ShopScreen({ energy, coins, tab, selectedPack, onSelectPack, paying, onPay, onExchange, filters, owned, onFilter, onBuy }: ShopProps) {
  const [amount, setAmount] = useState(1);
  const exchangeRef = useRef<HTMLElement>(null);
  const chosen = packs.find((pack) => pack.id === selectedPack) ?? packs[0];
  const maxAmount = Math.max(1, coins);
  const safeAmount = Math.min(Math.max(1, amount), maxAmount);
  // Opened via «?tab=exchange» or the energy sheet: bring the exchange section into view.
  useEffect(() => {
    if (tab !== "exchange") return;
    const timer = window.setTimeout(() => exchangeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    return () => window.clearTimeout(timer);
  }, [tab]);
  return (
    <section className="screen">
      <Balances energy={energy} coins={coins} />
      <section className="sec">
        <SectionHead title="Пакеты"><span className="note">Энергия — общение, монеты — фото</span></SectionHead>
        <div className="list" role="radiogroup" aria-label="Пакеты">
          {packs.map((pack) => (
            <button key={pack.id} role="radio" aria-checked={pack.id === chosen.id} className="row" onClick={() => onSelectPack(pack.id)}>
              <span className="radio">{pack.id === chosen.id && <AppIcon id="check" size={14} />}</span>
              <span className="row-body">
                <span className="row-title"><span>{pack.name}</span>{pack.badge && <em className="pill">{pack.badge}</em>}</span>
                <span className="row-sub num"><BoltIcon size={13} className="ico" /> {pack.energy} &nbsp;<CoinIcon size={13} className="ico" /> {pack.coins}</span>
              </span>
              <span className="row-end inline num" style={{ color: "var(--text)", fontSize: "var(--fs-body)", lineHeight: "20px" }}>{pack.stars} <StarIcon size={16} /></span>
            </button>
          ))}
        </div>
        <div className="paybar">
          <button className="btn primary block" disabled={paying} onClick={onPay}>
            {paying ? "Открываю счёт…" : <>Оплатить {chosen.stars} <StarIcon size={16} /></>}
          </button>
        </div>
        <p className="note legal-note">
          Разовая покупка без подписки. Оплачивая, вы принимаете <a href="https://telegra.ph/Polzovatelskoe-soglashenie--Velvet-12-02" target="_blank" rel="noreferrer">Условия</a> и{" "}
          <a href="https://telegra.ph/Politika-konfidencialnosti--Velvet-12-02" target="_blank" rel="noreferrer">Политику конфиденциальности</a>.
        </p>
      </section>
      <section className="sec" ref={exchangeRef}>
        <SectionHead title="Обмен" />
        <div className="card">
          <p className="note">1 монета = {COINS_TO_ENERGY} энергии. Обратный обмен недоступен.</p>
          <div className="stepper" role="group" aria-label="Количество монет">
            <button className="icon-btn" aria-label="Меньше" disabled={safeAmount <= 1} onClick={() => setAmount(Math.max(1, safeAmount - 1))}><AppIcon id="back" size={18} /></button>
            <span className="value"><CoinIcon size={22} />{safeAmount}</span>
            <button className="icon-btn" aria-label="Больше" disabled={safeAmount >= maxAmount || coins === 0} onClick={() => setAmount(Math.min(maxAmount, safeAmount + 1))}><AppIcon id="chevronRight" size={18} /></button>
          </div>
          {coins > 1 && (
            <div className="chips">
              {[10, 50].filter((value) => value <= coins).map((value) => <button key={value} className="chip" onClick={() => setAmount(value)}>{value}</button>)}
              <button className="chip" onClick={() => setAmount(coins)}>Все</button>
            </div>
          )}
          <p className="exchange-result">Получишь <BoltIcon size={14} /> <b className="num">+{safeAmount * COINS_TO_ENERGY}</b></p>
          <button className="btn primary block" disabled={coins < 1} onClick={() => { onExchange(safeAmount); setAmount(1); }}>{coins < 1 ? "Нет монет" : "Обменять"}</button>
        </div>
      </section>
      <section className="sec">
        <SectionHead title="Предметы за монеты" />
        <div className="chips">
          {shopCategories.map((cat) => (
            <button key={cat.id} className={filters.has(cat.id) ? "chip active" : "chip"} aria-pressed={filters.has(cat.id)} onClick={() => onFilter(cat.id)}>{cat.label}</button>
          ))}
        </div>
        <div className="grid">
          {shopItems.filter((item) => filters.has(item.category)).map((item) => {
            const isOwned = owned.includes(item.id);
            return (
              <article className="item" key={item.id}>
                <AppIcon id={item.art} size={28} className="art" />
                <h3>{item.title}</h3>
                <p>{item.description}</p>
                {item.preview && <p>Примерка доступна</p>}
                <button className="btn secondary sm" disabled={isOwned} onClick={() => onBuy(item.id, item.price)}>
                  {isOwned ? <><AppIcon id="check" size={16} /> В коллекции</> : <span className="num" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>{item.price} <CoinIcon size={16} /></span>}
                </button>
              </article>
            );
          })}
        </div>
      </section>
    </section>
  );
}
