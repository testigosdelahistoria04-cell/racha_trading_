import type { Metadata, Viewport } from "next";
import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";
import { PwaInstallListener } from "@/components/pwa/PwaInstallListener";
import { ServiceWorkerRegistrar } from "@/components/pwa/ServiceWorkerRegistrar";
import { CopCurrencyProvider } from "@/components/providers/CopCurrencyProvider";
import { ThemeProvider } from "@/components/providers/ThemeProvider";
import { THEME_INIT_SCRIPT } from "@/lib/theme";

export const metadata: Metadata = {
  title: {
    default: "Racha — Diario de trading",
    template: "%s · Racha",
  },
  description:
    "Gestor y diario de trading multi-cuenta. Registra tus operaciones reales, revisa tu riesgo en R y entiende tu proceso.",
  applicationName: "Racha",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { url: "/icons/icon.svg", sizes: "any", type: "image/svg+xml" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: {
    capable: true,
    title: "Racha",
    // Valor por defecto; el script inline lo ajusta al tema antes de pintar.
    statusBarStyle: "default",
  },
  formatDetection: {
    telephone: false,
    email: false,
    address: false,
    date: false,
    url: false,
  },
  keywords: ["trading", "diario de trading", "gestor de riesgo", "R múltiplo", "PWA"],
  openGraph: {
    type: "website",
    locale: "es_CO",
    siteName: "Racha",
    title: "Racha — Diario de trading",
    description:
      "Un diario para el trader que quiere entender su ventaja. Multi-cuenta, riesgo en R y datos solo reales.",
  },
  twitter: {
    card: "summary",
    title: "Racha — Diario de trading",
    description:
      "Un diario para el trader que quiere entender su ventaja. Multi-cuenta, riesgo en R y datos solo reales.",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // El <meta name="theme-color"> lo crea el script inline (y lo mantiene el
  // ThemeProvider): así no compite con ninguna copia gestionada por React.
  // El color por defecto del manifiesto y el arranque sin JS siguen siendo noche.
  colorScheme: "dark light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" data-theme="dark" suppressHydrationWarning>
      <head>
        {/* Bloqueante y antes de la primera pintura: evita el flash de fondo oscuro en claro. */}
        <script
          id="racha-theme-init"
          dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }}
        />
      </head>
      <body>
        <ThemeProvider>
          <CopCurrencyProvider>{children}</CopCurrencyProvider>
          <PwaInstallListener />
          <ServiceWorkerRegistrar />
        </ThemeProvider>
      </body>
    </html>
  );
}
