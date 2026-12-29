import type { ReactNode } from "react";
import { cn } from "@/lib/format";

type PageHeaderProps = {
  eyebrow: string;
  title: ReactNode;
  description?: ReactNode;
  /** Contenido adicional bajo la descripción (insignias, notas de contexto…). */
  meta?: ReactNode;
  action?: ReactNode;
  className?: string;
  /**
   * En escritorio reduce la altura de la cabecera (título/descripción más
   * anchos y con menos margen). En móvil conserva exactamente el diseño base.
   */
  compact?: boolean;
};

export function PageHeader({
  eyebrow,
  title,
  description,
  meta,
  action,
  className,
  compact = false,
}: PageHeaderProps) {
  return (
    <header
      className={cn(
        "rise flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between sm:gap-8",
        compact && "lg:items-center lg:gap-4",
        className,
      )}
    >
      <div className={cn("min-w-0 max-w-2xl", compact && "lg:max-w-4xl")}>
        <p className="eyebrow flex items-center gap-2.5 text-mint">
          <span className="h-px w-5 bg-mint/45" aria-hidden="true" />
          {eyebrow}
        </p>
        <h1
          className={cn(
            "mt-3 font-semibold leading-[1.03] tracking-[-0.055em] text-ink",
            compact
              ? "text-[clamp(2rem,6vw,3.1rem)] lg:mt-2 lg:text-[clamp(1.75rem,2.6vw,2.35rem)]"
              : "text-[clamp(2rem,6vw,3.1rem)]",
          )}
        >
          {title}
        </h1>
        {description ? (
          <p
            className={cn(
              "mt-3.5 max-w-xl text-[0.93rem] leading-relaxed text-mist sm:text-[0.97rem]",
              compact && "lg:mt-2 lg:max-w-4xl lg:text-[0.9rem] lg:leading-snug",
            )}
          >
            {description}
          </p>
        ) : null}
        {meta ? <div className="mt-4">{meta}</div> : null}
      </div>

      {action ? <div className="w-full shrink-0 sm:w-auto">{action}</div> : null}
    </header>
  );
}
