import type { Metadata } from "next";
import { LegalPage } from "../legal/LegalPage";
import { privacy } from "../legal/docs";

export const metadata: Metadata = { title: "Политика конфиденциальности — Velvet" };

export default function PrivacyPage() {
  return <LegalPage doc={privacy} />;
}
