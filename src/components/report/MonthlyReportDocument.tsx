import { BrandLockup } from "@/components/brand/Brand";
import { AxiSelectBadge } from "@/components/axi/AxiSelectBadge";
import { WEEKDAY_SHORT_ES, type CalendarDaySign } from "@/lib/calendar";
import {
  cn,
  formatCurrency,
  formatNumber,
  formatPercent,
  formatR,
} from "@/lib/format";
import {
  formatCop,
  formatCopEquivalent,
  formatCopUpdatedAt,
  resolveCopConversion,
  type CopCurrencySettings,
} from "@/lib/currencyCop";
import type { MonthlyReport, MonthlyReportAssetRow } from "@/lib/monthlyReport";
import { formatReportRWithReturnPct } from "@/lib/performanceReport";
import { propFirmPayoutFrequencyLabel } from "@/lib/propFirmAccount";

function signedCurrency(value: number, currency: string): string {
  const absolute = Math.abs(value);
  const formatted = formatCurrency(absolute, currency);
  if (absolute < 0.005) return formatted;
  return `${value > 0 ? "+" : "\u2212"}${formatted}`;
}

function toneForValue(value: number): string {
  if (value > 0) return "text-mint";
  if (value < 0) return "text-coral";
  return "text-ink";
}

function percentOrDash(value: number | null, decimals = 1): string {
  return value === null ? "—" : formatPercent(value, { decimals });
}

const DAY_TONE: Record<CalendarDaySign, string> = {
  positive: "text-mint",
  negative: "text-coral",
  flat: "text-gold",
};

const DAY_BACKGROUND: Record<CalendarDaySign, string> = {
  positive: "bg-mint/[0.075]",
  negative: "bg-coral/[0.065]",
  flat: "bg-gold/[0.055]",
};

const DAY_DOT: Record<CalendarDaySign, string> = {
  positive: "bg-mint",
  negative: "bg-coral",
  flat: "bg-gold",
};

function ReportKpi({
  label,
  value,
  hint,
  tone = "text-ink",
  copValue,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  tone?: string;
  /** Equivalente en COP debajo del importe principal (si la conversión está activa). */
  copValue?: string | null;
}) {
  return (
    <div className="break-inside-avoid rounded-[9px] border border-line bg-inset px-3 py-2.5">
      <p className="text-[8px] font-semibold uppercase leading-tight tracking-[0.11em] text-dim">
        {label}
      </p>
      <p
        className={cn(
          "mt-1.5 font-mono text-[18px] font-semibold leading-none tracking-[-0.04em] tabular-nums",
          tone,
        )}
      >
        {value}
      </p>
      {copValue ? (
        <p className="mt-1 font-mono text-[10px] font-medium leading-none tracking-[-0.02em] tabular-nums text-mist">
          {copValue}
        </p>
      ) : null}
      {hint ? <p className="mt-1.5 text-[8.5px] leading-snug text-dim">{hint}</p> : null}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-[7.5px] font-semibold uppercase tracking-[0.11em] text-dim">
        {label}
      </dt>
      <dd className="mt-0.5 truncate text-[10.5px] font-semibold text-ink" title={value}>
        {value}
      </dd>
    </div>
  );
}

