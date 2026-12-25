"use client";

import { CalendarDays, WalletCards } from "lucide-react";
import Link from "next/link";
import { CalendarView } from "@/components/calendar/CalendarView";
import { AccountSwitcher } from "@/components/dashboard/AccountSwitcher";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { PageHeader } from "@/components/ui/PageHeader";

export function CalendarPageView() {
  const { portfolios, activePortfolio } = useWorkspace();

  return (
    <div className="pb-1">
      <PageHeader
        eyebrow="Calendario operativo"
        title={
          <>
            Tu mes, <span className="text-mint">día a día.</span>
          </>
        }
        description="Una cuadrícula mensual de lunes a domingo con el resultado neto de cada jornada, su equivalente en dinero y las operaciones exactas detrás de cada día. Cambia de cuenta para ver otro historial."
        action={portfolios.length > 0 ? <AccountSwitcher /> : undefined}
      />

      {!activePortfolio ? (
        <section
          className="surface-card rise-late mt-7 overflow-hidden"
          aria-labelledby="calendar-no-account-title"
        >
          <div className="hairline-top" aria-hidden="true" />
          <div className="flex flex-col items-start gap-5 p-6 sm:p-8">
            <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint/85">
              <WalletCards className="size-5" strokeWidth={1.7} aria-hidden="true" />
            </span>
            <div>
              <p className="eyebrow text-mint/75">Cuenta pendiente</p>
              <h2
                id="calendar-no-account-title"
                className="mt-2.5 text-[22px] font-semibold tracking-[-0.035em] text-ink"
              >
                El calendario necesita una cuenta activa
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
                No encontramos un portafolio para tu usuario. Crea una cuenta en Cuentas o vuelve a
                ejecutar el esquema de Supabase y recarga la página.
              </p>
            </div>
            <Link href="/cuentas" className="btn-ghost px-4">
              <CalendarDays className="size-4" strokeWidth={1.8} aria-hidden="true" />
              Ir a Cuentas
            </Link>
          </div>
        </section>
      ) : (
        <CalendarView key={activePortfolio.id} />
      )}
    </div>
  );
}
