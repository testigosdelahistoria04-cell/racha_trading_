import { cn } from "@/lib/format";

/**
 * Insignia de una Cuenta de Fondeo CFD (Prop Firm). El texto se calcula con
 * los valores guardados: etapa actual y objetivo, o etapa Fondeada y split.
 */
export function PropFirmBadge({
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
        "inline-flex max-w-full shrink-0 items-center gap-1 rounded-full border border-gold/25 bg-gold/[0.07] font-mono font-medium leading-none tracking-[0.04em] text-gold",
        size === "xs" ? "px-2 py-0.5 text-[7.5px]" : "px-2.5 py-1 text-[9px]",
        className,
      )}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