function AssetRows({ assets, currency }: { assets: MonthlyReportAssetRow[]; currency: string }) {
  return (
    <table className="mt-2 w-full border-collapse text-[10px]">
      <thead>
        <tr className="border-y border-line bg-inset text-left font-mono text-[7.5px] uppercase tracking-[0.08em] text-dim">
          <th className="py-1.5 pl-2.5 pr-3 font-semibold">Activo</th>
          <th className="px-2 py-1.5 text-right font-semibold">Ops</th>
          <th className="px-2 py-1.5 text-right font-semibold">Acierto</th>
          <th className="px-2 py-1.5 text-right font-semibold">Expectativa</th>
          <th className="px-2 py-1.5 text-right font-semibold">Total R</th>
          <th className="py-1.5 pl-2 pr-2.5 text-right font-semibold">Total $</th>
        </tr>
      </thead>
      <tbody>
        {assets.map((asset) => (
          <tr key={asset.simbolo} className="break-inside-avoid border-b border-line last:border-b-0">
            <td className="py-1.5 pl-2.5 pr-3 font-mono text-[10.5px] font-semibold tracking-[0.01em] text-ink">
              {asset.simbolo}
            </td>
            <td className="px-2 py-1.5 text-right font-mono text-[10px] text-mist tabular-nums">
              {asset.trades}
            </td>
            <td className="px-2 py-1.5 text-right tabular-nums">
              <span className="font-mono text-[10px] font-semibold text-ink">
                {percentOrDash(asset.winRatePct, 1)}
              </span>
              <span className="ml-1.5 text-[8px] text-dim">
                {asset.wins}G · {asset.losses}P
                {asset.breakEven > 0 ? ` · ${asset.breakEven}E` : ""}
              </span>
            </td>
            <td
              className={cn(
                "px-2 py-1.5 text-right font-mono text-[10px] tabular-nums",
                asset.expectancyR === null
                  ? "text-dim"
                  : toneForValue(asset.expectancyR),
              )}
            >
              {asset.expectancyR === null ? "—" : formatR(asset.expectancyR)}
            </td>
            <td
              className={cn(
                "px-2 py-1.5 text-right font-mono text-[10px] font-semibold tabular-nums",
                toneForValue(asset.totalR),
              )}
            >
              {formatR(asset.totalR)}
            </td>
            <td
              className={cn(
                "py-1.5 pl-2 pr-2.5 text-right font-mono text-[10px] font-semibold tabular-nums",
                toneForValue(asset.totalUsd),
              )}
            >
              {signedCurrency(asset.totalUsd, currency)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Hoja ejecutiva mensual en formato A4. Solo se muestra al imprimir (portal
 * controlado por useMonthlyReportPrinter); el CSS de impresión fuerza la
 * paleta clara de --racha-* para que Día y Noche impriman igual de legibles.
 */
export type MonthlyReportCopPreference = Pick<CopCurrencySettings, "enabled" | "trm"> & {
  updatedAt?: string | null;
};

export function MonthlyReportDocument({
  report,
  cop = null,
}: {
  report: MonthlyReport;
  /** Preferencia de conversión a COP leída de localStorage al imprimir. */
  cop?: MonthlyReportCopPreference | null;
}) {
  const { summary, currency } = report;
  const hasActivity = report.hasActivity;
  const copConversion = resolveCopConversion(cop, currency);
  const copEquivalent = (valueUsd: number): string | null =>
    copConversion ? formatCopEquivalent(valueUsd, copConversion.trm) : null;
  const drawdownLimitLabel =
    report.drawdownLimitPct === null
      ? "Sin límite"
      : `${formatPercent(report.drawdownLimitPct, {
          decimals: report.drawdownLimitPct % 1 === 0 ? 0 : 2,
        })} · ${report.drawdownType === "trailing" ? "trailing" : "estático"}`;

  return (
    <article
      className="monthly-report-document text-ink"
      aria-label={`Reporte ejecutivo mensual de ${report.accountName} para ${report.monthLabel}`}
    >
      {/* Encabezado */}
      <header>
        <div className="flex items-start justify-between gap-6">
          <div className="flex items-center gap-2.5">
            <BrandLockup size="md" showTagline={false} />
            <span className="h-5 w-px bg-line" aria-hidden="true" />
            <span className="font-mono text-[8.5px] font-semibold uppercase leading-[1.5] tracking-[0.16em] text-dim">
              Reporte
              <br />
              ejecutivo mensual
            </span>
          </div>
          <div className="text-right">
            <p className="font-mono text-[7.5px] font-semibold uppercase tracking-[0.13em] text-dim">
              Generado en Bogotá
            </p>
            <p className="mt-1 font-mono text-[9.5px] font-medium leading-snug text-ink">
              {report.generatedLabel}
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-[8px] font-semibold uppercase tracking-[0.16em] text-mint">
              Cuenta auditada
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
              <h1 className="break-words text-[27px] font-bold leading-[1.05] tracking-[-0.045em] text-ink">
                {report.accountName}
              </h1>
              {report.axiSelect ? (
                <AxiSelectBadge label={report.axiSelect.badgeLabel} size="xs" />
              ) : null}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <p className="text-[17px] font-semibold leading-tight tracking-[-0.03em] text-ink">
              {report.monthLabel}
            </p>
            <p
              className={cn(
                "mt-1.5 font-mono text-[12px] font-semibold leading-none tracking-[-0.02em] tabular-nums",
                hasActivity ? toneForValue(summary.totalR) : "text-dim",
              )}
            >
              {formatReportRWithReturnPct(summary.totalR, summary.returnPct)}
            </p>
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-4 gap-3 border-y border-line py-2.5">
          <Fact label="Capital base" value={formatCurrency(report.capitalBase, currency)} />
          <Fact
            label="Riesgo por operación"
            value={formatPercent(report.riskPerOperation, { fraction: true, decimals: 2 })}
          />
          <Fact
            label="Interés compuesto"
            value={report.compounding ? "Sí · sobre equity" : "No · riesgo fijo"}
          />
          <Fact label="Límite drawdown máx." value={drawdownLimitLabel} />
        </dl>
      </header>

      {report.axiSelect ? (
        <section
          className="mt-3 break-inside-avoid rounded-[10px] border border-sky/25 bg-sky/[0.055] px-3 py-2.5"
          aria-label="Resumen Axi Select del mes"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-mono text-[7.5px] font-semibold uppercase tracking-[0.12em] text-sky">
              Axi Select · Ganancia Neta Retirable estimada
            </p>
            <div className="text-right">
              <p
                className={cn(
                  "font-mono text-[17px] font-semibold leading-none tracking-[-0.04em] tabular-nums",
                  report.axiSelect.gananciaNetaRetirable > 0.005
                    ? "text-mint"
                    : "text-ink",
                )}
              >
                {signedCurrency(report.axiSelect.gananciaNetaRetirable, currency)}
              </p>
              {copEquivalent(report.axiSelect.gananciaNetaRetirable) ? (
                <p className="mt-1 font-mono text-[10px] font-medium leading-none tracking-[-0.02em] tabular-nums text-mist">
                  {copEquivalent(report.axiSelect.gananciaNetaRetirable)}
                </p>
              ) : null}
            </div>
          </div>
          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[8px] leading-snug">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-dim">PnL cuenta base</dt>
              <dd
                className={cn(
                  "font-mono text-[9px] font-semibold tabular-nums",
                  toneForValue(report.axiSelect.basePnlUsd),
                )}
              >
                {signedCurrency(report.axiSelect.basePnlUsd, currency)}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-dim">Capital de asignación simulado</dt>
              <dd className="font-mono text-[9px] font-semibold tabular-nums text-ink">
                {formatCurrency(report.axiSelect.capitalAsignacion, currency)}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-dim">PnL de asignación</dt>
              <dd
                className={cn(
                  "font-mono text-[9px] font-semibold tabular-nums",
                  toneForValue(report.axiSelect.pnlAsignacion),
                )}
              >
                {signedCurrency(report.axiSelect.pnlAsignacion, currency)}
              </dd>
            </div>
          </dl>
          {report.axiSelect.esNegativo ? (
            <p className="mt-1.5 text-[8px] leading-snug text-coral">
              Las pérdidas solo afectan tu cuenta base: el Profit Share no aplica sobre
              resultados negativos y lo retirable es {formatCurrency(0, currency)}.
            </p>
          ) : null}
        </section>
      ) : null}

      {report.propFirm ? (
        <section
          className="mt-3 break-inside-avoid rounded-[10px] border border-gold/25 bg-gold/[0.055] px-3 py-2.5"
          aria-label="Resumen Prop Firm del mes"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="font-mono text-[7.5px] font-semibold uppercase tracking-[0.12em] text-gold">
              Prop Firm · Ganancia Neta Retirable estimada
            </p>
            <div className="text-right">
              <p
                className={cn(
                  "font-mono text-[17px] font-semibold leading-none tracking-[-0.04em] tabular-nums",
                  report.propFirm.netWithdrawableUsd > 0.005
                    ? "text-mint"
                    : "text-ink",
                )}
              >
                {signedCurrency(report.propFirm.netWithdrawableUsd, currency)}
              </p>
              {copEquivalent(report.propFirm.netWithdrawableUsd) ? (
                <p className="mt-1 font-mono text-[10px] font-medium leading-none tracking-[-0.02em] tabular-nums text-mist">
                  {copEquivalent(report.propFirm.netWithdrawableUsd)}
                </p>
              ) : null}
            </div>
          </div>
          <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-[8px] leading-snug">
            <div className="flex items-baseline gap-1.5">
              <dt className="text-dim">Ganancia del período</dt>
              <dd
                className={cn(
                  "font-mono text-[9px] font-semibold tabular-nums",
                  toneForValue(report.propFirm.pnlUsd),
                )}
              >
                {signedCurrency(report.propFirm.pnlUsd, currency)}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-dim">Acumulado del ciclo</dt>
              <dd
                className={cn(
                  "font-mono text-[9px] font-semibold tabular-nums",
                  toneForValue(report.propFirm.cyclePnlUsd),
                )}
              >
                {signedCurrency(report.propFirm.cyclePnlUsd, currency)}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-dim">Profit Split</dt>
              <dd className="font-mono text-[9px] font-semibold tabular-nums text-ink">
                {formatPercent(report.propFirm.profitSplit * 100, {
                  decimals: (report.propFirm.profitSplit * 100) % 1 === 0 ? 0 : 2,
                })}
              </dd>
            </div>
            <div className="flex items-baseline gap-1.5">
              <dt className="text-dim">Frecuencia de pago</dt>
              <dd className="font-mono text-[9px] font-semibold text-ink">
                {propFirmPayoutFrequencyLabel(report.propFirm.payoutFrequency)}
              </dd>
            </div>
          </dl>
          {report.propFirm.breached ? (
            <p className="mt-1.5 text-[8px] leading-snug text-coral">
              Se superó un límite de drawdown en el ciclo: sin retiro estimable.
            </p>
          ) : report.propFirm.cycleLossCarryUsd > 0 ? (
            <p className="mt-1.5 text-[8px] leading-snug text-gold">
              El ciclo aún arrastra {formatCurrency(report.propFirm.cycleLossCarryUsd, currency)} de
              pérdida sin recuperar antes del Profit Split.
            </p>
          ) : null}
        </section>
      ) : null}

      {/* Tarjetas resumen */}
      <section className="mt-4" aria-label="Resumen ejecutivo del mes">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-mono text-[8px] font-semibold uppercase tracking-[0.16em] text-mint">
            Resumen ejecutivo
          </h2>
          <p className="text-[8.5px] text-dim">
            {summary.trades} {summary.trades === 1 ? "operación" : "operaciones"} ·{" "}
            {summary.tradingDays} {summary.tradingDays === 1 ? "día operativo" : "días operativos"} ·{" "}
            {report.currency}
          </p>
        </div>

        <div className="mt-2 grid grid-cols-4 gap-2">
          <ReportKpi
            label="Total R"
            value={hasActivity ? formatR(summary.totalR) : "—"}
            hint={
              hasActivity
                ? `${summary.wins}G · ${summary.losses}P${summary.breakEven > 0 ? ` · ${summary.breakEven} en\u00a00R` : ""}`
                : "Sin operaciones en el mes"
            }
            tone={hasActivity ? toneForValue(summary.totalR) : "text-dim"}
          />
          <ReportKpi
            label="Total $"
            value={hasActivity ? signedCurrency(summary.totalUsd, currency) : "—"}
            copValue={
              hasActivity && copConversion
                ? formatCopEquivalent(summary.totalUsd, copConversion.trm)
                : null
            }
            hint={
              hasActivity
                ? `${summary.netReturnPct === null ? "—" : `${summary.netReturnPct > 0 ? "+" : summary.netReturnPct < 0 ? "−" : ""}${formatNumber(Math.abs(summary.netReturnPct), 2)} %`} sobre equity inicial`
                : "PnL neto del mes"
            }
            tone={hasActivity ? toneForValue(summary.totalUsd) : "text-dim"}
          />
          <ReportKpi
            label="Valor de 1R"
            value={formatCurrency(summary.oneRUsd, currency)}
            copValue={
              copConversion
                ? formatCopEquivalent(summary.oneRUsd, copConversion.trm)
                : null
            }
            hint={`1R al cierre · ${formatPercent(report.riskPerOperation, {
              fraction: true,
              decimals: 2,
            })} ${report.compounding ? "compuesto" : "sobre capital base"}`}
          />
          <ReportKpi
            label="% Acierto"
            value={percentOrDash(summary.winRatePct, 1)}
            hint={`${summary.wins} de ${summary.trades} operaciones cerradas`}
          />
          <ReportKpi
            label="Expectativa"
            value={summary.expectancyR === null ? "—" : formatR(summary.expectancyR)}
            hint="R medio por operación"
            tone={summary.expectancyR === null ? "text-dim" : toneForValue(summary.expectancyR)}
          />
          <ReportKpi
            label="Profit factor"
            value={summary.profitFactor === null ? "—" : `${formatNumber(summary.profitFactor, 2)}×`}
            hint={
              summary.grossLossR > 0
                ? `${formatR(summary.grossProfitR)} bruto / ${formatR(-summary.grossLossR)} bruto`
                : hasActivity
                  ? "Sin pérdidas brutas en el mes"
                  : "Ganancia bruta / pérdida bruta"
            }
          />
          <ReportKpi
            label="Drawdown máximo"
            value={summary.maxDrawdownPct === null ? "—" : formatPercent(summary.maxDrawdownPct, { decimals: 2 })}
            hint={
              summary.maxDrawdownPct === null
                ? "Sin actividad en el mes"
                : `${formatCurrency(summary.maxDrawdownUsd, currency)} · desde el máximo del mes`
            }
            tone={summary.maxDrawdownPct !== null && summary.maxDrawdownPct > 0 ? "text-coral" : "text-ink"}
          />
          <ReportKpi
            label="Días verdes vs. rojos"
            value={
              <span>
                <span className="text-mint">{summary.positiveDays}</span>
                <span className="mx-1 text-[13px] font-medium text-faint">/</span>
                <span className="text-coral">{summary.negativeDays}</span>
              </span>
            }
            hint={
              summary.flatDays > 0
                ? `${summary.flatDays} ${summary.flatDays === 1 ? "día plano" : "días planos"} (0R)`
                : "Sin días planos (0R)"
            }
          />
          <ReportKpi
            label="Operaciones"
            value={String(summary.trades)}
            hint={`${summary.tradingDays} ${summary.tradingDays === 1 ? "día con actividad" : "días con actividad"}`}
          />
        </div>
      </section>

      {/* Cuadrícula del calendario */}
      <section className="mt-5 break-inside-avoid" aria-label="Calendario mensual de resultados">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-mono text-[8px] font-semibold uppercase tracking-[0.16em] text-mint">
            Calendario operativo · {report.monthLabel}
          </h2>
          <p className="text-[8px] text-dim">
            Lunes a domingo · R y $ por día ·{" "}
            <span className="font-semibold text-mint">verde</span> positivo ·{" "}
            <span className="font-semibold text-coral">rojo</span> negativo ·{" "}
            <span className="font-semibold text-gold">ámbar</span> 0R
          </p>
        </div>

        <div className="mt-2 overflow-hidden rounded-[9px] border border-line">
          <div className="grid grid-cols-7 border-b border-line bg-inset">
            {WEEKDAY_SHORT_ES.map((weekday) => (
              <div
                key={weekday}
                className="py-1.5 text-center font-mono text-[7.5px] font-semibold uppercase tracking-[0.1em] text-dim"
              >
                {weekday}
              </div>
            ))}
          </div>

          {report.weeks.map((week, weekIndex) => (
            <div
              key={`report-week-${weekIndex}`}
              className="grid grid-cols-7 border-b border-line last:border-b-0"
            >
              {week.map((cell, cellIndex) => {
                if (!cell) {
                  return (
                    <div
                      key={`report-empty-${weekIndex}-${cellIndex}`}
                      className="min-h-[46px] border-r border-line bg-inset/40 last:border-r-0"
                    />
                  );
                }

                const day = cell.dayResult;
                const sign = day?.sign ?? null;

                return (
                  <div
                    key={cell.date}
                    className={cn(
                      "min-h-[46px] border-r border-line px-1.5 pb-1.5 pt-1 last:border-r-0",
                      sign ? DAY_BACKGROUND[sign] : "bg-surface",
                    )}
                  >
                    <span className="flex items-center justify-between gap-1">
                      <span
                        className={cn(
                          "font-mono text-[9px] font-semibold leading-none tabular-nums",
                          sign ? "text-ink" : "text-dim",
                        )}
                      >
                        {cell.day}
                      </span>
                      {sign ? (
                        <span
                          className={cn("size-1.5 rounded-full", DAY_DOT[sign])}
                          aria-hidden="true"
                        />
                      ) : null}
                    </span>
                    {day && sign ? (
                      <span className="mt-1 block">
                        <span
                          className={cn(
                            "block font-mono text-[10px] font-semibold leading-tight tracking-[-0.02em] tabular-nums",
                            DAY_TONE[sign],
                          )}
                        >
                          {formatR(day.dailyR)}
                        </span>
                        <span
                          className={cn(
                            "block font-mono text-[8px] leading-tight tabular-nums",
                            DAY_TONE[sign],
                          )}
                        >
                          {signedCurrency(day.dailyPnlUsd, currency)}
                        </span>
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        {!hasActivity ? (
          <p className="mt-1.5 text-[9px] text-dim">
            Este mes no tiene operaciones en la cuenta auditada; la cuadrícula muestra el calendario
            sin resultados.
          </p>
        ) : null}
      </section>

      {/* Desglose por activo */}
      <section className="mt-5 break-inside-avoid" aria-label="Desglose por activo operado">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-mono text-[8px] font-semibold uppercase tracking-[0.16em] text-mint">
            Desglose por activo operado
          </h2>
          <p className="text-[8px] text-dim">
            {report.assets.length === 0
              ? "Sin activos operados este mes"
              : `${report.assets.length} ${report.assets.length === 1 ? "activo" : "activos"} · ordenado por Total R`}
          </p>
        </div>

        {report.assets.length === 0 ? (
          <p className="mt-2 rounded-[9px] border border-line bg-inset px-3 py-2.5 text-[9.5px] text-dim">
            No se operó ningún activo en {report.monthLabel}.
          </p>
        ) : (
          <AssetRows assets={report.assets} currency={currency} />
        )}
      </section>

      {/* Pie */}
      <footer className="mt-5 break-inside-avoid border-t border-line pt-2.5">
        <div className="flex items-start justify-between gap-8">
          <p className="max-w-[76%] text-[8px] leading-[1.6] text-dim">
            Reporte generado por Racha con los datos de la cuenta «{report.accountName}» para el mes
            auditado. Total R, Total $, acierto, expectativa y profit factor se calculan operación a
            operación con las reglas de la cuenta (capital base, riesgo, interés compuesto). El
            drawdown máximo del mes se mide desde el máximo previo de la curva de equity del mes
            hasta el mínimo posterior. Los resultados históricos no garantizan rendimientos futuros.
          </p>
          <p className="shrink-0 text-right font-mono text-[7.5px] uppercase leading-[1.7] tracking-[0.12em] text-faint">
            Racha · Diario de trading
            <br />
            Bogotá · UTC−5
          </p>
        </div>
        {copConversion ? (
          <p className="mt-2 border-t border-line pt-1.5 font-mono text-[7.5px] leading-[1.6] text-dim">
            TRM de referencia aplicada:{" "}
            <span className="font-semibold text-ink">
              {formatCop(copConversion.trm)} por USD
            </span>
            {cop?.updatedAt ? ` · actualizada ${formatCopUpdatedAt(cop.updatedAt)}` : ""}.
            {" "}Conversión referencial USD → COP.
          </p>
        ) : null}
      </footer>
    </article>
  );
}
