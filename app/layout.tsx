import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  title: "V-Unit Operations",
  description: "Freight forward, import, export, and KYC management",
  icons: {
    icon: [{ url: "/v-unit-logo.svg", type: "image/svg+xml" }],
    apple: [{ url: "/v-unit-logo.svg", type: "image/svg+xml" }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full overflow-hidden">
      {/* Browser extensions (e.g. ColorZilla) add attributes to <body>; ignore those mismatches. */}
      <body
        className={`${inter.className} h-full overflow-hidden bg-slate-50 antialiased`}
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
