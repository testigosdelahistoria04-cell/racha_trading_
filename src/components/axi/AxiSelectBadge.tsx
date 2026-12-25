import { cn } from "@/lib/format";

/**
 * Insignia discreta para cuentas Axi Select. El texto se calcula en
 * `axiSelectBadgeLabel` con los valores realmente guardados, de modo que una
 * fase personalizada nunca se anuncia con el multiplicador de otra fase.
 */
export function AxiSelectBadge({
  label,
  size = "sm",
  className,
}: {
  label: string;
  size?: "sm" | "xs";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full shrink-0 items-center gap-1 rounded-full border border-sky/20 bg-sky/[0.06] font-mono font-medium leading-none tracking-[0.04em] text-sky",
        size === "xs" ? "px-2 py-0.5 text-[7.5px]" : "px-2.5 py-1 text-[9px]",
        className,
      )}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-sky" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
