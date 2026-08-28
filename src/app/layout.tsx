import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Best Airbnb Management",
  description: "Lead operations and monitoring workspace",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
