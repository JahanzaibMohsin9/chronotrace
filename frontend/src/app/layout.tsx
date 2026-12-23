import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrainsMono = JetBrains_Mono({
  variable: "--font-jetbrains-mono",
  subsets: ["latin"],
});

const description =
  "Rebuild an incident in 3D and see which witness statements cannot all be true there. Sightlines are traced through buildings and traffic, travel times are checked with Z3, and AI turns statements into claims.";

export const metadata: Metadata = {
  // Absolute base for the preview image. Set NEXT_PUBLIC_SITE_URL when hosting elsewhere.
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_SITE_URL || "https://chronotrace.duckdns.org",
  ),
  title: "ChronoTrace — 3D Spatial-Temporal Forensic Contradiction Solver",
  description,
  openGraph: {
    type: "website",
    siteName: "ChronoTrace",
    title: "ChronoTrace — test witness statements against the physics of the scene",
    description,
  },
  twitter: {
    card: "summary_large_image",
    title: "ChronoTrace — test witness statements against the physics of the scene",
    description,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body
        className={`${inter.variable} ${jetbrainsMono.variable} min-h-screen bg-[#04070f] font-sans text-slate-100 antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
