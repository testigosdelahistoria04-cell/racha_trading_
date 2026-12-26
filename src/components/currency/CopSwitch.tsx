"use client";

import { cn } from "@/lib/format";

export function CopSwitch({
  enabled,
  onChange,
  label,
}: {
  enabled: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={enabled}
      aria-label={label}
      onClick={() => onChange(!enabled)}
      className={cn(
        "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-150",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint focus-visible:ring-offset-2 focus-visible:ring-offset-surface",
        enabled ? "border-mint/50 bg-mint/80" : "border-line bg-veil-strong",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none block size-4 rounded-full shadow-sm transition-transform duration-150",
          enabled ? "translate-x-[22px] bg-void" : "translate-x-[3px] bg-mist",
        )}
      />
    </button>
  );
}
