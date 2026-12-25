"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/providers/ThemeProvider";
import { cn } from "@/lib/format";

/**
 * Botón rápido Día / Noche. Muestra el icono del modo al que lleva el toque:
 * Sol cuando estás en noche, Luna cuando estás en día. 44 px de área táctil.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const label = isDark
    ? "Cambiar a modo día (claro)"
    : "Cambiar a modo noche (oscuro)";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-line bg-veil text-mist",
        "transition-colors duration-150 hover:border-mint/45 hover:bg-mint/[0.08] hover:text-mint",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint focus-visible:ring-offset-2 focus-visible:ring-offset-void",
        className,
      )}
    >
      {isDark ? (
        <Sun className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
      ) : (
        <Moon className="size-[18px]" strokeWidth={1.9} aria-hidden="true" />
      )}
    </button>
  );
}
