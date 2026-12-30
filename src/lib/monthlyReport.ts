import type { DrawdownType, Portfolio } from "@/types/trading";
import {
  buildAxiSelectProjectionForPortfolio,
  type AxiSelectProjection,
} from "./axiSelect";
import {
  buildPropFirmReportSummary,
  resolvePropFirmAccountSettings,
  type PropFirmReportSummary,
} from "./propFirmAccount";
import {
  MONTH_NAMES_ES,
  buildMonthCells,
  chunkIntoWeeks,
  isMonthKey,
  monthLabelEs,
  parseMonthKey,
  signOfDay,
  type CalendarDaySign,
} from "./calendar";
import {
  getBogotaDateTime,
  isTradeIncludedByPortfolioStartDate,
  isValidIsoDate,
  normalizeEffectivePortfolioStartDate,
  type AnalyticsTrade,
  type BogotaDateTime,
  type SimulationAsset,
  type TradingAnalytics,
} from "./tradingAnalytics";
import { calculateReportReturnPct } from "./performanceReport";

/**
 * RACHA · REPORTE EJECUTIVO MENSUAL
 * ============================================================================
 * Funciones puras para la hoja imprimible de /calendario y /ajustes. No
 * consultan Supabase: reciben el análisis ya calculado, las operaciones de la
 * cuenta y el mes auditado.
 *
 * Decisiones:
 *
 *  · El resumen en R, $, días verdes/rojos y trades usa exactamente las reglas
 *    de la cuenta (capital_base, riesgo_por_operacion, interés compuesto) y la
 *    misma secuencia canónica que `calculateTradingAnalytics`: fecha, orden
 *    intradía del activo, created_at, id. Se reproduce la curva de equity
 *    operación a operación para poder atribuir el PnL en $ a cada activo y
 *    obtener el drawdown máximo del mes.
 *
 *  · Drawdown máximo del mes: máxima caída desde el máximo de equity del mes
 *    (el pico inicial es el equity al empezar el mes) hasta el mínimo posterior,
 *    medido operación a operación dentro de la ventana mensual. % = caída / pico.
 *    El calendario y el resumen diario vienen de `analytics.daily.series`, así
 *    que el R y el $ de cada día coinciden con /analitica y /calendario.
 *
 *  · Solo entran operaciones de pares activos de la simulación con fecha y
 *    resultado válidos, igual que el motor estadístico. El desglose por activo
 *    agrupa por símbolo y suma trades, acierto, expectativa, R y $ del mes.
 *
 *  · La fecha de generación se expresa en America/Bogota (UTC−5, sin horario
 *    de verano), independientemente de la zona del dispositivo.
 */

export const BOGOTA_UTC_OFFSET_LABEL = "UTC\u22125" as const;

export type MonthlyReportPortfolio = Pick<
  Portfolio,
  | "nombre"
  | "moneda"
  | "capital_base"
  | "riesgo_por_operacion"
  | "interes_compuesto"
  | "max_total_dd_pct"
  | "tipo_dd_total"
> & {
  /** Corte operativo opcional de la cuenta; ausente = todo el historial. */
  fecha_inicio?: string | null;
  /** Prop Firm: inicio de la etapa/ciclo vigente; prioridad sobre fecha_inicio. */
  prop_fecha_inicio_etapa?: string | null;
} & Partial<
  Pick<
    Portfolio,
    | "es_axi_select"
    | "axi_fase"
    | "axi_multiplicador"
    | "axi_profit_share"
    | "es_prop_firm"
    | "prop_fases"
    | "prop_fase_actual"
    | "prop_objetivo_f1_pct"
    | "prop_objetivo_f2_pct"
    | "prop_dias_minimos"
    | "prop_dd_diario_pct"
    | "prop_dd_total_pct"
    | "prop_dd_tipo"
    | "prop_profit_split"
    | "prop_frecuencia_pago"
    | "prop_fee_monto"
    | "prop_riesgo_evaluacion_pct"
    | "prop_riesgo_fondeada_pct"
  >
>;

export type MonthlyReportInput = {
  /** Resultado de calculateTradingAnalytics para la cuenta (serie diaria completa). */
  analytics: TradingAnalytics;
  /** Operaciones de la cuenta (las mismas que alimentaron `analytics`). */
  trades: readonly AnalyticsTrade[];
  portfolio: MonthlyReportPortfolio;
  /** Mes auditado en formato YYYY-MM. */
  monthKey: string;
  /** Inyectable para pruebas; por defecto, el instante actual. */
  now?: Date | string | number;
};

export type MonthlyReportDay = {
  date: string;
  day: number;
  sign: CalendarDaySign;
  trades: number;
  dailyR: number;
  dailyPnlUsd: number;
};

