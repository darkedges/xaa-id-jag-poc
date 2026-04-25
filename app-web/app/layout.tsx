import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "XAA ID-JAG Demo",
  description: "Demo app for ID-JAG token exchange flow",
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
