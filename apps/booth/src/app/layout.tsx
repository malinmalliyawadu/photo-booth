import { LookFilters } from "@/components/look-filters";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "./globals.css";

/*
 * Fonts are files in the repo rather than next/font/google: the build
 * fetches nothing, and the pages draw the same glyphs on the night
 * whatever the venue's connection is doing. All three are variable
 * fonts, so one file each covers every weight a screen uses. Each face
 * states its weight range rather than leaving the browser to infer it
 * from the file, so a semibold is always the font's own weight axis and
 * never a smeared regular. Bodoni
 * Moda's optical-size axis follows the type size (`font-optical-sizing`
 * in globals.css), so a big word gets its hairlines and a small numeral
 * its sturdier strokes. Nothing sets Instrument Sans in
 * italic, so its italic is not shipped.
 */
const bodoni = localFont({
  src: [
    { path: "../assets/fonts/BodoniModa.woff2", style: "normal", weight: "400 900" },
    { path: "../assets/fonts/BodoniModa-Italic.woff2", style: "italic", weight: "400 900" },
  ],
  variable: "--font-bodoni",
  display: "swap",
  // A serif stands in until it loads, sized to Bodoni's metrics, so a slow first paint does not reflow the titles.
  adjustFontFallback: "Times New Roman",
});

const instrument = localFont({
  src: [{ path: "../assets/fonts/InstrumentSans.woff2", style: "normal", weight: "400 700" }],
  variable: "--font-instrument",
  display: "swap",
});

const geistMono = localFont({
  src: [{ path: "../assets/fonts/GeistMono.woff2", style: "normal", weight: "100 900" }],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Photo booth",
  description: "Tap, pose, print",
  // For the attendant who adds /admin to their phone's home screen.
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Photo booth" },
};

export const viewport: Viewport = {
  themeColor: "#0d0a0f",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${bodoni.variable} ${instrument.variable} ${geistMono.variable}`}>
      <body>
        <LookFilters />
        {children}
      </body>
    </html>
  );
}