export type MonthlyReportCell = {
  date: string;
  day: number;
  /** Resultado del día si hubo operaciones; null si no hubo actividad. */
  dayResult: MonthlyReportDay | null;
};

export type MonthlyReportAssetRow = {
  simbolo: string;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  winRatePct: number | null;
  totalR: number;
  /** PnL en $ del activo con la regla de interés compuesto de la cuenta. */
  totalUsd: number;
  expectancyR: number | null;
};

export type MonthlyReportSummary = {
  tradingDays: number;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  totalR: number;
  totalUsd: number;
  /** 1R en $ al cierre del mes (equity final × riesgo si compone; si no, capital × riesgo). */
  oneRUsd: number;
  winRatePct: number | null;
  /** R medio por operación. */
  expectancyR: number | null;
  /** Ganancia bruta R / pérdida bruta R. null si no hay pérdidas o muestra. */
  profitFactor: number | null;
  grossProfitR: number;
  grossLossR: number;
  /** Caída máxima del mes desde su máximo previo, en % del pico. null sin actividad. */
  maxDrawdownPct: number | null;
  maxDrawdownUsd: number;
  positiveDays: number;
  negativeDays: number;
  flatDays: number;
  /** Equity al empezar el mes (antes de su primera operación). */
  initialEquityUsd: number;
  /** Equity al cerrar la última operación del mes. */
  finalEquityUsd: number;
  /** Variación % del equity durante el mes. */
  netReturnPct: number | null;
  /**
   * Rendimiento porcentual del período con la misma regla que /informes:
   * PnL en dinero / capital base (simple) o balance de inicio (compuesto).
   */
  returnPct: number;
};

export type MonthlyReport = {
  accountName: string;
  /** Nombre seguro sugerido para el PDF (`document.title` al imprimir). */
  pdfFileName: string;
  monthKey: string;
  monthLabel: string;
  currency: string;
  capitalBase: number;
  /** Fracción: 0.01 = 1 %. */
  riskPerOperation: number;
  compounding: boolean;
  drawdownLimitPct: number | null;
  drawdownType: DrawdownType;
  generatedAtBogota: BogotaDateTime;
  /** Ej.: «25 de diciembre de 2026 · 10:32 (Bogotá, UTC−5)». */
  generatedLabel: string;
  summary: MonthlyReportSummary;
  /** Cuadrícula del mes en semanas de lunes a domingo. */
  weeks: Array<Array<MonthlyReportCell | null>>;
  /** Solo los días con operaciones, en orden ascendente. */
  days: MonthlyReportDay[];
  /** Desglose por símbolo, ordenado por Total R descendente. */
  assets: MonthlyReportAssetRow[];
  hasActivity: boolean;
  /** Proyección Axi Select del mes; null si la cuenta no es del programa. */
  axiSelect: AxiSelectProjection | null;
  /**
   * Retiro Prop Firm del mes; solo existe en cuentas de fondeo CFD en etapa
   * Fondeada. Usa el PnL acumulado del ciclo vigente × Profit Split.
   */
  propFirm: PropFirmReportSummary | null;
};

