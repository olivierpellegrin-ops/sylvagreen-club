import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SylvaGreen Club",
  description:
    "Jeu de simulation d'investissement pour les clubs investisseurs SylvaGreen Capital.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
