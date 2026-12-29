"use client";

import {
  BookOpenText,
  CalendarDays,
  ChartNoAxesCombined,
  FileChartColumnIncreasing,
  Landmark,
  LayoutDashboard,
  Settings,
  ShieldCheck,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { SignOutButton } from "@/components/auth/SignOutButton";
import { BrandLockup } from "@/components/brand/Brand";
import { MobileNavMenu } from "@/components/layout/MobileNavMenu";
import { UserAvatar } from "@/components/layout/UserAvatar";
import { ThemeToggle } from "@/components/theme/ThemeToggle";
import { QuickTradeButton, QuickTradeFab } from "@/components/trades/QuickTradeControls";
import { cn } from "@/lib/format";

type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
};

// Bloque operativo: pantallas que trabajan con la cuenta activa y la Bitácora.
const PRIMARY_NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Panel", icon: LayoutDashboard },
  { href: "/bitacora", label: "Bitácora", icon: BookOpenText },
  { href: "/calendario", label: "Calendario", icon: CalendarDays },
  { href: "/cuentas", label: "Cuentas", icon: WalletCards },
  { href: "/analitica", label: "Análisis", icon: ChartNoAxesCombined },
  { href: "/informes", label: "Informes", icon: FileChartColumnIncreasing },
];

// Herramientas transversales: el simulador lee la Bitácora Maestra sin
// depender de la cuenta activa; Ajustes configura la app, no una cuenta.
const TOOL_NAV_ITEMS: NavItem[] = [
  { href: "/fondeo", label: "Simulador Fondeo", icon: Landmark, badge: "SIM" },
  { href: "/ajustes", label: "Ajustes", icon: Settings },
];

// En móvil la barra inferior conserva sus 5 accesos históricos para que los
// rótulos respiren. Informes, Simulador Fondeo y Ajustes viven en el menú
// desplegable; Ajustes también tiene su botón directo en la cabecera.
const MOBILE_NAV_ITEMS: NavItem[] = PRIMARY_NAV_ITEMS.filter(
  (item) => item.href !== "/informes",
);