function normalizeReportNow(value?: Date | string | number): Date {
  if (value === undefined) return new Date();
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? new Date() : date;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** Clave de sesión configurada: misma convención que el motor estadístico. */
function reportPairKey(
  entity: {
    system_id?: string | null;
    system_asset_id?: number | null;
    sesion?: string | null;
  },
  assetId: unknown,
): string {
  const linkId = Number(entity.system_asset_id);
  if (Number.isFinite(linkId) && linkId > 0) return `sa:${Math.trunc(linkId)}`;

  const systemPart =
    entity.system_id === null || entity.system_id === undefined || entity.system_id === ""
      ? ""
      : String(entity.system_id);
  const legacy = `${systemPart}::${Number(assetId)}`;
  const session =
    typeof entity.sesion === "string" && entity.sesion.trim()
      ? entity.sesion.trim()
      : "";
  return session ? `${legacy}::${session}` : legacy;
}

function finiteOr(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

type IncludedReportTrade = {
  id: string;
  fecha: string;
  resultadoR: number;
  createdAt: string;
  assetOrder: number;
  simbolo: string;
};

type AssetAccumulator = {
  simbolo: string;
  trades: number;
  wins: number;
  losses: number;
  breakEven: number;
  totalR: number;
  totalUsd: number;
};

export function formatGeneratedAtBogota(bogota: BogotaDateTime): string {
  const monthName = MONTH_NAMES_ES[bogota.month - 1]?.toLowerCase() ?? "";
  return `${bogota.day} de ${monthName} de ${bogota.year} · ${pad2(bogota.hour)}:${pad2(bogota.minute)} (Bogotá, ${BOGOTA_UTC_OFFSET_LABEL})`;
}

const REPORT_FILENAME_INVALID_CHARS = /[<>:"/\\|?*\u0000-\u001f\u007f]/g;
const REPORT_FILENAME_MAX_ACCOUNT_LENGTH = 60;

function sanitizeReportFileSegment(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(REPORT_FILENAME_INVALID_CHARS, " ")
    .replace(/[\s_]+/g, "_")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, REPORT_FILENAME_MAX_ACCOUNT_LENGTH)
    .replace(/[._]+$/g, "");
}

/**
 * Nombre descriptivo y seguro para el PDF del reporte mensual:
 * `Racha_[Cuenta]_[Mes]_[Año].pdf`. Los navegadores usan `document.title`
 * como nombre sugerido al elegir «Guardar como PDF».
 */
export function buildMonthlyReportPdfFileName(
  accountName: string,
  monthKey: string,
): string {
  const parts = parseMonthKey(monthKey);
  if (!parts) {
    throw new RangeError(`Mes inválido para el reporte mensual: «${monthKey}». Usa YYYY-MM.`);
  }

  const account =
    sanitizeReportFileSegment(String(accountName ?? "")) || "Cuenta";
  return `Racha_${account}_${MONTH_NAMES_ES[parts.month - 1]}_${parts.year}.pdf`;
}

/**
 * Construye la hoja ejecutiva del mes. Lanza RangeError si `monthKey` no es
 * YYYY-MM válido. Un mes sin operaciones devuelve un reporte válido con ceros,
 * métricas null, calendario vacío y sin activos.
 */
export function buildMonthlyReport(input: MonthlyReportInput): MonthlyReport {
  const { analytics, portfolio, monthKey } = input;

  if (!isMonthKey(monthKey)) {
    throw new RangeError(`Mes inválido para el reporte mensual: «${monthKey}». Usa YYYY-MM.`);
  }

  const now = normalizeReportNow(input.now);
  const bogota = getBogotaDateTime(now);
  const currency = String(portfolio.moneda || analytics.meta.currency || "USD");
  const capitalBase = Math.max(0, finiteOr(analytics.meta.capitalBase, 0));
  const riskFraction = clamp01(finiteOr(analytics.meta.riskPerOperation, 0));
  const compounding = Boolean(analytics.meta.interestedCompounded);
  const drawdownLimitPct =
    analytics.meta.maxTotalDdPct === null || analytics.meta.maxTotalDdPct === undefined
      ? null
      : analytics.meta.maxTotalDdPct;
  const drawdownType: DrawdownType =
    analytics.meta.drawdownType === "trailing" ? "trailing" : "estatico";

  // 1) Universo incluido: pares activos + fecha/resultado válidos, con el
  //    mismo orden canónico que usa el motor estadístico.
  const activeByKey = new Map<string, SimulationAsset>();
  for (const asset of analytics.meta.activeAssets) {
    const id = Number(asset.id);
    if (!Number.isFinite(id)) continue;
    activeByKey.set(reportPairKey(asset, id), asset);
  }

  const included: IncludedReportTrade[] = [];
  for (const rawTrade of input.trades) {
    const result = Number(rawTrade.resultado_r);
    const assetId = Number(rawTrade.asset_id);
    const fecha = String(rawTrade.fecha_operativa ?? "");
    const activeAsset = activeByKey.get(reportPairKey(rawTrade, assetId));
    if (!activeAsset) continue;
    if (!Number.isFinite(result) || !Number.isFinite(assetId) || !isValidIsoDate(fecha)) continue;
    // Defensa adicional: aunque el llamador pase toda la Bitácora, el reporte
    // de una cuenta con fecha_inicio nunca incluye operaciones anteriores.
    if (
      !isTradeIncludedByPortfolioStartDate(
        rawTrade,
        normalizeEffectivePortfolioStartDate(portfolio),
      )
    ) {
      continue;
    }

    const fallbackSymbol = String(activeAsset.simbolo || "").trim();
    const tradeSymbol = rawTrade.asset?.simbolo?.trim();
    const assetOrder = finiteOr(activeAsset.orden_intradia, 0);
    included.push({
      id: String(rawTrade.id ?? ""),
      fecha,
      resultadoR: result,
      createdAt: String(rawTrade.created_at ?? ""),
      assetOrder,
      simbolo: tradeSymbol || fallbackSymbol || `Activo ${assetId}`,
    });
  }

  included.sort((a, b) => {
    const byDate = a.fecha.localeCompare(b.fecha);
    if (byDate !== 0) return byDate;
    const byOrder = a.assetOrder - b.assetOrder;
    if (byOrder !== 0) return byOrder;
    const byCreation = a.createdAt.localeCompare(b.createdAt);
    if (byCreation !== 0) return byCreation;
    return a.id.localeCompare(b.id);
  });

  // 2) Replay de equity de la cuenta completa; se acumula solo lo del mes.
  const monthPrefix = `${monthKey}-`;
  const monthStart = `${monthKey}-01`;
  const propFirmSettings = resolvePropFirmAccountSettings(portfolio);
  const DRAWDOWN_EPSILON = 1e-9;

  let equity = capitalBase;
  let equityAtMonthStart: number | null = null;
  let monthPeak = capitalBase;
  let monthPeakInitialized = false;
  let monthStarted = false;
  let monthFinalEquity = capitalBase;
  let maxDrawdownUsd = 0;
  let maxDrawdownPct = 0;
  // Seguimiento del ciclo Prop Firm vigente hasta el cierre del mes auditado.
  // Solo se usa cuando `propFirmSettings.activa` es true.
  let cyclePeakEquity = capitalBase;
  let cyclePnlThroughMonth = 0;
  let cycleBreached = false;
  let dayStartEquity = capitalBase;
  let previousTradeDate: string | null = null;

  let trades = 0;
  let wins = 0;
  let losses = 0;
  let breakEven = 0;
  let grossProfitR = 0;
  let grossLossR = 0;
  let totalR = 0;
  let totalUsd = 0;
  const assetAccumulators = new Map<string, AssetAccumulator>();

  for (const trade of included) {
    if (trade.fecha !== previousTradeDate) {
      dayStartEquity = equity;
      previousTradeDate = trade.fecha;
    }

    // Equity inmediatamente antes de la primera operación del mes o posterior.
    if (equityAtMonthStart === null && trade.fecha >= monthStart) {
      equityAtMonthStart = equity;
    }

    const isInMonth = trade.fecha.startsWith(monthPrefix);
    const riskDollars =
      (compounding ? Math.max(0, equity) : Math.max(0, capitalBase)) * riskFraction;
    const pnlUsd = trade.resultadoR * riskDollars;
    equity += pnlUsd;

    if (equity > cyclePeakEquity) cyclePeakEquity = equity;
    // El reporte de un mes histórico no debe mirar operaciones posteriores.
    if (trade.fecha.slice(0, 7) <= monthKey) {
      cyclePnlThroughMonth = equity - capitalBase;
      if (propFirmSettings.activa) {
        const dailyDrawdownPct =
          dayStartEquity > 0
            ? ((dayStartEquity - equity) / dayStartEquity) * 100
            : 100;
        const totalReference =
          propFirmSettings.ddTipo === "trailing" ? cyclePeakEquity : capitalBase;
        const totalDrawdownPct =
          totalReference > 0 ? ((totalReference - equity) / totalReference) * 100 : 100;
        if (
          dailyDrawdownPct >= propFirmSettings.ddDiarioPct - DRAWDOWN_EPSILON ||
          totalDrawdownPct >= propFirmSettings.ddTotalPct - DRAWDOWN_EPSILON
        ) {
          cycleBreached = true;
        }
      }
    }

    if (!isInMonth) continue;

    if (!monthPeakInitialized) {
      monthPeak = equityAtMonthStart ?? capitalBase;
      monthPeakInitialized = true;
    }
    monthStarted = true;
    if (equity > monthPeak) monthPeak = equity;

    const drawdownUsd = Math.max(0, monthPeak - equity);
    const drawdownPct = monthPeak > 0 ? (drawdownUsd / monthPeak) * 100 : 0;
    if (drawdownUsd > maxDrawdownUsd) maxDrawdownUsd = drawdownUsd;
    if (drawdownPct > maxDrawdownPct) maxDrawdownPct = drawdownPct;
    monthFinalEquity = equity;

    trades += 1;
    totalR += trade.resultadoR;
    totalUsd += pnlUsd;

    let asset = assetAccumulators.get(trade.simbolo);
    if (!asset) {
      asset = {
        simbolo: trade.simbolo,
        trades: 0,
        wins: 0,
        losses: 0,
        breakEven: 0,
        totalR: 0,
        totalUsd: 0,
      };
      assetAccumulators.set(trade.simbolo, asset);
    }
    asset.trades += 1;
    asset.totalR += trade.resultadoR;
    asset.totalUsd += pnlUsd;

    if (trade.resultadoR > 0) {
      wins += 1;
      grossProfitR += trade.resultadoR;
      asset.wins += 1;
    } else if (trade.resultadoR < 0) {
      losses += 1;
      grossLossR += Math.abs(trade.resultadoR);
      asset.losses += 1;
    } else {
      breakEven += 1;
      asset.breakEven += 1;
    }
  }

  if (equityAtMonthStart === null) equityAtMonthStart = equity;
  if (!monthStarted) monthFinalEquity = equityAtMonthStart;

  const initialEquityUsd = equityAtMonthStart;
  const finalEquityUsd = monthFinalEquity;

  // 3) Días y calendario desde la serie diaria del motor (coincide con /calendario).
  const seriesDays = analytics.daily.series.filter((point) =>
    point.date.startsWith(monthPrefix),
  );
  const days: MonthlyReportDay[] = seriesDays.map((point) => ({
    date: point.date,
    day: Number(point.date.slice(8, 10)),
    sign: signOfDay(point.dailyR),
    trades: point.trades,
    dailyR: point.dailyR,
    dailyPnlUsd: point.dailyPnlUsd,
  }));

  let positiveDays = 0;
  let negativeDays = 0;
  let flatDays = 0;
  for (const day of days) {
    if (day.sign === "positive") positiveDays += 1;
    else if (day.sign === "negative") negativeDays += 1;
    else flatDays += 1;
  }

  const daysByDate = new Map(days.map((day) => [day.date, day]));
  const cells = buildMonthCells(monthKey).map((cell): MonthlyReportCell | null =>
    cell
      ? {
          date: cell.date,
          day: cell.day,
          dayResult: daysByDate.get(cell.date) ?? null,
        }
      : null,
  );
  const weeks = chunkIntoWeeks(cells);

  // 4) Desglose por activo del mes.
  const assets: MonthlyReportAssetRow[] = [...assetAccumulators.values()]
    .map((asset) => ({
      simbolo: asset.simbolo,
      trades: asset.trades,
      wins: asset.wins,
      losses: asset.losses,
      breakEven: asset.breakEven,
      winRatePct: asset.trades > 0 ? (asset.wins / asset.trades) * 100 : null,
      totalR: asset.totalR,
      totalUsd: asset.totalUsd,
      expectancyR: asset.trades > 0 ? asset.totalR / asset.trades : null,
    }))
    .sort(
      (a, b) =>
        b.totalR - a.totalR ||
        b.trades - a.trades ||
        a.simbolo.localeCompare(b.simbolo),
    );

  const summary: MonthlyReportSummary = {
    tradingDays: days.length,
    trades,
    wins,
    losses,
    breakEven,
    totalR,
    totalUsd,
    oneRUsd:
      Math.max(0, compounding ? finalEquityUsd : capitalBase) * riskFraction,
    winRatePct: trades > 0 ? (wins / trades) * 100 : null,
    expectancyR: trades > 0 ? totalR / trades : null,
    profitFactor: grossLossR > 0 ? grossProfitR / grossLossR : null,
    grossProfitR,
    grossLossR,
    maxDrawdownPct: monthStarted ? maxDrawdownPct : null,
    maxDrawdownUsd: monthStarted ? maxDrawdownUsd : 0,
    positiveDays,
    negativeDays,
    flatDays,
    initialEquityUsd,
    finalEquityUsd,
    netReturnPct:
      monthStarted && initialEquityUsd > 0
        ? ((finalEquityUsd - initialEquityUsd) / initialEquityUsd) * 100
        : null,
    returnPct: calculateReportReturnPct({
      totalR,
      totalUsd,
      referenceCapital: compounding ? initialEquityUsd : capitalBase,
      riskPerOperation: riskFraction,
    }),
  };

  const accountName = String(portfolio.nombre || "Cuenta").trim() || "Cuenta";

  return {
    accountName,
    pdfFileName: buildMonthlyReportPdfFileName(accountName, monthKey),
    monthKey,
    monthLabel: monthLabelEs(monthKey),
    currency,
    capitalBase,
    riskPerOperation: riskFraction,
    compounding,
    drawdownLimitPct,
    drawdownType,
    generatedAtBogota: bogota,
    generatedLabel: formatGeneratedAtBogota(bogota),
    summary,
    weeks,
    days,
    assets,
    hasActivity: monthStarted,
    axiSelect: buildAxiSelectProjectionForPortfolio(portfolio, {
      capitalBase,
      basePnlUsd: summary.totalUsd,
    }),
    propFirm: buildPropFirmReportSummary(portfolio, summary.totalUsd, {
      cyclePnlUsd: cyclePnlThroughMonth,
      breached: cycleBreached,
    }),
  };
}
