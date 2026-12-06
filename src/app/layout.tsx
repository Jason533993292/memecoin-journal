import type { Metadata } from "next";
import "./globals.css";
import { AuthProvider } from "../context/AuthContext";
import ErrorBoundary from "../components/ErrorBoundary";
import { connection } from "next/server";
import ServiceWorkerRegistration from "../components/ServiceWorkerRegistration";
import ThemeBootstrap from "../components/ThemeBootstrap";
import PrivacyAnalytics from "../components/PrivacyAnalytics";
const publicDomain = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
const metadataBase = new URL(
  publicDomain
    ? `https://${publicDomain}`
    : "https://memecoin-journal-staging.up.railway.app"
);

export const metadata: Metadata = {
  title: "Memecoin Journal",
  description: "A private trading journal for reviewing crypto trades, risk, discipline, and performance.",
  metadataBase,
  openGraph: {
    title: "Memecoin Journal",
    description: "Trade less blindly. Review every decision. Track realized P&L, journal your reasoning, connect coin theses, and uncover the habits behind your results.",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "Memecoin Journal",
    description: "Trade less blindly. Review every decision.",
  },
  icons: { icon: "/journal-logo.png", apple: "/journal-logo.png" },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Journal",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Next applies the per-request CSP nonce to its bootstrap scripts only when
  // the response is rendered dynamically.
  await connection();
  return (
    <html lang="en" data-theme-preview="modern-platform" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://identitytoolkit.googleapis.com" />
        <link rel="preconnect" href="https://firestore.googleapis.com" />
      </head>
      <body className="min-h-screen bg-white text-[#37352f] antialiased selection:bg-[#2383e2]/20 selection:text-[#2383e2]">
        <ThemeBootstrap />
        <ServiceWorkerRegistration />
        <PrivacyAnalytics measurementId={process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() || "G-PZGWWSJNM9"} />
        <ErrorBoundary>
          <AuthProvider>{children}</AuthProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}
