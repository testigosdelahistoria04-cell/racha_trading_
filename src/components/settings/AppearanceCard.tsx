"use client";

import { Check, Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { cn } from "@/lib/format";
import type { ThemePreference } from "@/lib/theme";

type ThemeOption = {
  value: ThemePreference;
  label: string;
  tag: string;
  description: string;
  icon: LucideIcon;
};

const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    value: "dark",
    label: "Modo noche",
    tag: "Oscuro",
    description: "El alto contraste original de Racha.",
    icon: Moon,
  },
  {
    value: "light",
    label: "Modo día",
    tag: "Claro",
    description: "Fondos claros y métricas nítidas.",
    icon: Sun,
  },
  {
    value: "system",
    label: "Automático",
    tag: "Sistema",
    description: "Sigue la preferencia de tu dispositivo.",
    icon: Monitor,
  },
];

/** Tarjeta de Ajustes con las tres preferencias de tema: noche, día y sistema. */
export function AppearanceCard() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <section
      className="surface-card rise-late overflow-hidden"
      aria-labelledby="appearance-title"
    >
      <div className="hairline-top" aria-hidden="true" />
      <div className="p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="eyebrow text-mint">Apariencia</p>
            <h2
              id="appearance-title"
              className="mt-2 text-[19px] font-semibold tracking-[-0.03em] text-ink"
            >
              Día o noche, a tu manera.
            </h2>
          </div>
          <span className="flex size-10 shrink-0 items-center justify-center rounded-[13px] border border-mint/15 bg-mint/[0.045] text-mint">
            {isDark ? (
              <Moon className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            ) : (
              <Sun className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            )}
          </span>
        </div>

        <p className="mt-3 text-[13px] leading-[1.75] text-mist">
          Elige cómo se ve Racha. El cambio es inmediato y tu preferencia se recuerda en este
          dispositivo.
        </p>

        <fieldset className="mt-5">
          <legend className="sr-only">Tema de la aplicación</legend>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {THEME_OPTIONS.map((option) => {
              const Icon = option.icon;
              const active = theme === option.value;

              return (
                <label key={option.value} className="relative block cursor-pointer">
                  <input
                    type="radio"
                    name="racha-theme-preference"
                    value={option.value}
                    checked={active}
                    onChange={() => setTheme(option.value)}
                    className="peer sr-only"
                  />
                  <span
                    className={cn(
                      "flex h-full min-h-[78px] items-center gap-3 rounded-2xl border border-line bg-veil p-3 text-left",
                      "transition-colors duration-150 hover:border-line-strong",
                      "peer-checked:border-mint/45 peer-checked:bg-mint/[0.07]",
                      "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-mint",
                      "sm:flex-col sm:items-start sm:gap-2.5",
                    )}
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-mint/15 bg-mint/[0.05] text-mint">
                      <Icon className="size-4" strokeWidth={1.85} aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
                        {option.label}
                      </span>
                      <span className="mt-0.5 block font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-dim">
                        {option.tag}
                      </span>
                      <span className="mt-1 block text-[10.5px] leading-snug text-dim">
                        {option.description}
                      </span>
                    </span>
                  </span>
                  <Check
                    className="pointer-events-none absolute right-3 top-3 size-3.5 text-mint opacity-0 transition-opacity peer-checked:opacity-100"
                    strokeWidth={2.5}
                    aria-hidden="true"
                  />
                </label>
              );
            })}
          </div>
        </fieldset>

        <p
          role="status"
          aria-live="polite"
          className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] leading-relaxed text-dim"
        >
          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
            <span className="size-1.5 rounded-full bg-mint" aria-hidden="true" />
            {isDark ? "Modo noche activo" : "Modo día activo"}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {theme === "system"
              ? "Siguiendo la preferencia del sistema."
              : "Preferencia guardada en este dispositivo."}
          </span>
        </p>
      </div>
    </section>
  );
}
