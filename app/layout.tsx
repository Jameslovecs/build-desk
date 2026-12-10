import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Build Desk",
  description: "A quiet workspace for your ideas, machines, and coding agents.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
