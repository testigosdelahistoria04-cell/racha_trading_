"use client";

import { ChevronRight, Menu, X, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { createPortal } from "react-dom";
import { BrandLockup } from "@/components/brand/Brand";
import { cn } from "@/lib/format";

export type MobileNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  badge?: string;
};

function isPathActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Menú completo de navegación móvil. La barra inferior conserva sus 5 accesos
 * históricos; este panel, abierto desde la cabecera, hace accesibles todas las
 * secciones (incluida Informes) y Ajustes sin apretar los rótulos.
 */
export function MobileNavMenu({
  items,
  secondaryItems = [],
  activePath,
  onNavigate,
}: {
  items: readonly MobileNavItem[];
  secondaryItems?: readonly MobileNavItem[];
  activePath: string;
  onNavigate: (href: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => closeRef.current?.focus());

    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;

      const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previousOverflow;
      triggerRef.current?.focus();
    };
  }, [open]);

  function handleNavigate(
    event: ReactMouseEvent<HTMLAnchorElement>,
    href: string,
  ): void {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    onNavigate(href);
    setOpen(false);
  }

  function renderMenuItem(item: MobileNavItem) {
    const active = isPathActive(activePath, item.href);
    const Icon = item.icon;
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          prefetch={true}
          onClick={(event) => handleNavigate(event, item.href)}
          aria-current={active ? "page" : undefined}
          className={cn(
            "flex min-h-[3.25rem] items-center gap-3 rounded-2xl border px-3.5 py-2.5",
            "text-[13.5px] font-semibold tracking-[-0.01em] transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
            active
              ? "border-mint/25 bg-mint/[0.08] text-ink"
              : "border-transparent text-mist hover:bg-veil-strong hover:text-ink",
          )}
        >
          <span
            className={cn(
              "flex size-9 shrink-0 items-center justify-center rounded-xl border",
              active
                ? "border-mint/20 bg-mint/[0.08] text-mint"
                : "border-line bg-veil text-dim",
            )}
          >
            <Icon className="size-[17px]" strokeWidth={active ? 2.1 : 1.75} aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.badge ? (
            <span
              className={cn(
                "shrink-0 rounded-md border px-1.5 py-0.5 font-mono text-[8px] font-semibold uppercase leading-none tracking-[0.12em]",
                active
                  ? "border-mint/30 bg-mint/[0.1] text-mint"
                  : "border-line bg-veil text-dim",
              )}
            >
              {item.badge}
            </span>
          ) : null}
          <ChevronRight
            className={cn("size-4 shrink-0", active ? "text-mint" : "text-faint")}
            strokeWidth={1.8}
            aria-hidden="true"
          />
        </Link>
      </li>
    );
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Abrir menú de navegación"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls="mobile-navigation-menu"
        title="Menú"
        className={cn(
          "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-veil text-mist",
          "transition-colors duration-150 hover:border-mint/45 hover:bg-mint/[0.08] hover:text-mint",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint focus-visible:ring-offset-2 focus-visible:ring-offset-void",
        )}
      >
        <Menu className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
      </button>

      {open
        ? createPortal(
            <div
              id="mobile-navigation-menu"
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-navigation-title"
              className="fixed inset-0 z-[80] lg:hidden"
            >
              <button
                type="button"
                aria-label="Cerrar menú"
                tabIndex={-1}
                onClick={() => setOpen(false)}
                className="absolute inset-0 size-full cursor-default bg-void/80 backdrop-blur-sm"
              />

              <div
                ref={panelRef}
                className="surface-card shadow-dialog absolute inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] max-h-[calc(100dvh-1.5rem)] overflow-y-auto rounded-[26px] p-4 sm:inset-x-6 sm:p-5"
              >
                <div className="flex items-start justify-between gap-4 border-b border-line pb-4">
                  <div className="min-w-0">
                    <BrandLockup size="sm" showTagline={false} />
                    <p className="eyebrow mt-3 text-mint">Navegación</p>
                    <h2
                      id="mobile-navigation-title"
                      className="mt-1 text-[20px] font-semibold tracking-[-0.035em] text-ink"
                    >
                      Explora Racha
                    </h2>
                  </div>
                  <button
                    ref={closeRef}
                    type="button"
                    onClick={() => setOpen(false)}
                    aria-label="Cerrar menú de navegación"
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-veil text-mist transition-colors hover:border-mint/40 hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                  >
                    <X className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
                  </button>
                </div>

                <nav aria-label="Menú móvil" className="mt-3">
                  <ul className="grid gap-1">
                    {items.map(renderMenuItem)}
                  </ul>

                  {secondaryItems.length > 0 ? (
                    <>
                      <hr className="mx-1 my-3 h-px border-0 bg-line" aria-hidden="true" />
                      <p className="px-2 pb-2 font-mono text-[9px] font-medium uppercase tracking-[0.18em] text-faint">
                        Herramientas
                      </p>
                      <ul className="grid gap-1">
                        {secondaryItems.map(renderMenuItem)}
                      </ul>
                    </>
                  ) : null}
                </nav>

                <p className="mt-4 px-1 text-[10.5px] leading-relaxed text-dim">
                  Tu espacio es privado: la Bitácora, las cuentas y los informes quedan aislados
                  por usuario.
                </p>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
