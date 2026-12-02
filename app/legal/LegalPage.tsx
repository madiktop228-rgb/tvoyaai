import Link from "next/link";
import { packs } from "../product-data";
import { OPERATOR, type LegalDoc } from "./docs";

/** Plain, readable legal page (no Telegram dependency: payment providers open it in a normal browser). */
export function LegalPage({ doc, prices = false }: { doc: LegalDoc; prices?: boolean }) {
  return (
    <main className="legal">
      <nav className="legal-nav">
        <span className="wordmark">velvet<i aria-hidden="true">.</i></span>
        <span className="legal-links">
          <Link href="/terms">Условия</Link>
          <Link href="/privacy">Конфиденциальность</Link>
        </span>
      </nav>
      <h1>{doc.title}</h1>
      <p className="legal-lead">{doc.lead}</p>
      <ul className="legal-toc">
        {doc.sections.map((section, index) => <li key={index}><a href={`#s${index}`}>{section.title}</a></li>)}
      </ul>
      {doc.sections.map((section, index) => (
        <section key={index} id={`s${index}`}>
          <h2>{section.title}</h2>
          {section.paragraphs.map((text, i) => <p key={i}>{text}</p>)}
        </section>
      ))}
      {prices && (
        <section id="prices">
          <h2>Прайс-лист</h2>
          <p>Разовые пакеты, без подписки и автоматических списаний. При оплате звёздами Telegram цена в ⭐ равна цене в рублях.</p>
          <table className="legal-table">
            <thead><tr><th>Пакет</th><th>Энергия ⚡</th><th>Монеты 🪙</th><th>Цена</th></tr></thead>
            <tbody>
              {packs.map((pack) => (
                <tr key={pack.id}><td>{pack.name}</td><td>{pack.energy}</td><td>{pack.coins}</td><td className="nowrap">{pack.stars} ₽</td></tr>
              ))}
            </tbody>
          </table>
          <p>Сообщение — 2 ⚡. Открыть фото — 5 🪙, открыть видео — 15 🪙, новое видео по запросу — 30 🪙, своя героиня — 100 🪙.</p>
        </section>
      )}
      <footer className="legal-foot">
        <p>{OPERATOR.name} · ИНН {OPERATOR.inn}</p>
        <p>Поддержка: <a href="https://t.me/VelvetSup_Bot">{OPERATOR.support}</a> · {OPERATOR.email}</p>
      </footer>
    </main>
  );
}
