import type { Metadata } from "next";
import { LegalPage } from "../legal/LegalPage";
import { terms } from "../legal/docs";

export const metadata: Metadata = { title: "Пользовательское соглашение — Velvet" };

export default function TermsPage() {
  return <LegalPage doc={terms} prices />;
}