function isActivePath(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Estructura visual de la app autenticada: sidebar en escritorio, bottom nav en móvil. */
export function AppShell({ userEmail, children }: { userEmail: string; children: ReactNode }) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  // El historial no está en la barra de 5 accesos y su enlace vive bajo el
  // fold; lo prebuscamos una vez para que también abra sin red al pulsarlo.
  useEffect(() => {
    router.prefetch("/historial");
  }, [router]);

  // Al completarse la navegación, el pathname real toma el relevo.
  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  // Si una navegación no llega a completarse, no dejamos el estado optimista
  // bloqueado indefinidamente.
  useEffect(() => {
    if (!pendingHref) return;
    const timer = window.setTimeout(() => setPendingHref(null), 8000);
    return () => window.clearTimeout(timer);
  }, [pendingHref]);

  const activePath = pendingHref ?? pathname;
  const settingsActive = isActivePath(activePath, "/ajustes");

  function renderSidebarItem(item: NavItem) {
    const active = isActivePath(activePath, item.href);
    const Icon = item.icon;

    return (
      <li key={item.href}>
        <Link
          href={item.href}
          prefetch={true}
          onClick={(event) => markPendingNavigation(event, item.href)}
          aria-current={active ? "page" : undefined}
          className={cn(
            "group relative flex min-h-11 items-center gap-3 rounded-[14px] px-3.5 py-2.5",
            "text-[13.5px] font-semibold tracking-[-0.01em] transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
            active
              ? "bg-mint/[0.085] text-ink"
              : "text-mist hover:bg-veil-strong hover:text-ink",
          )}
        >
          {active ? (
            <span
              className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-mint shadow-glow"
              aria-hidden="true"
            />
          ) : null}
          <Icon
            className={cn(
              "size-[18px] shrink-0 transition-colors",
              active ? "text-mint" : "text-dim group-hover:text-mist",
            )}
            strokeWidth={active ? 2.1 : 1.75}
            aria-hidden="true"
          />
          <span className="min-w-0 truncate">{item.label}</span>
          {item.badge ? (
            <span
              className={cn(
                "ml-auto shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[8px] font-semibold uppercase leading-none tracking-[0.12em]",
                active
                  ? "border-mint/30 bg-mint/[0.1] text-mint"
                  : "border-line bg-veil text-dim group-hover:border-line-strong group-hover:text-mist",
              )}
            >
              {item.badge}
            </span>
          ) : active ? (
            <span className="ml-auto size-1.5 shrink-0 rounded-full bg-mint/80" aria-hidden="true" />
          ) : null}
        </Link>
      </li>
    );
  }

  // Marca el destino como activo en el mismo clic, sin esperar al servidor.
  function markPendingNavigation(event: ReactMouseEvent<HTMLAnchorElement>, href: string) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      href === pathname
    ) {
      return;
    }
    setPendingHref(href);
  }

  return (
    <div className="min-h-dvh">
      <a
        href="#contenido-principal"
        className="sr-only z-[100] rounded-xl bg-mint px-4 py-3 text-sm font-bold text-on-mint focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Saltar al contenido
      </a>

      <div className="app-backdrop" aria-hidden="true" />

      {/* Sidebar de escritorio */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[254px] flex-col border-r border-line bg-chrome/90 backdrop-blur-2xl lg:flex">
        <div className="flex shrink-0 items-center justify-between gap-2 px-6 pb-8 pt-8">
          <BrandLockup href="/" size="md" />
          <ThemeToggle />
        </div>

        <nav
          aria-label="Navegación principal"
          className="min-h-0 flex-1 overflow-y-auto px-4 pb-2"
        >
          <p className="px-3.5 font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-faint">
            Espacio de trabajo
          </p>
          <ul className="mt-3 space-y-1">
            {PRIMARY_NAV_ITEMS.map(renderSidebarItem)}
          </ul>

          <hr className="mx-1 my-4 h-px border-0 bg-line" aria-hidden="true" />
          <p className="px-3.5 font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-faint">
            Herramientas
          </p>
          <ul className="mt-3 space-y-1">
            {TOOL_NAV_ITEMS.map(renderSidebarItem)}
          </ul>

          <div className="mt-4 px-0.5">
            <QuickTradeButton fullWidth />
          </div>
        </nav>

        <div className="mt-auto shrink-0 px-4 pb-4">
          <div className="mb-3 rounded-2xl border border-line bg-veil-soft px-4 py-3.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="size-3.5 text-mint" aria-hidden="true" />
              <p className="font-mono text-[9px] font-medium uppercase tracking-[0.14em] text-mist">
                Datos privados
              </p>
            </div>
            <p className="mt-2 text-[11px] leading-[1.6] text-dim">
              Tu Bitácora Maestra y tus cuentas quedan aisladas por usuario con RLS.
            </p>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-line bg-inset px-2 py-2">
            <UserAvatar email={userEmail} className="size-8 text-[11px]" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[11px] font-semibold text-ink" title={userEmail}>
                {userEmail}
              </p>
              <p className="mt-0.5 text-[9.5px] text-dim">Sesión activa</p>
            </div>
            <SignOutButton variant="icon" className="size-9 rounded-[10px]" />
          </div>
        </div>
      </aside>

      {/* Cabecera móvil */}
      <header className="sticky top-0 z-30 border-b border-line/75 bg-void/[0.86] backdrop-blur-xl lg:hidden">
        <div className="safe-top" />
        <div className="flex h-[4.15rem] items-center justify-between px-5 sm:px-8">
          <BrandLockup href="/" size="md" showTagline={false} />
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="hidden items-center gap-1.5 rounded-full border border-line px-2.5 py-1 font-mono text-[8px] uppercase tracking-[0.13em] text-dim sm:inline-flex">
              <span className="size-1.5 rounded-full bg-mint" aria-hidden="true" />
              Privado
            </span>
            <ThemeToggle />
            <Link
              href="/ajustes"
              prefetch={true}
              onClick={(event) => markPendingNavigation(event, "/ajustes")}
              aria-current={settingsActive ? "page" : undefined}
              aria-label="Ajustes"
              title="Ajustes"
              className={cn(
                "mobile-settings-link inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-3",
                "max-[359px]:w-11 max-[359px]:px-0",
                "text-[12px] font-bold tracking-[-0.01em] transition-colors duration-150",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint focus-visible:ring-offset-2 focus-visible:ring-offset-void",
                settingsActive
                  ? "bg-mint/[0.12] text-mint shadow-glow"
                  : "bg-veil text-mist hover:bg-mint/[0.08] hover:text-mint",
              )}
            >
              <Settings
                className="size-[17px] shrink-0"
                strokeWidth={settingsActive ? 2.1 : 1.8}
                aria-hidden="true"
              />
              <span className="max-[359px]:hidden">Ajustes</span>
            </Link>
            <MobileNavMenu
              items={PRIMARY_NAV_ITEMS}
              secondaryItems={TOOL_NAV_ITEMS}
              activePath={activePath}
              onNavigate={(href) => {
                if (href !== pathname) setPendingHref(href);
              }}
            />
          </div>
        </div>
      </header>

      {/* Contenido */}
      <div className="lg:pl-[254px]">
        <main
          id="contenido-principal"
          tabIndex={-1}
          className="relative mx-auto w-full max-w-[1320px] px-5 pb-40 pt-7 focus:outline-none sm:px-8 sm:pt-9 lg:px-10 lg:pb-24 lg:pt-11 xl:px-14"
        >
          {children}
        </main>
      </div>

      {/* Barra inferior móvil */}
      <nav
        aria-label="Navegación principal"
        className="mobile-nav fixed inset-x-0 bottom-0 z-40 border-t border-line lg:hidden"
      >
        <ul className="mx-auto grid max-w-xl grid-cols-5 px-1.5 pt-1.5 sm:px-6">
          {MOBILE_NAV_ITEMS.map((item) => {
            const active = isActivePath(activePath, item.href);
            const Icon = item.icon;

            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  prefetch={true}
                  onClick={(event) => markPendingNavigation(event, item.href)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "group relative flex min-h-[3.65rem] flex-col items-center justify-center gap-1.5 rounded-2xl",
                    "text-[10px] font-semibold tracking-[0.01em] transition-colors duration-150",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                    active ? "text-mint" : "text-dim hover:text-mist",
                  )}
                >
                  {active ? (
                    <span
                      className="absolute inset-x-5 top-0 h-[2px] rounded-full bg-mint shadow-glow"
                      aria-hidden="true"
                    />
                  ) : null}
                  <Icon
                    className="size-[20px]"
                    strokeWidth={active ? 2.2 : 1.7}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      <QuickTradeFab />
    </div>
  );
}
