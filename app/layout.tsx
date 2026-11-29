import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Pwa } from "./pwa";

export const metadata: Metadata = {
  title: "ACLA AI Generator | TikTok Shop",
  description: "Seu espaço de criação e gestão para TikTok Shop.",
  applicationName: "ACLA AI Generator",
  appleWebApp: {
    capable: true,
    title: "ACLA AI",
    statusBarStyle: "black-translucent",
  },
  icons: { icon: "/icon-192.png", apple: "/icon-192.png" },
};

export const viewport: Viewport = {
  themeColor: "#100e16",
  colorScheme: "dark",
};

export default function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>
        {children}
        <Pwa />
      </body>
    </html>
  );
}
