import type { Metadata } from "next";
import "./globals.css";
import {LanguageProvider} from './i18n';
import {MobileInstall} from './mobile-install';
import {SupportChat} from './support-chat';

export const metadata: Metadata = {
  manifest: "/manifest.webmanifest",
  title: "BList — проверка персонала",
  description: "Подтверждённый опыт сотрудничества с водителями и грузчиками для проверенных компаний.",
  robots: {index:false, follow:false},
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body className="antialiased"><LanguageProvider>{children}<SupportChat/><MobileInstall/></LanguageProvider></body>
    </html>
  );
}
