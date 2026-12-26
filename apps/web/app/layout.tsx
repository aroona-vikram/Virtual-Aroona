import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Virtual Aroona — AI Automation & Conversational AI Engineer",
  description:
    "Chat with Virtual Aroona, an AI representing Aroona Vikram — a Software Engineer specialising in AI Automation and Conversational AI.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
