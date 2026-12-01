import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://tvoyasuchka.vercel.app"),
  title: "Velvet — героини, которые пишут первыми",
  description: "AI-собеседницы в Telegram: персонажи, память отношений и понятная оплата.",
  openGraph: {
    title: "Velvet — героини, которые пишут первыми",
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
          href="https://fonts.googleapis.com/css2?family=Onest:wght@400;500;600;700&subset=cyrillic&display=swap"
        />
      </head>
      <body>
        <Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />
        {children}
      </body>
    </html>
  );
}
