"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/format";

/** Texto editable compacto: 0.5 → "0.5", 10000 → "10000", NaN → "". */
function formatDraft(value: number): string {
  if (!Number.isFinite(value)) return "";
  return String(Math.round(value * 1_000_000) / 1_000_000);
}

/** Acepta punto o coma decimal; cualquier otra cosa devuelve NaN. */
function parseDraft(raw: string): number {
  const normalized = raw.trim().replace(/\s+/g, "").replace(",", ".");
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) return Number.NaN;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : Number.NaN;
}

/**
 * Campo numérico editable con borrador de texto propio. Permite escribir con
 * coma decimal, borrar sin que el valor salte a 0 y ver el error de validación
 * del motor debajo. Cuando el valor cambia desde fuera (preset, chips…) el
 * texto se sincroniza; mientras escribes no se pisa lo que tecleaste.
 */
export function PropFirmNumberField({
  id,
  label,
  value,
  onChange,
  prefix,
  suffix,
  hint,
  error,
  className,
  placeholder,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (value: number) => void;
  prefix?: string;
  suffix?: string;
  hint?: string;
  error?: string;
  className?: string;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState(() => formatDraft(value));

  useEffect(() => {
    if (!Number.isFinite(value)) return;
    const parsed = parseDraft(draft);
    if (Number.isNaN(parsed) || Math.abs(parsed - value) > 1e-9) {
      setDraft(formatDraft(value));
    }
  }, [value, draft]);

  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;

  return (
    <div className={cn("min-w-0", className)}>
      <label
        htmlFor={id}
        className="block text-[10px] font-medium uppercase tracking-[0.09em] text-dim"
      >
        {label}
      </label>
      <div className="relative mt-2">
        {prefix ? (
          <span
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-[13px] font-medium text-dim"
            aria-hidden="true"
          >
            {prefix}
          </span>
        ) : null}
        <input
          id={id}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          placeholder={placeholder}
          onChange={(event) => {
            const raw = event.target.value;
            setDraft(raw);
            onChange(parseDraft(raw));
          }}
          onBlur={() => {
            if (Number.isFinite(value)) setDraft(formatDraft(value));
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(
            "field h-11 min-h-11 w-full px-3 font-mono text-[15px] font-semibold tabular-nums",
            prefix && "pl-7",
            suffix && "pr-9",
            error && "border-coral/60",
          )}
        />
        {suffix ? (
          <span
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[12px] font-medium text-dim"
            aria-hidden="true"
          >
            {suffix}
          </span>
        ) : null}
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="mt-1 text-[10px] leading-snug text-coral">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1 text-[10px] leading-snug text-faint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export type PropFirmOption<T extends string | number> = {
  value: T;
  label: string;
  sublabel?: string;
};

/** Grupo de opciones segmentado, táctil y accesible (role="group" + aria-pressed). */
export function PropFirmOptionGroup<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  value: T;
  options: readonly PropFirmOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div className={className}>
      <p className="text-[10px] font-medium uppercase tracking-[0.09em] text-dim">{label}</p>
      <div
        role="group"
        aria-label={label}
        className={cn(
          "mt-2 grid gap-1.5",
          options.length === 2 ? "grid-cols-2" : "grid-cols-3",
        )}
      >
        {options.map((option) => {
          const active = option.value === value;
          return (
            <button
              key={String(option.value)}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(option.value)}
              className={cn(
                "flex min-h-[44px] flex-col items-center justify-center rounded-[13px] border px-2 py-1.5 text-center",
                "transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint",
                active
                  ? "border-mint/40 bg-mint/[0.09] text-ink"
                  : "border-line bg-inset text-mist hover:border-line-strong hover:text-ink",
              )}
            >
              <span className="text-[11px] font-semibold leading-tight tracking-[-0.01em]">
                {option.label}
              </span>
              {option.sublabel ? (
                <span
                  className={cn(
                    "mt-0.5 font-mono text-[8.5px] font-medium leading-tight",
                    active ? "text-mint" : "text-dim",
                  )}
                >
                  {option.sublabel}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Interruptor táctil Sí / No con etiqueta visible y estado anunciado. */
export function PropFirmSwitch({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={`${label}: ${checked ? "sí" : "no"}. Tocar para ${
        checked ? "desactivar" : "activar"
      }.`}
      onClick={() => onChange(!checked)}
      className="flex min-h-[52px] w-full items-center gap-3 rounded-[14px] border border-line bg-inset px-3 py-2.5 text-left transition-colors duration-150 hover:border-line-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[11.5px] font-semibold text-ink">{label}</span>
        <span className="mt-0.5 block text-[10px] leading-snug text-dim">{description}</span>
      </span>
      <span
        className={cn(
          "shrink-0 font-mono text-[10.5px] font-semibold",
          checked ? "text-mint" : "text-dim",
        )}
      >
        {checked ? "Sí" : "No"}
      </span>
      <span
        className={cn(
          "flex h-6 w-10 shrink-0 items-center rounded-full border p-[3px] transition-colors duration-150",
          checked ? "border-mint/40 bg-mint/20" : "border-line-strong bg-veil-strong",
        )}
        aria-hidden="true"
      >
        <span
          className={cn(
            "size-4 rounded-full transition-transform duration-150",
            checked ? "translate-x-4 bg-mint" : "translate-x-0 bg-mist",
          )}
        />
      </span>
    </button>
  );
}
