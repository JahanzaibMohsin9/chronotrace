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

export const metadata: Metadata = {
  title: "ChronoTrace — 3D Spatial-Temporal Forensic Contradiction Solver",
  description:
    "Neuro-Symbolic 3D incident reconstruction powered by Z3 SMT/MaxSAT formal verification and exact 3D static & dynamic optical raycasting.",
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
