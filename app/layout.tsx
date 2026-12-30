import type { Metadata } from "next";
import { Roboto, Roboto_Mono } from "next/font/google";
import { AppNavbar } from "./_components/app-navbar";
import "./globals.css";

const roboto = Roboto({
  variable: "--font-m3-sans",
  subsets: ["latin"],
  weight: ["400", "500", "700"],
});

const robotoMono = Roboto_Mono({
  variable: "--font-m3-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
});

export const metadata: Metadata = {
  title: "Mods Haven — Management Tool",
  description:
    "Manage local BeamNG.drive and Assetto Corsa mods, MongoDB records, and Cloudflare R2 storage.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${roboto.variable} ${robotoMono.variable} dark h-full antialiased`}
    >
      <body className="flex min-h-full flex-col bg-[var(--md-sys-color-background)] text-[var(--md-sys-color-on-background)]">
        <AppNavbar />
        <div className="flex-1">{children}</div>
      </body>
    </html>
  );
}
