import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Obaid Gases LLC - Credit & Statement Dispatcher",
  description:
    "Automated Statement of Account (SOA) and Email Delivery Management connected to Odoo 18 ERP",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased" suppressHydrationWarning>
      <body className="min-h-full flex flex-col font-sans bg-slate-50 text-slate-800" suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
