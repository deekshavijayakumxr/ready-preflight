import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ready Preflight: A2P 10DLC and iMessage compliance audit",
  description:
    "Audit a brand's privacy policy, opt-in copy and sample messages before carrier submission. Fix TCR rejection blockers before they happen.",
};

export const viewport: Viewport = {
  themeColor: "#08090c",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
