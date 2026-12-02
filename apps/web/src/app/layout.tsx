import type { Metadata } from "next";
import { Space_Grotesk, Inter, JetBrains_Mono, Doto } from "next/font/google";
import { SignalQueryProvider } from "@/lib/queryClient";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({
  subsets: ["latin"],
  variable: "--font-display",
  display: "swap",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

const doto = Doto({
  subsets: ["latin"],
  weight: ["700", "900"],
  variable: "--font-doto",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Signal — UXR Problem Discovery",
  description:
    "Signal — Product Ops & UX Research Problem Discovery Workspace dengan arsitektur Local-First dan Low-AI.",
  icons: {
    icon: "/icon.svg",
    apple: "/icon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="id"
      className={`${spaceGrotesk.variable} ${inter.variable} ${jetbrainsMono.variable} ${doto.variable}`}
    >
      <body className="bg-[#F4EFE2] text-[#121224] antialiased selection:bg-[#DCDBFF] selection:text-[#121224]">
        <SignalQueryProvider>{children}</SignalQueryProvider>
      </body>
    </html>
  );
}
