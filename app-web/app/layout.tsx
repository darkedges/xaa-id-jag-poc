import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "XAA ID-JAG Demo",
  description: "Demo app for ID-JAG token exchange flow"
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
