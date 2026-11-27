import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://tvoyasuchka.vercel.app"),
  title: "Твоя — AI-собеседницы",
  description: "AI-собеседницы в Telegram: персонажи, память отношений и понятная оплата.",
  openGraph: {
    title: "Твоя — AI-собеседницы",
    description: "Знакомься и общайся с AI-собеседницами в Telegram.",
    images: [{ url: "/og.png", width: 1672, height: 943, alt: "TvoyaAIbot" }],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600&family=Literata:ital,opsz,wght@0,7..72,400;0,7..72,500;1,7..72,500&subset=cyrillic&display=swap"
        />
      </head>
      <body>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
        {children}
      </body>
    </html>
  );
}
