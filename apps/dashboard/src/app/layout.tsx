import type { Metadata } from "next";
import { ClerkProvider } from '@clerk/nextjs';
import { Libre_Baskerville, IBM_Plex_Mono, Geist, Geist_Mono } from "next/font/google";
import { Providers } from './providers';
import { TooltipProvider } from "@/components/ui/tooltip";
import { CookieConsent } from "@/components/CookieConsent";
import "./globals.css";

const fontSerif = Libre_Baskerville({
  subsets: ["latin"],
  variable: "--font-serif",
  weight: ["400", "700"],
});

const fontMono = IBM_Plex_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  weight: ["400", "500", "600", "700"],
});

// Geist powers the Efferd "Dashboard 9" shell (scoped under .efferd). The CSS
// variables are exposed app-wide here but only consumed inside .efferd, so the
// marketing/hand-drawn light theme is unaffected.
const fontGeist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  weight: ["400", "500", "600", "700"],
});

const fontGeistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  weight: ["400", "500", "600"],
});

export const metadata: Metadata = {
  title: "Track 1ON1 - YouTube Intelligence",
  description: "Connect your content to revenue and DMs automatically.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider>
      <html
        lang="en"
        className={`${fontSerif.variable} ${fontMono.variable} ${fontGeist.variable} ${fontGeistMono.variable} h-full antialiased`}
        suppressHydrationWarning
      >
        <head>
          {/* Apply the saved theme before paint so the dashboard never flashes. */}
          <script
            dangerouslySetInnerHTML={{
              __html: `try{var t=localStorage.getItem('theme')||'dark';document.documentElement.classList.add(t==='light'?'theme-light':'theme-dark');}catch(e){document.documentElement.classList.add('theme-dark');}`,
            }}
          />
        </head>
        <body className="min-h-full flex flex-col bg-[var(--background)] text-[var(--foreground)]">
          <TooltipProvider>
            <Providers>
              {children}
            </Providers>
            <CookieConsent />
          </TooltipProvider>
        </body>
      </html>
    </ClerkProvider>
  );
}
