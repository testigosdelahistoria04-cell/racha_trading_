import reportPalettes from "./reportPalette.json";
import { formatAxiMultiplier, formatAxiProfitShare } from "./axiSelect";
import { MONTH_NAMES_ES, WEEKDAY_SHORT_ES } from "./calendar";
import {
  formatCop,
  formatCopEquivalent,
  resolveCopConversion,
  type CopConversion,
} from "./currencyCop";
import {
  buildPerformanceReportFilenameForReport,
  formatReportMoney,
  formatReportMoneyAmount,
  formatReportPercent,
  formatReportR,
  formatReportRatio,
  formatReportSignedPercent,
  type PerformanceReport,
  type PerformanceReportDisplayMode,
  type PerformanceReportPeriod,
  type PerformanceReportRow,
  type PerformanceReportSign,
} from "./performanceReport";

/**
 * Renderizador nativo de la infografía de /informes.
 *
 * Todo se dibuja con primitivas de Canvas 2D (texto, degradados y formas): no
 * hay imágenes remotas, SVG externos ni captura del DOM. Así la exportación no
 * puede fallar por CORS ni por hojas de estilo, y las fuentes se cargan de
 * forma explícita antes de pintar.
 *
 * Dos composiciones:
 *  · Diaria / Semanal: tarjeta vertical compacta de 400 px lógicos (3× = 1200
 *    px de ancho) con hero y bloque de programa en dos columnas, KPIs en una
 *    fila y desglose en rejilla de 2 columnas.
 *  · Mensual: panorámica 1600 × 900 px lógicos (exportable a 1×/2×/3×) con
 *    tres columnas: resumen ejecutivo, evolución + semanas y rendimiento por
 *    activo/sesión + extremos del mes.
 *
 * La paleta vive en reportPalette.json con variantes "dark" (noche) y "light"
 * (día). Cada medición y pintura activa la variante solicitada.
 */

export type ReportTheme = "dark" | "light";
type ReportPalette = typeof reportPalettes.dark;

let palette: ReportPalette = reportPalettes.dark;

/** Paleta de la infografía para el tema resuelto de la aplicación. */
export function resolveReportPalette(theme: ReportTheme = "dark"): ReportPalette {
  return theme === "light" ? reportPalettes.light : reportPalettes.dark;
}

function activatePalette(theme: ReportTheme | undefined): ReportPalette {
  palette = resolveReportPalette(theme);
  return palette;
}

export const REPORT_INFOGRAPHIC_WIDTH = 450;
export const REPORT_INFOGRAPHIC_MIN_HEIGHT = 560;
export const REPORT_INFOGRAPHIC_HORIZONTAL_PADDING = 24;
export const REPORT_INFOGRAPHIC_MONTHLY_WIDTH = 1600;
export const REPORT_INFOGRAPHIC_MONTHLY_HEIGHT = 900;
/** Aire limpio entre secciones de la composición diaria/semanal (px lógicos). */
export const REPORT_INFOGRAPHIC_SECTION_GAP = 22;
/** Margen inferior de la tarjeta después del pie. */
export const REPORT_INFOGRAPHIC_BOTTOM_PADDING = 18;
const MAX_EXPORT_CANVAS_HEIGHT = 16_000;
const DEFAULT_EXPORT_PIXEL_RATIO = 3;
export const REPORT_MAX_EXPORT_PIXEL_RATIO = 3;

const PORTRAIT_KPI_PADDING_X = 11;
const PORTRAIT_KPI_LABEL_OFFSET = 10.5;
const PORTRAIT_KPI_VALUE_OFFSET = 24;
const PORTRAIT_KPI_SUB_OFFSET = 48;
const PORTRAIT_ROW_GAP = 9;
const PORTRAIT_ROW_HEIGHT_BOTH = 46;
const PORTRAIT_ROW_HEIGHT_SINGLE = 42;
/** Rejilla consolidada: 12 activos/sesiones en 6 filas con aire suficiente. */
const PORTRAIT_ROW_HEIGHT_CONSOLIDATED = 50;
const PORTRAIT_ROW_GAP_CONSOLIDATED = 10;
const PORTRAIT_FOOTER_DIVIDER_GAP = 14;
const PORTRAIT_FOOTER_SUMMARY_GAP = 14;
const PORTRAIT_FOOTER_TRM_GAP = 12;

const SANS_FONT = '"Manrope Variable", "Manrope", ui-sans-serif, system-ui, sans-serif';
const MONO_FONT = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';
const MINUS = "\u2212";

const AXI_HERO_LOSS_NOTE =
  "Las pérdidas solo afectan tu cuenta base. El Profit Share solo aplica sobre ganancias netas positivas.";

/**
 * Etiqueta de sesión compacta para las tarjetas del desglose diario/semanal.
 * Los nombres largos de uso habitual pierden el paréntesis para que el activo
 * y la sesión entren completos en una tarjeta de 2 columnas.
 */
export function formatCompactReportSession(session: string | null | undefined): string {
  const raw = String(session ?? "")
    .trim()
    .replace(/\s+/g, " ");
  if (!raw || raw === "Única") return "";

  if (raw === "Noche (Asia)") return "Asia";
  if (raw === "Día (Europa/NY)") return "NY";

  // Cualquier otra etiqueta con paréntesis: nos quedamos con el alias más
  // específico del final («Día (Londres)» → «Londres», «Día (Europa/NY)» → «NY»).
  const parenthetical = /^(.+?)\s*\(([^()]+)\)$/.exec(raw);
  if (parenthetical) {
    const parts = parenthetical[2]
      .split("/")
      .map((part) => part.trim())
      .filter(Boolean);
    const alias = parts[parts.length - 1];
    if (alias) return alias;
  }
  return raw;
}

/** «XAUUSD · Asia»; si la sesión es «Única» (o está vacía), solo el símbolo. */
export function formatCompactReportAssetLabel(
  symbol: string | null | undefined,
  session: string | null | undefined,
): string {
  const safeSymbol = String(symbol ?? "").trim() || "Activo";
  const compactSession = formatCompactReportSession(session);
  return compactSession ? `${safeSymbol} · ${compactSession}` : safeSymbol;
}

type FontFamily = "sans" | "mono";

type TextStyle = {
  size: number;
  weight: number;
  family?: FontFamily;
  color?: string;
  tracking?: number;
};

type PillLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  textX: number;
  textY: number;
  fontSize: number;
  color: string;
};

export type AxiSceneTone = "ink" | "mint" | "coral" | "mist";

type ProgramRowDraft = {
  label: string;
  value: string;
  tone: AxiSceneTone;
  copValue?: string;
};

type ProgramDraft = {
  badge: string;
  rows: ProgramRowDraft[];
  /** La fila destacada (ganancia neta retirable) usa un tamaño mayor. */
  emphasisIndex: number;
  noteText: string | null;
};

type ProgramLabelVariant = "short" | "long";

/** Recuadro interior destacado que envuelve NETO RETIRABLE. */
type ProgramHeroCardLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  fill: string;
  border: string;
  lineWidth: number;
};

type ProgramCellLayout = {
  /** Borde superior de la fila de la rejilla (el hero se alinea con su fila). */
  x: number;
  y: number;
  /** Ancho útil del texto: en el hero queda dentro del recuadro. */
  width: number;
  height: number;
  /** Inicio real de la etiqueta: en el hero baja por el aire superior. */
  labelY: number;
  labelLines: string[];
  labelSize: number;
  labelLineHeight: number;
  labelWeight: number;
  labelColor: string;
  labelTracking: number;
  value: string;
  valueSize: number;
  valueWeight: number;
  valueY: number;
  tone: AxiSceneTone;
  copValue?: string;
  copSize?: number;
  copWeight: number;
  copColor: string;
  copTracking: number;
  copY?: number;
  /** Recuadro hero interior de NETO RETIRABLE; null en filas de contexto. */
  hero: ProgramHeroCardLayout | null;
};

export type ProgramSceneLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  badge: string;
  badgeX: number;
  badgeY: number;
  badgeSize: number;
  cells: ProgramCellLayout[];
  noteY: number | null;
  noteLines: string[];
  noteSize: number;
  noteLineHeight: number;
};

type ProgramSceneOptions = {
  x: number;
  y: number;
  width: number;
  radius: number;
  paddingX: number;
  paddingY: number;
  badgeStart: number;
  badgeMin: number;
  badgeGap: number;
  labelSize: number;
  valueStart: number;
  /** Tamaño inicial del monto USD de la fila destacada (hero interior). */
  emphasisValueStart: number;
  valueMin: number;
  /** Piso de tamaño del monto USD del hero: nunca debe perder protagonismo. */
  heroValueMin?: number;
  /** Tamaño inicial del equivalente COP de la fila destacada. */
  copStart: number;
  copMin: number;
  rowGap: number;
  colGap: number;
  noteSize: number;
  noteLineHeight: number;
  noteGap: number;
  /** Aire horizontal interior del recuadro hero. */
  heroPadX?: number;
  /** Aire vertical interior del recuadro hero. */
  heroPadY?: number;
  /** Cuánto se extiende la tarjeta hero hacia el pasillo entre columnas. */
  heroGutter?: number;
  heroRadius?: number;
  /** Fuerza una sola línea por etiqueta (subtítulo Axi/Prop Firm en diario/semanal). */
  singleLineLabels?: boolean;
};

type KpiScene = {
  label: string;
  value: string;
  sub: string;
  valueSize: number;
  subSize: number;
  subColor: string;
};

type PortraitRowLayout = {
  x: number;
  y: number;
  width: number;
  height: number;
  row: PerformanceReportRow;
  /** Etiqueta visible ya compactada (sesiones largas → Asia / NY / Londres…). */
  labelText: string;
};

export type PortraitInfographicLayout = {
  kind: "portrait";
  period: "daily" | "weekly";
  width: number;
  height: number;
  theme: ReportTheme;

  topRowTop: number;
  brandMarkSize: number;
  brandTextSize: number;
  labelPill: PillLayout;

  titleY: number;
  titleFontSize: number;

  dateLines: string[];
  dateY: number;
  dateFontSize: number;
  dateLineHeight: number;

  accountText: string;
  accountX: number;
  accountY: number;
  accountFontSize: number;

  heroTop: number;
  heroHeight: number;
  heroPadX: number;
  heroEyebrowText: string;
  heroEyebrowY: number;
  heroEyebrowSize: number;
  heroLeftX: number;
  heroLeftWidth: number;
  heroMainTop: number;
  heroMainSize: number;
  /** Subtítulo «CONSOLIDADO · N ACTIVOS / SESIONES»; solo en informes de sistema. */
  heroSystemSubtitleText: string | null;
  heroSystemSubtitleY: number | null;
  heroSystemSubtitleSize: number | null;
  heroSecondaryTop: number | null;
  heroSecondarySize: number | null;
  heroCopTop: number | null;
  heroCopSize: number | null;
  heroReturnPctText: string;
  heroReturnPctX: number;
  heroReturnPctY: number;
  heroReturnPctSize: number;
  heroAssetsLabelY: number;
  heroAssetsY: number;
  heroAssetLines: string[];
  heroAssetLineHeight: number;
  heroAssetFontSize: number;
  program: ProgramSceneLayout | null;

  kpiTop: number;
  kpiHeight: number;
  kpiGap: number;
  kpiWidth: number;
  kpiItems: KpiScene[];

  sectionTitleY: number;
  rows: PortraitRowLayout[];
  empty: { x: number; y: number; width: number; height: number } | null;

  footerTop: number;
  footerSummaryText: string;
  footerSummaryY: number;
  footerSummarySize: number;
  brandTop: number;
  footerBrandMarkSize: number;
  footerBrandTextSize: number;
  statusPill: PillLayout;
  trmNoteY: number | null;
  trmNoteLines: string[];
  trmNoteFontSize: number;
  trmNoteLineHeight: number;
};

type MonthlyTextCommand = {
  text: string;
  x: number;
  y: number;
  size: number;
  weight: number;
  family?: FontFamily;
  color: string;
  tracking?: number;
  align?: CanvasTextAlign;
};

type MonthlyPanelCommand = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  fill: string;
  border?: string;
  lineWidth?: number;
};

type MonthlyBarCommand = {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
  color: string;
};

type MonthlyDotCommand = {
  cx: number;
  cy: number;
  r: number;
  color: string;
};

type MonthlyLineCommand = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  width: number;
  dash?: number[];
};

type MonthlyChartScene = {
  plotX: number;
  plotY: number;
  plotWidth: number;
  plotHeight: number;
  points: Array<{
    x: number;
    y: number;
    day: number;
    trades: number;
    equityUsd: number;
    equityR: number;
  }>;
  yTicks: Array<{ value: number; y: number }>;
  baselineY: number;
  accent: string;
  hasActivity: boolean;
};

type MonthlyScene = {
  panels: MonthlyPanelCommand[];
  bars: MonthlyBarCommand[];
  dots: MonthlyDotCommand[];
  texts: MonthlyTextCommand[];
  lines: MonthlyLineCommand[];
  chart: MonthlyChartScene | null;
};

export type MonthlyInfographicLayout = {
  kind: "monthly";
  period: "monthly";
  width: number;
  height: number;
  theme: ReportTheme;
  scene: MonthlyScene;
  program: ProgramSceneLayout | null;
};

export type ReportInfographicLayout = PortraitInfographicLayout | MonthlyInfographicLayout;

export type ReportInfographicRenderOptions = {
  displayMode: PerformanceReportDisplayMode;
  pixelRatio: number;
  /** Preferencia de conversión a COP; ausente/null = sin equivalentes. */
  cop?: CopConversion | null;
  /** Tema de la infografía. Por defecto, noche (compatibilidad histórica). */
  theme?: ReportTheme;
};

function fontFor(family: FontFamily): string {
  return family === "mono" ? MONO_FONT : SANS_FONT;
}

function setText(ctx: CanvasRenderingContext2D, style: TextStyle): void {
  const family = style.family ?? "sans";
  ctx.font = `${style.weight} ${style.size}px ${fontFor(family)}`;
  ctx.fillStyle = style.color ?? palette.ink;
  ctx.letterSpacing = style.tracking ? `${style.tracking}px` : "0px";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
}

function measureWithStyle(ctx: CanvasRenderingContext2D, text: string, style: TextStyle): number {
  setText(ctx, style);
  return ctx.measureText(text).width;
}

function fitTextSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: number,
  family: FontFamily = "sans",
  tracking = 0,
): number {
  const fitted = fitTextSizeWithin(ctx, text, maxWidth, startSize, minSize, weight, family, tracking);
  const size = fitted ?? Math.max(minSize, 0);
  setText(ctx, { size, weight, family, tracking });
  return size;
}

/**
 * Igual que `fitTextSize`, pero devuelve `null` si ni siquiera el tamaño
 * mínimo cabe en el ancho disponible. Un `maxWidth` no positivo nunca llega a
 * medirse: así ningún ajuste puede producir bucles ni medidas inválidas.
 */
function fitTextSizeWithin(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  weight: number,
  family: FontFamily = "sans",
  tracking = 0,
): number | null {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) return null;
  const safeMin = Number.isFinite(minSize) && minSize > 0 ? minSize : 1;
  let size = Number.isFinite(startSize) ? Math.max(safeMin, startSize) : safeMin;
  while (size >= safeMin) {
    setText(ctx, { size, weight, family, tracking });
    if (ctx.measureText(text).width <= maxWidth) return size;
    if (size === safeMin) break;
    size = Math.max(safeMin, size - 0.5);
  }
  setText(ctx, { size: safeMin, weight, family, tracking });
  return null;
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  style: TextStyle,
): string {
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) return "";
  setText(ctx, style);
  if (ctx.measureText(text).width <= maxWidth) return text;

  let low = 0;
  let high = text.length;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    const candidate = `${text.slice(0, middle)}…`;
    setText(ctx, style);
    if (ctx.measureText(candidate).width <= maxWidth) low = middle;
    else high = middle - 1;
  }
  return `${text.slice(0, Math.max(0, low)).trimEnd()}…`;
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  style: TextStyle,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const safeMaxWidth = Number.isFinite(maxWidth) && maxWidth > 0 ? maxWidth : 1;

  const lines: string[] = [];
  let current = words[0];
  for (let index = 1; index < words.length; index += 1) {
    const candidate = `${current} ${words[index]}`;
    if (measureWithStyle(ctx, candidate, style) <= safeMaxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[index];
    }
  }
  lines.push(current);
  return lines;
}

function roundedPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const safeWidth = Number.isFinite(width) ? Math.max(0, width) : 0;
  const safeHeight = Number.isFinite(height) ? Math.max(0, height) : 0;
  ctx.beginPath();
  if (safeWidth <= 0 || safeHeight <= 0) return;
  const safeRadius = Number.isFinite(radius) ? Math.max(0, radius) : 0;
  const r = Math.max(0, Math.min(safeRadius, safeWidth / 2, safeHeight / 2));
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + safeWidth, y, x + safeWidth, y + safeHeight, r);
  ctx.arcTo(x + safeWidth, y + safeHeight, x, y + safeHeight, r);
  ctx.arcTo(x, y + safeHeight, x, y, r);
  ctx.arcTo(x, y, x + safeWidth, y, r);
  ctx.closePath();
}

function drawPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  fill: string,
  border?: string,
  lineWidth = 1,
): void {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
  roundedPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawFill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  color: string,
): void {
  if (width <= 0 || height <= 0) return;
  roundedPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = color;
  ctx.fill();
}

function signStyle(sign: PerformanceReportSign): {
  accent: string;
  glow: string;
  fill: string;
  border: string;
} {
  if (sign === "positive") {
    return {
      accent: palette.mintBright,
      glow: palette.glowPositive,
      fill: palette.heroPositiveFill,
      border: palette.heroPositiveBorder,
    };
  }
  if (sign === "negative") {
    return {
      accent: palette.coral,
      glow: palette.glowNegative,
      fill: palette.heroNegativeFill,
      border: palette.heroNegativeBorder,
    };
  }
  return {
    accent: palette.gold,
    glow: palette.glowFlat,
    fill: palette.heroFlatFill,
    border: palette.heroFlatBorder,
  };
}

function rowColor(sign: PerformanceReportSign): string {
  if (sign === "positive") return palette.mint;
  if (sign === "negative") return palette.coral;
  return palette.gold;
}

function axiToneForValue(value: number): AxiSceneTone {
  if (Math.abs(value) <= 1e-9) return "ink";
  return value > 0 ? "mint" : "coral";
}

function axiToneColor(tone: AxiSceneTone): string {
  if (tone === "mint") return palette.mintBright;
  if (tone === "coral") return palette.coral;
  if (tone === "mist") return palette.mist;
  return palette.ink;
}

/**
 * Colores del recuadro hero interior según el neto retirable:
 * positivo → esmeralda; negativo → coral; $0,00 → neutro cálido (flat).
 */
function programHeroCardColors(tone: AxiSceneTone): { fill: string; border: string } {
  if (tone === "mint") {
    return { fill: palette.heroPositiveFill, border: palette.heroPositiveBorder };
  }
  if (tone === "coral") {
    return { fill: palette.heroNegativeFill, border: palette.heroNegativeBorder };
  }
  return { fill: palette.heroFlatFill, border: palette.heroFlatBorder };
}

function signOfValue(value: number): PerformanceReportSign {
  if (Math.abs(value) <= 1e-9) return "flat";
  return value > 0 ? "positive" : "negative";
}

/** Convierte un hex de la paleta en rgba para degradados y puntos suaves. */
function colorWithAlpha(color: string, alpha: number): string {
  const value = color.trim();
  const short = /^#([0-9a-fA-F]{3})$/.exec(value);
  const long = /^#([0-9a-fA-F]{6})$/.exec(value);
  let hex: string | null = null;
  if (long) hex = long[1];
  else if (short) hex = short[1].split("").map((part) => part + part).join("");
  if (!hex) return color;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

function drawBrandMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
): void {
  const scale = size / 48;
  roundedPath(ctx, x, y, size, size, 13.5 * scale);
  ctx.fillStyle = palette.brandTile;
  ctx.fill();
  ctx.strokeStyle = palette.brandBorder;
  ctx.lineWidth = Math.max(0.8, 1.1 * scale);
  ctx.stroke();

  drawFill(ctx, x + 11 * scale, y + 27 * scale, 7.25 * scale, 11 * scale, 3 * scale, palette.brandBarLow);
  drawFill(ctx, x + 20.5 * scale, y + 20 * scale, 7.25 * scale, 18 * scale, 3 * scale, palette.brandBarMid);
  drawFill(ctx, x + 30 * scale, y + 11.5 * scale, 7.25 * scale, 26.5 * scale, 3 * scale, palette.brandBarHigh);

  ctx.beginPath();
  ctx.arc(x + 33.6 * scale, y + 8 * scale, 1.8 * scale, 0, Math.PI * 2);
  ctx.fillStyle = palette.gold;
  ctx.fill();
}

function drawBrandLockup(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  markSize: number,
  textSize: number,
): void {
  drawBrandMark(ctx, x, y, markSize);
  const textX = x + markSize + 8;
  const textY = y + (markSize - textSize * 1.16) / 2;
  const style: TextStyle = { size: textSize, weight: 800, tracking: -textSize * 0.045 };
  setText(ctx, { ...style, color: palette.ink });
  ctx.fillText("racha", textX, textY);
  const width = ctx.measureText("racha").width;
  setText(ctx, { ...style, color: palette.mint });
  ctx.fillText(".", textX + width, textY);
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  style: TextStyle,
  align: CanvasTextAlign = "left",
  maxWidth?: number,
): void {
  setText(ctx, style);
  ctx.textAlign = align;
  if (typeof maxWidth === "number" && Number.isFinite(maxWidth) && maxWidth > 0) {
    // `maxWidth` solo se pasa cuando es un ancho positivo y finito: el canvas
    // condensa el texto como última red de seguridad si ni el auto-fit bastara.
    ctx.fillText(text, x, y, maxWidth);
  } else {
    ctx.fillText(text, x, y);
  }
  ctx.textAlign = "left";
}

/* ========================================================================== */
/*  Bloques de programa (Axi Select / Prop Firm) y resumen de cuenta           */
/* ========================================================================== */

function resolveProgramDraft(
  report: PerformanceReport,
  cop: CopConversion | null,
  variant: ProgramLabelVariant = "long",
): ProgramDraft | null {
  const axi = report.axiSelect;
  if (axi) {
    const rows: ProgramRowDraft[] =
      variant === "short"
        ? [
            {
              label: "PNL CUENTA BASE",
              value: formatReportMoney(axi.basePnlUsd, report.currency),
              tone: axiToneForValue(axi.basePnlUsd),
            },
            {
              label: "CAPITAL ASIGNADO",
              value: formatReportMoneyAmount(axi.capitalAsignacion, report.currency),
              tone: "ink",
            },
            {
              label: `PNL ASIGNACIÓN (${formatAxiMultiplier(axi.multiplicador)})`,
              value: formatReportMoney(axi.pnlAsignacion, report.currency),
              tone: axiToneForValue(axi.pnlAsignacion),
            },
            {
              label: `NETO RETIRABLE (${formatAxiProfitShare(axi.profitShare)})`,
              value: formatReportMoney(axi.gananciaNetaRetirable, report.currency),
              tone: axi.gananciaNetaRetirable > 0 ? "mint" : "ink",
              copValue: cop ? formatCopEquivalent(axi.gananciaNetaRetirable, cop.trm) : undefined,
            },
          ]
        : [
            {
              label: "PNL DE LA CUENTA BASE",
              value: formatReportMoney(axi.basePnlUsd, report.currency),
              tone: axiToneForValue(axi.basePnlUsd),
            },
            {
              label: "CAPITAL DE ASIGNACIÓN SIMULADO",
              value: formatReportMoneyAmount(axi.capitalAsignacion, report.currency),
              tone: "ink",
            },
            {
              label: "PNL DE ASIGNACIÓN",
              value: formatReportMoney(axi.pnlAsignacion, report.currency),
              tone: axiToneForValue(axi.pnlAsignacion),
            },
            {
              label: "GANANCIA NETA RETIRABLE (PROFIT SHARE)",
              value: formatReportMoney(axi.gananciaNetaRetirable, report.currency),
              tone: axi.gananciaNetaRetirable > 0 ? "mint" : "ink",
              copValue: cop ? formatCopEquivalent(axi.gananciaNetaRetirable, cop.trm) : undefined,
            },
          ];
    return {
      badge: axi.badgeLabel,
      rows,
      emphasisIndex: 3,
      noteText: axi.esNegativo ? AXI_HERO_LOSS_NOTE : null,
    };
  }

  if (report.propFirm) {
    const propFirm = report.propFirm;
    if (variant === "short") {
      const shortRows: ProgramRowDraft[] = [
        {
          label: "PNL DEL PERÍODO",
          value: formatReportMoney(propFirm.pnlUsd, report.currency),
          tone: axiToneForValue(propFirm.pnlUsd),
        },
        {
          label: "OBJETIVO / SPLIT",
          value: `${formatReportPercent(propFirm.objectivePct)} / ${formatReportPercent(propFirm.profitSplit * 100)}`,
          tone: "ink",
        },
        {
          label: "ESTADO FASE",
          value: propFirm.breached ? "Quemada" : propFirm.stageLabel,
          tone: propFirm.breached ? "coral" : "mint",
        },
        {
          label: "NETO RETIRABLE",
          value: formatReportMoney(propFirm.netWithdrawableUsd, report.currency),
          tone: propFirm.netWithdrawableUsd > 0 ? "mint" : "ink",
          copValue: cop ? formatCopEquivalent(propFirm.netWithdrawableUsd, cop.trm) : undefined,
        },
      ];
      return {
        badge: report.propFirm.badgeLabel,
        rows: shortRows,
        emphasisIndex: 3,
        noteText: null,
      };
    }
    const propFirmPayoutLabel =
      propFirm.payoutFrequency === "monthly"
        ? "Mensual"
        : propFirm.payoutFrequency === "ondemand"
          ? "A demanda"
          : "Quincenal";
    const propFirmHeroRows: ProgramRowDraft[] = [
      {
        label: "GANANCIA NETA RETIRABLE (PROFIT SPLIT)",
        value: formatReportMoney(propFirm.netWithdrawableUsd, report.currency),
        tone: propFirm.netWithdrawableUsd > 0 ? "mint" : "ink",
        copValue: cop ? formatCopEquivalent(propFirm.netWithdrawableUsd, cop.trm) : undefined,
      },
      {
        label: "GANANCIA DEL PERÍODO",
        value: formatReportMoney(propFirm.pnlUsd, report.currency),
        tone: axiToneForValue(propFirm.pnlUsd),
      },
      {
        label: "PROFIT SPLIT",
        value: formatReportPercent(propFirm.profitSplit * 100),
        tone: "ink",
      },
      {
        label: "FRECUENCIA DE PAGO",
        value: propFirmPayoutLabel,
        tone: "mist",
      },
    ];
    return {
      badge: report.propFirm.badgeLabel,
      rows: propFirmHeroRows,
      emphasisIndex: 0,
      noteText: null,
    };
  }
  return null;
}

function resolveAccountSummaryDraft(report: PerformanceReport): ProgramDraft {
  const rows: ProgramRowDraft[] = [
    {
      label: "CUENTA",
      value: report.accountName,
      tone: "ink",
    },
    {
      label: "CAPITAL BASE",
      value: formatReportMoneyAmount(report.capitalBase, report.currency),
      tone: "ink",
    },
    {
      label: "RIESGO POR OPERACIÓN",
      value: formatReportPercent(report.riskPerOperation * 100),
      tone: "ink",
    },
    {
      label: "MODALIDAD",
      value: report.compounding ? "Interés compuesto" : "Riesgo fijo",
      tone: "mist",
    },
  ];
  return {
    badge: "RESUMEN DE LA CUENTA",
    rows,
    emphasisIndex: -1,
    noteText: null,
  };
}

function buildProgramScene(
  ctx: CanvasRenderingContext2D,
  draft: ProgramDraft,
  options: ProgramSceneOptions,
): ProgramSceneLayout {
  const innerX = options.x + options.paddingX;
  const innerWidth = Math.max(1, options.width - options.paddingX * 2);
  const badgeSize = fitTextSize(
    ctx,
    draft.badge,
    innerWidth,
    options.badgeStart,
    options.badgeMin,
    600,
    "mono",
    0.45,
  );
  const badgeY = options.y + options.paddingY;
  const rowsTop = badgeY + badgeSize * 1.3 + options.badgeGap;
  const cellWidth = Math.max(1, (innerWidth - options.colGap) / 2);
  const labelTracking = 0.3;
  // En la subtarjeta compacta todas las etiquetas comparten un único tamaño:
  // el mayor que quepa en una línea en la columna más estrecha.
  const widestLabel = draft.rows.reduce(
    (widest, row) =>
      measureWithStyle(ctx, row.label, {
        size: options.labelSize,
        weight: 600,
        family: "mono",
        tracking: labelTracking,
      }) >
      measureWithStyle(ctx, widest, {
        size: options.labelSize,
        weight: 600,
        family: "mono",
        tracking: labelTracking,
      })
        ? row.label
        : widest,
    draft.rows[0]?.label ?? "",
  );
  const labelSize = options.singleLineLabels
    ? fitTextSize(
        ctx,
        widestLabel,
        cellWidth,
        options.labelSize,
        Math.max(4.6, options.labelSize - 1.8),
        600,
        "mono",
        labelTracking,
      )
    : options.labelSize;
  const labelLineHeight = labelSize * 1.35;

  const heroPadX = Math.max(0, options.heroPadX ?? 0);
  const heroPadY = Math.max(0, options.heroPadY ?? 0);
  const heroGutter = Math.max(0, options.heroGutter ?? 0);
  const heroRadius = Math.max(0, options.heroRadius ?? 0);
  // La tarjeta hero ocupa su columna y se extiende `heroGutter` hacia el
  // pasillo entre columnas. Así el texto respira dentro del recuadro sin
  // mover la rejilla ni invadir la celda vecina.
  const heroTextWidth = Math.max(1, cellWidth + heroGutter - heroPadX * 2);

  const rawCells = draft.rows.map((row, index) => {
    const col = index % 2;
    const gridRow = Math.floor(index / 2);
    const emphasis = index === draft.emphasisIndex;
    const textWidth = emphasis ? heroTextWidth : cellWidth;
    const valueWeight = emphasis ? 800 : 700;
    const valueSize = fitTextSize(
      ctx,
      row.value,
      textWidth,
      emphasis ? options.emphasisValueStart : options.valueStart,
      emphasis ? (options.heroValueMin ?? options.valueMin) : options.valueMin,
      valueWeight,
      "sans",
      -0.2,
    );
    const labelWeight = emphasis ? 700 : 600;
    const labelColor = emphasis ? palette.ink : palette.dim;
    const cellLabelTracking = emphasis ? 0.15 : labelTracking;
    let cellLabelSize = labelSize;
    let labelLines: string[];
    if (options.singleLineLabels) {
      if (emphasis) {
        cellLabelSize = fitTextSize(
          ctx,
          row.label,
          textWidth,
          labelSize,
          Math.max(4.6, labelSize - 1.8),
          labelWeight,
          "mono",
          cellLabelTracking,
        );
      }
      labelLines = [row.label];
    } else {
      labelLines = wrapText(ctx, row.label, textWidth, {
        size: cellLabelSize,
        weight: labelWeight,
        family: "mono",
        color: labelColor,
        tracking: cellLabelTracking,
      });
    }
    const cellLabelLineHeight = cellLabelSize * 1.35;
    const copWeight = emphasis ? 700 : 600;
    const copTracking = emphasis ? -0.2 : -0.1;
    const copSize = row.copValue
      ? fitTextSize(ctx, row.copValue, textWidth, options.copStart, options.copMin, copWeight, "sans", copTracking)
      : null;
    const labelGap = emphasis ? 3 : 2;
    const copGap = emphasis ? 3 : 2;
    const contentHeight =
      labelLines.length * cellLabelLineHeight +
      labelGap +
      valueSize * 1.15 +
      (copSize !== null ? copGap + copSize * 1.2 : 0);
    const height = contentHeight + (emphasis ? heroPadY * 2 : 0);
    return {
      row,
      col,
      gridRow,
      emphasis,
      textWidth,
      valueSize,
      valueWeight,
      labelWeight,
      labelColor,
      cellLabelTracking,
      cellLabelSize,
      cellLabelLineHeight,
      labelGap,
      copSize,
      copWeight,
      copTracking,
      copGap,
      labelLines,
      height,
    };
  });

  const rowHeights = [0, 0];
  for (const cell of rawCells) {
    rowHeights[cell.gridRow] = Math.max(rowHeights[cell.gridRow] ?? 0, cell.height);
  }
  const rowTops = [rowsTop, rowsTop + (rowHeights[0] ?? 0) + options.rowGap];
  const rowsBottom = rowTops[1] + (rowHeights[1] ?? 0);

  const cells: ProgramCellLayout[] = rawCells.map((cell) => {
    const columnX = innerX + cell.col * (cellWidth + options.colGap);
    const rowTop = rowTops[cell.gridRow];
    const labelY = rowTop + (cell.emphasis ? heroPadY : 0);
    let x = columnX;
    let hero: ProgramHeroCardLayout | null = null;
    if (cell.emphasis) {
      const isRightColumn = cell.col === 1;
      const cardX = isRightColumn ? columnX - heroGutter : columnX;
      const colors = programHeroCardColors(cell.row.tone);
      hero = {
        x: cardX,
        y: rowTop,
        width: cellWidth + heroGutter,
        height: rowHeights[cell.gridRow] ?? cell.height,
        radius: heroRadius,
        fill: colors.fill,
        border: colors.border,
        lineWidth: 1,
      };
      x = cardX + heroPadX;
    }
    const valueY = labelY + cell.labelLines.length * cell.cellLabelLineHeight + cell.labelGap;
    return {
      x,
      y: rowTop,
      width: cell.textWidth,
      height: cell.height,
      labelY,
      labelLines: cell.labelLines,
      labelSize: cell.cellLabelSize,
      labelLineHeight: cell.cellLabelLineHeight,
      labelWeight: cell.labelWeight,
      labelColor: cell.labelColor,
      labelTracking: cell.cellLabelTracking,
      value: cell.row.value,
      valueSize: cell.valueSize,
      valueWeight: cell.valueWeight,
      valueY,
      tone: cell.row.tone,
      copValue: cell.row.copValue,
      copSize: cell.copSize ?? undefined,
      copWeight: cell.copWeight,
      copColor: cell.emphasis ? palette.ink : palette.mist,
      copTracking: cell.copTracking,
      copY: cell.copSize !== null ? valueY + cell.valueSize * 1.15 + cell.copGap : undefined,
      hero,
    };
  });

  let noteLines: string[] = [];
  let noteY: number | null = null;
  let bottom = rowsBottom;
  if (draft.noteText) {
    noteLines = wrapText(ctx, draft.noteText, innerWidth, {
      size: options.noteSize,
      weight: 550,
      color: palette.mist,
    });
    noteY = rowsBottom + options.noteGap;
    bottom = noteY + noteLines.length * options.noteLineHeight;
  }

  return {
    x: options.x,
    y: options.y,
    width: options.width,
    height: bottom + options.paddingY - options.y,
    radius: options.radius,
    badge: draft.badge,
    badgeX: innerX,
    badgeY,
    badgeSize,
    cells,
    noteY,
    noteLines,
    noteSize: options.noteSize,
    noteLineHeight: options.noteLineHeight,
  };
}

function drawProgramScene(ctx: CanvasRenderingContext2D, scene: ProgramSceneLayout): void {
  drawPanel(
    ctx,
    scene.x,
    scene.y,
    scene.width,
    scene.height,
    scene.radius,
    palette.cardFill,
    palette.cardBorder,
  );
  drawTrackedText(ctx, scene.badge, scene.badgeX, scene.badgeY, {
    size: scene.badgeSize,
    weight: 600,
    family: "mono",
    color: palette.mint,
    tracking: 0.45,
  });

  for (const cell of scene.cells) {
    if (cell.hero) {
      drawPanel(
        ctx,
        cell.hero.x,
        cell.hero.y,
        cell.hero.width,
        cell.hero.height,
        cell.hero.radius,
        cell.hero.fill,
        cell.hero.border,
        cell.hero.lineWidth,
      );
    }
    cell.labelLines.forEach((line, index) => {
      drawTrackedText(
        ctx,
        line,
        cell.x,
        cell.labelY + index * cell.labelLineHeight,
        {
          size: cell.labelSize,
          weight: cell.labelWeight,
          family: "mono",
          color: cell.labelColor,
          tracking: cell.labelTracking,
        },
        "left",
        cell.width,
      );
    });
    drawTrackedText(
      ctx,
      cell.value,
      cell.x,
      cell.valueY,
      {
        size: cell.valueSize,
        weight: cell.valueWeight,
        color: axiToneColor(cell.tone),
        tracking: -0.2,
      },
      "left",
      cell.width,
    );
    if (cell.copValue && cell.copSize && cell.copY !== undefined) {
      drawTrackedText(
        ctx,
        cell.copValue,
        cell.x,
        cell.copY,
        {
          size: cell.copSize,
          weight: cell.copWeight,
          color: cell.copColor,
          tracking: cell.copTracking,
        },
        "left",
        cell.width,
      );
    }
  }

  if (scene.noteY !== null) {
    scene.noteLines.forEach((line, index) => {
      drawTrackedText(ctx, line, scene.badgeX, scene.noteY! + index * scene.noteLineHeight, {
        size: scene.noteSize,
        weight: 550,
        color: palette.mist,
      });
    });
  }
}

/* ========================================================================== */
/*  Composición vertical compacta (Diaria / Semanal)                          */
/* ========================================================================== */

function computePortraitLayout(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  options: { displayMode: PerformanceReportDisplayMode; cop?: CopConversion | null; theme?: ReportTheme },
): PortraitInfographicLayout {
  const consolidated = report.scope === "system";
  // El consolidado es R puro: se ignora cualquier preferencia de moneda o COP.
  const displayMode: PerformanceReportDisplayMode = consolidated ? "R" : options.displayMode;
  const theme: ReportTheme = options.theme ?? "dark";
  const cop = consolidated ? null : resolveCopConversion(options.cop, report.currency);
  const summary = report.summary;
  const width = REPORT_INFOGRAPHIC_WIDTH;
  const pad = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING;
  const contentWidth = width - pad * 2;

  /* Cabecera --------------------------------------------------------------- */
  const topRowTop = 16;
  const brandMarkSize = 20;
  const brandTextSize = 16;

  const labelStyle: TextStyle = {
    size: 7.2,
    weight: 600,
    family: "mono",
    color: palette.mint,
    tracking: 0.7,
  };
  const labelWidth = measureWithStyle(ctx, report.reportLabel, labelStyle);
  const labelPillHeight = 20;
  const labelPillPadX = 10;
  const labelPill: PillLayout = {
    x: width - pad - (labelWidth + labelPillPadX * 2),
    y: topRowTop,
    width: labelWidth + labelPillPadX * 2,
    height: labelPillHeight,
    text: report.reportLabel,
    textX: 0,
    textY: topRowTop + (labelPillHeight - 7.2) / 2,
    fontSize: 7.2,
    color: palette.mint,
  };
  labelPill.textX = labelPill.x + labelPillPadX;

  // La cuenta comparte la fila de marca e informe: así la cabecera ocupa una
  // línea menos sin perder la identificación de la cuenta.
  const accountFontSize = 8.8;
  const brandLockupWidth =
    brandMarkSize +
    8 +
    measureWithStyle(ctx, "racha.", {
      size: brandTextSize,
      weight: 800,
      tracking: -brandTextSize * 0.045,
    });
  const accountX = pad + brandLockupWidth + 12;
  const accountAvailableWidth = Math.max(1, labelPill.x - accountX - 8);
  const accountText = truncateText(
    ctx,
    consolidated
      ? `Sistema · ${report.systemName ?? report.accountName}`
      : `Cuenta · ${report.accountName}`,
    accountAvailableWidth,
    { size: accountFontSize, weight: 650, color: palette.ink },
  );
  const accountY = topRowTop + (brandMarkSize - accountFontSize * 1.16) / 2;

  let cursor = topRowTop + brandMarkSize + 8;
  const titleY = cursor;
  const titleFontSize = fitTextSize(ctx, report.title, contentWidth, 26, 18, 700, "sans", -0.8);
  cursor += titleFontSize * 1.12 + 4;

  const dateText = `${report.periodLabel} · Hora Bogotá (UTC−5)`;
  const dateFontSize = 10.4;
  const dateLineHeight = 14;
  const dateLines = wrapText(ctx, dateText, contentWidth, {
    size: dateFontSize,
    weight: 500,
    color: palette.mist,
  });
  const dateY = cursor;
  cursor += dateLines.length * dateLineHeight;
  const heroTop = cursor + REPORT_INFOGRAPHIC_SECTION_GAP;

  /* Hero + programa -------------------------------------------------------- */
  const heroPadX = 16;
  const heroPadTop = 18;
  const heroPadBottom = 20;
  const heroInnerX = pad + heroPadX;
  const heroInnerWidth = contentWidth - heroPadX * 2;
  const hasProgram = !consolidated && Boolean(report.axiSelect || report.propFirm);
  const programGap = 18;
  const heroLeftX = heroInnerX;
  const heroLeftWidth = hasProgram ? 132 : heroInnerWidth;
  const programWidth = hasProgram ? Math.max(1, heroInnerWidth - heroLeftWidth - programGap) : 0;
  const programX = hasProgram ? heroInnerX + heroLeftWidth + programGap : 0;

  let heroY = heroTop + heroPadTop;
  const heroEyebrowText = consolidated
    ? "PNL NETO DEL SISTEMA · R"
    : report.axiSelect
      ? "PNL CUENTA BASE · PERÍODO"
      : "RESULTADO NETO DEL PERÍODO";
  const heroEyebrowSize = fitTextSize(
    ctx,
    heroEyebrowText,
    heroLeftWidth,
    7.2,
    5.8,
    600,
    "mono",
    0.7,
  );
  const heroEyebrowY = heroY;
  heroY += heroEyebrowSize * 1.18 + 5;

  const heroMainTop = heroY;
  let heroMainSize: number;
  let heroSecondaryTop: number | null = null;
  let heroSecondarySize: number | null = null;
  let heroCopTop: number | null = null;
  let heroCopSize: number | null = null;

  const rText = formatReportR(summary.totalR);
  const usdText = formatReportMoney(summary.totalUsd, report.currency);
  const returnPctText = consolidated ? "" : `(${formatReportSignedPercent(report.returnPct)})`;
  let heroReturnPctX = heroLeftX;
  let heroReturnPctY = 0;
  let heroReturnPctSize = 0;
  let heroSystemSubtitleText: string | null = null;
  let heroSystemSubtitleY: number | null = null;
  let heroSystemSubtitleSize: number | null = null;
  let heroAssetsLabelY = heroY;
  let heroAssetsY = heroY;
  const heroAssetFontSize = 9;
  const heroAssetLineHeight = 11.2;
  let heroAssetLines: string[] = [];

  if (consolidated) {
    heroMainSize = fitTextSize(ctx, rText, heroLeftWidth, 46, 18, 750, "sans", -1.4);
    heroY = heroMainTop + heroMainSize * 1.06 + 6;
    heroSystemSubtitleText = `CONSOLIDADO · ${report.breakdown.length} ACTIVOS / SESIONES`;
    heroSystemSubtitleSize = fitTextSize(
      ctx,
      heroSystemSubtitleText,
      heroLeftWidth,
      9.2,
      7.2,
      650,
      "mono",
      0.6,
    );
    heroSystemSubtitleY = heroY;
    heroY += heroSystemSubtitleSize * 1.28;
  } else {
    if (displayMode === "BOTH") {
      heroMainSize = fitTextSize(ctx, rText, heroLeftWidth, 34, 16, 750, "sans", -1.0);
      heroSecondarySize = fitTextSize(
        ctx,
        usdText,
        heroLeftWidth,
        18,
        10,
        650,
        "sans",
        -0.3,
      );
    } else {
      const primaryText = displayMode === "R" ? rText : usdText;
      heroMainSize = fitTextSize(
        ctx,
        primaryText,
        heroLeftWidth,
        42,
        16,
        750,
        "sans",
        displayMode === "R" ? -1.4 : -0.9,
      );
    }

    // Porcentaje junto al número principal con auto-fit. Primero intenta caber
    // en la misma línea (reduciendo la fuente si hace falta), después junto al
    // importe en dinero y, por último, en una línea propia. Cada ancho
    // disponible se valida antes de usarlo: nunca se mide ni se pinta con un
    // maxWidth negativo o cero cuando la columna izquierda es estrecha por la
    // subtarjeta de Axi Select / Prop Firm.
    const heroPrimaryText = displayMode === "USD" ? usdText : rText;
    const heroPrimaryTracking =
      displayMode === "BOTH" ? -1.0 : displayMode === "R" ? -1.4 : -0.9;
    const heroPrimaryWidth = measureWithStyle(ctx, heroPrimaryText, {
      size: heroMainSize,
      weight: 750,
      tracking: heroPrimaryTracking,
    });
    const returnGap = Math.max(4, Math.min(7, heroMainSize * 0.16));
    const inlineReturnSize = Math.max(10.8, Math.min(15, heroMainSize * 0.36));
    const ownLineReturnSize = Math.max(11, Math.min(14.5, heroMainSize * 0.34));
    const minReturnSize = Math.min(9, inlineReturnSize);

    let returnPctInline = false;
    let returnPctOnSecondary = false;
    heroReturnPctSize = inlineReturnSize;

    const inlineAvailable = heroLeftWidth - heroPrimaryWidth - returnGap;
    const inlineFit = fitTextSizeWithin(
      ctx,
      returnPctText,
      inlineAvailable,
      inlineReturnSize,
      minReturnSize,
      650,
      "sans",
      -0.2,
    );
    if (inlineFit !== null) {
      heroReturnPctSize = inlineFit;
      heroReturnPctX = heroLeftX + heroPrimaryWidth + returnGap;
      heroReturnPctY = heroMainTop + (heroMainSize - heroReturnPctSize) * 0.82;
      returnPctInline = true;
    } else if (displayMode === "BOTH" && heroSecondarySize !== null) {
      const secondaryWidth = measureWithStyle(ctx, usdText, {
        size: heroSecondarySize,
        weight: 650,
        tracking: -0.3,
      });
      const remainingWidth = heroLeftWidth - secondaryWidth - returnGap;
      const secondaryFit = fitTextSizeWithin(
        ctx,
        returnPctText,
        remainingWidth,
        Math.max(9.5, Math.min(12.5, heroSecondarySize * 0.62)),
        8,
        650,
        "sans",
        -0.2,
      );
      if (secondaryFit !== null) {
        heroReturnPctSize = secondaryFit;
        heroReturnPctX = heroLeftX + secondaryWidth + returnGap;
        returnPctOnSecondary = true;
      } else {
        heroReturnPctSize =
          fitTextSizeWithin(ctx, returnPctText, heroLeftWidth, ownLineReturnSize, 8, 650, "sans", -0.2) ?? 8;
        heroReturnPctX = heroLeftX;
        heroReturnPctY = heroMainTop + heroMainSize * 1.05 + 2;
      }
    } else {
      heroReturnPctSize =
        fitTextSizeWithin(ctx, returnPctText, heroLeftWidth, ownLineReturnSize, 8, 650, "sans", -0.2) ?? 8;
      heroReturnPctX = heroLeftX;
      heroReturnPctY = heroMainTop + heroMainSize * 1.04 + 1;
    }

    if (displayMode === "BOTH") {
      if (returnPctOnSecondary) {
        heroY = heroMainTop + heroMainSize * 1.05 + 2;
        heroSecondaryTop = heroY;
        heroY += (heroSecondarySize ?? 0) * 1.14;
        heroReturnPctY =
          heroSecondaryTop + ((heroSecondarySize ?? 0) - heroReturnPctSize) * 0.82;
      } else if (returnPctInline) {
        heroY = heroMainTop + heroMainSize * 1.05 + 2;
        heroSecondaryTop = heroY;
        heroY += (heroSecondarySize ?? 0) * 1.14;
      } else {
        // Columna demasiado estrecha incluso en la línea secundaria: el
        // porcentaje ocupa una línea propia antes del importe en dinero.
        heroY = heroReturnPctY + heroReturnPctSize * 1.2;
        heroSecondaryTop = heroY;
        heroY += (heroSecondarySize ?? 0) * 1.14;
      }
    } else if (returnPctInline) {
      heroY = heroMainTop + heroMainSize * 1.04;
    } else {
      heroY = heroReturnPctY + heroReturnPctSize * 1.2;
    }

    if (cop && (displayMode === "USD" || displayMode === "BOTH")) {
      heroY += 4;
      heroCopTop = heroY;
      heroCopSize = fitTextSize(
        ctx,
        formatCopEquivalent(summary.totalUsd, cop.trm),
        heroLeftWidth,
        11.5,
        8,
        650,
        "sans",
        -0.1,
      );
      heroY += heroCopSize * 1.22;
    }

    heroY += 8;
    heroAssetsLabelY = heroY;
    heroY += 7.6 + 3;
    const assetText =
      report.operatedAssets.length > 0
        ? report.operatedAssets.join(" · ")
        : "Sin activos operados";
    heroAssetLines = wrapText(ctx, assetText, heroLeftWidth, {
      size: heroAssetFontSize,
      weight: 600,
      color: palette.ink,
    });
    heroAssetsY = heroY;
    heroY += heroAssetLines.length * heroAssetLineHeight;
  }
  const heroLeftBottom = heroY;

  let program: ProgramSceneLayout | null = null;
  let portraitProgramDraft: ProgramDraft | null = null;
  const buildPortraitProgram = (draft: ProgramDraft, y: number): ProgramSceneLayout =>
    buildProgramScene(ctx, draft, {
      x: programX,
      y,
      width: programWidth,
      radius: 14,
      paddingX: 12,
      paddingY: 14,
      badgeStart: 7.4,
      badgeMin: 5.8,
      badgeGap: 9,
      labelSize: 6.5,
      valueStart: 11.2,
      emphasisValueStart: 20,
      heroValueMin: 11.5,
      valueMin: 8.2,
      copStart: 12,
      copMin: 8.6,
      rowGap: 10,
      colGap: 11,
      noteSize: 7.4,
      noteLineHeight: 9.6,
      noteGap: 6,
      heroPadX: 5,
      heroPadY: 9,
      heroGutter: 5,
      heroRadius: 9,
      singleLineLabels: true,
    });
  if (hasProgram) {
    const draft = resolveProgramDraft(report, cop, "short");
    if (draft) {
      portraitProgramDraft = draft;
      program = buildPortraitProgram(draft, heroTop + heroPadTop);
    }
  }
  const heroContentBottom = Math.max(
    heroLeftBottom,
    program ? program.y + program.height : heroTop,
  );
  const heroHeight = heroContentBottom + heroPadBottom - heroTop;
  if (portraitProgramDraft && program) {
    // Si el bloque de resultado manda en la altura, centramos la subtarjeta
    // para que respire igual arriba y abajo dentro del Hero.
    const centeredY = heroTop + Math.max(heroPadTop, (heroHeight - program.height) / 2);
    if (Math.abs(centeredY - program.y) > 0.01) {
      program = buildPortraitProgram(portraitProgramDraft, centeredY);
    }
  }
  cursor = heroTop + heroHeight + REPORT_INFOGRAPHIC_SECTION_GAP;

  /* KPIs ------------------------------------------------------------------- */
  const kpiTop = cursor;
  const kpiGap = 8;
  const kpiHeight = 64;
  const kpiWidth = (contentWidth - kpiGap * 3) / 4;
  const kpiInnerWidth = kpiWidth - PORTRAIT_KPI_PADDING_X * 2;

  const kpiRaw: Array<{
    label: string;
    value: string;
    sub: string;
    valueStart: number;
    subColor: string;
  }> = [
    {
      label: "TRADES",
      value: String(summary.totalTrades),
      sub: summary.totalTrades === 1 ? "operación" : "operaciones",
      valueStart: 20,
      subColor: palette.mist,
    },
    {
      label: "GANADOS",
      value: String(summary.wins),
      sub: formatReportR(summary.grossProfitR),
      valueStart: 20,
      subColor: summary.wins > 0 ? palette.mint : palette.dim,
    },
    {
      label: "PERDIDOS",
      value: String(summary.losses),
      sub: formatReportR(-summary.grossLossR),
      valueStart: 20,
      subColor: summary.losses > 0 ? palette.coral : palette.dim,
    },
    {
      label: "WIN RATE",
      value: summary.winRateLabel,
      sub: summary.proportionLabel,
      valueStart: 18.5,
      subColor: palette.dim,
    },
  ];
  const kpiItems: KpiScene[] = kpiRaw.map((item) => ({
    label: item.label,
    value: item.value,
    sub: item.sub,
    valueSize: fitTextSize(ctx, item.value, kpiInnerWidth, item.valueStart, 11.5, 700, "sans", -0.45),
    subSize: fitTextSize(ctx, item.sub, kpiInnerWidth, 7.9, 6.4, 600, "sans"),
    subColor: item.subColor,
  }));
  cursor += kpiHeight + REPORT_INFOGRAPHIC_SECTION_GAP;

  /* Desglose en rejilla de 2 columnas -------------------------------------- */
  const sectionTitleY = cursor;
  cursor += 10.5 + 11;

  const rowHeight = consolidated
    ? PORTRAIT_ROW_HEIGHT_CONSOLIDATED
    : displayMode === "BOTH"
      ? PORTRAIT_ROW_HEIGHT_BOTH
      : PORTRAIT_ROW_HEIGHT_SINGLE;
  const gridGap = consolidated ? PORTRAIT_ROW_GAP_CONSOLIDATED : PORTRAIT_ROW_GAP;
  const cellWidth = (contentWidth - gridGap) / 2;
  const rows: PortraitRowLayout[] = [];
  for (let index = 0; index < report.breakdown.length; index += 1) {
    const col = index % 2;
    const gridRow = Math.floor(index / 2);
    const row = report.breakdown[index];
    rows.push({
      x: pad + col * (cellWidth + gridGap),
      y: cursor + gridRow * (rowHeight + gridGap),
      width: cellWidth,
      height: rowHeight,
      row,
      labelText: formatCompactReportAssetLabel(row.symbol, row.session),
    });
  }

  let empty: { x: number; y: number; width: number; height: number } | null = null;
  let contentBottom: number;
  if (rows.length > 0) {
    const last = rows[rows.length - 1];
    contentBottom = last.y + last.height;
  } else {
    empty = { x: pad, y: cursor, width: contentWidth, height: 64 };
    contentBottom = empty.y + empty.height;
  }

  /* Pie -------------------------------------------------------------------- */
  const efficiencyText =
    summary.totalTrades > 0
      ? `${summary.wins} de ${summary.totalTrades} ganados (${formatReportPercent(summary.winRatePct)})`
      : "0 de 0 ganados (—)";
  const balanceText = `Ganado ${formatReportR(summary.grossProfitR)} · Perdido ${formatReportR(-summary.grossLossR)}`;

  // Resumen del pie en una sola línea: conserva eficiencia y balance y ahorra
  // el alto de dos tarjetas completas.
  const footerSummaryText = `EFICIENCIA ${efficiencyText}   ·   BALANCE ${balanceText}`;
  const footerSummarySize = fitTextSize(
    ctx,
    footerSummaryText,
    contentWidth,
    9.2,
    7,
    600,
    "sans",
  );
  const footerSummaryLineHeight = footerSummarySize * 1.25;

  const footerBrandMarkSize = 18;
  const footerBrandTextSize = 14;
  const statusStyle: TextStyle = {
    size: 7.4,
    weight: 650,
    color:
      report.status === "current"
        ? palette.mint
        : report.status === "future"
          ? palette.gold
          : palette.mist,
  };
  const statusTextWidth = measureWithStyle(ctx, report.statusLabel, statusStyle);
  const statusPillHeight = 20;
  const trmNoteFontSize = 7.4;
  const trmNoteLineHeight = 10;
  const trmNoteLines = cop
    ? wrapText(
        ctx,
        `TRM aplicada: ${formatCop(cop.trm)} por USD · conversión referencial`,
        contentWidth,
        { size: trmNoteFontSize, weight: 550, color: palette.mist },
      )
    : [];

  const footerHeight =
    PORTRAIT_FOOTER_DIVIDER_GAP +
    footerSummaryLineHeight +
    PORTRAIT_FOOTER_SUMMARY_GAP +
    Math.max(footerBrandMarkSize, statusPillHeight) +
    (trmNoteLines.length > 0 ? PORTRAIT_FOOTER_TRM_GAP + trmNoteLines.length * trmNoteLineHeight : 0);
  // El pie se ancla al contenido con el mismo aire limpio entre secciones.
  // La altura mínima solo añade margen inferior, nunca reduce esa separación.
  const footerTop = contentBottom + REPORT_INFOGRAPHIC_SECTION_GAP;
  const height = Math.max(
    REPORT_INFOGRAPHIC_MIN_HEIGHT,
    footerTop + footerHeight + REPORT_INFOGRAPHIC_BOTTOM_PADDING,
  );
  const footerSummaryY = footerTop + PORTRAIT_FOOTER_DIVIDER_GAP;
  const brandTop = footerSummaryY + footerSummaryLineHeight + PORTRAIT_FOOTER_SUMMARY_GAP;
  const statusPill: PillLayout = {
    x: width - pad - (statusTextWidth + 30),
    y: brandTop,
    width: statusTextWidth + 30,
    height: statusPillHeight,
    text: report.statusLabel,
    textX: 0,
    textY: brandTop + (statusPillHeight - statusStyle.size) / 2,
    fontSize: statusStyle.size,
    color: statusStyle.color ?? palette.mist,
  };
  statusPill.textX = statusPill.x + 18;
  const trmNoteY =
    trmNoteLines.length > 0
      ? brandTop + Math.max(footerBrandMarkSize, statusPillHeight) + PORTRAIT_FOOTER_TRM_GAP
      : null;

  return {
    kind: "portrait",
    period: report.period === "daily" ? "daily" : "weekly",
    width,
    height,
    theme,
    topRowTop,
    brandMarkSize,
    brandTextSize,
    labelPill,
    titleY,
    titleFontSize,
    dateLines,
    dateY,
    dateFontSize,
    dateLineHeight,
    accountText,
    accountX,
    accountY,
    accountFontSize,
    heroTop,
    heroHeight,
    heroPadX,
    heroEyebrowText,
    heroEyebrowY,
    heroEyebrowSize,
    heroLeftX,
    heroLeftWidth,
    heroMainTop,
    heroMainSize,
    heroSystemSubtitleText,
    heroSystemSubtitleY,
    heroSystemSubtitleSize,
    heroSecondaryTop,
    heroSecondarySize,
    heroCopTop,
    heroCopSize,
    heroReturnPctText: returnPctText,
    heroReturnPctX,
    heroReturnPctY,
    heroReturnPctSize,
    heroAssetsLabelY,
    heroAssetsY,
    heroAssetLines,
    heroAssetLineHeight,
    heroAssetFontSize,
    program,
    kpiTop,
    kpiHeight,
    kpiGap,
    kpiWidth,
    kpiItems,
    sectionTitleY,
    rows,
    empty,
    footerTop,
    footerSummaryText,
    footerSummaryY,
    footerSummarySize,
    brandTop,
    footerBrandMarkSize,
    footerBrandTextSize,
    statusPill,
    trmNoteY,
    trmNoteLines,
    trmNoteFontSize,
    trmNoteLineHeight,
  };
}

function drawPortraitBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: ReturnType<typeof signStyle>,
): void {
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.84, 6, 0, width * 0.84, 6, width * 0.9);
  glow.addColorStop(0, style.glow);
  glow.addColorStop(0.55, style.glow);
  glow.addColorStop(1, palette.transparent);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, Math.min(height, 500));

  const glowSecondary = ctx.createRadialGradient(
    width * 0.08,
    height * 0.73,
    0,
    width * 0.08,
    height * 0.73,
    width * 0.95,
  );
  glowSecondary.addColorStop(0, palette.glowSecondary);
  glowSecondary.addColorStop(1, palette.transparent);
  ctx.fillStyle = glowSecondary;
  ctx.fillRect(0, Math.max(0, height * 0.73 - 380), width, 760);
}

function drawPortraitInfographic(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  layout: PortraitInfographicLayout,
  options: ReportInfographicRenderOptions,
): void {
  const consolidated = report.scope === "system";
  const displayMode: PerformanceReportDisplayMode = consolidated ? "R" : options.displayMode;
  const { pixelRatio } = options;
  const cop = consolidated ? null : resolveCopConversion(options.cop, report.currency);
  const width = layout.width;
  const height = layout.height;
  const pad = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING;
  const contentWidth = width - pad * 2;
  const summary = report.summary;
  const style = signStyle(displayMode === "USD" ? signOfValue(summary.totalUsd) : report.sign);
  const heroMaxWidth = Math.max(1, layout.heroLeftWidth);

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  drawPortraitBackground(ctx, width, height, style);

  /* Cabecera -------------------------------------------------------------- */
  drawBrandLockup(ctx, pad, layout.topRowTop, layout.brandMarkSize, layout.brandTextSize);

  drawPanel(
    ctx,
    layout.labelPill.x,
    layout.labelPill.y,
    layout.labelPill.width,
    layout.labelPill.height,
    layout.labelPill.height / 2,
    palette.pillFill,
    palette.cardBorderStrong,
  );
  drawTrackedText(ctx, layout.labelPill.text, layout.labelPill.textX, layout.labelPill.textY, {
    size: layout.labelPill.fontSize,
    weight: 600,
    family: "mono",
    color: layout.labelPill.color,
    tracking: 0.7,
  });

  drawTrackedText(ctx, report.title, pad, layout.titleY, {
    size: layout.titleFontSize,
    weight: 700,
    color: palette.ink,
    tracking: -0.8,
  });

  layout.dateLines.forEach((line, index) => {
    drawTrackedText(ctx, line, pad, layout.dateY + index * layout.dateLineHeight, {
      size: layout.dateFontSize,
      weight: 500,
      color: palette.mist,
    });
  });
  drawTrackedText(ctx, layout.accountText, layout.accountX, layout.accountY, {
    size: layout.accountFontSize,
    weight: 650,
    color: palette.mist,
  });

  /* Hero ------------------------------------------------------------------ */
  drawPanel(ctx, pad, layout.heroTop, contentWidth, layout.heroHeight, 19, style.fill, style.border, 1.1);
  drawTrackedText(ctx, layout.heroEyebrowText, layout.heroLeftX, layout.heroEyebrowY, {
    size: layout.heroEyebrowSize,
    weight: 600,
    family: "mono",
    color: palette.mist,
    tracking: 0.7,
  }, "left", heroMaxWidth);

  if (displayMode === "BOTH" && layout.heroSecondaryTop !== null && layout.heroSecondarySize !== null) {
    drawTrackedText(ctx, formatReportR(summary.totalR), layout.heroLeftX, layout.heroMainTop, {
      size: layout.heroMainSize,
      weight: 750,
      color: style.accent,
      tracking: -1.0,
    }, "left", heroMaxWidth);
    drawTrackedText(
      ctx,
      formatReportMoney(summary.totalUsd, report.currency),
      layout.heroLeftX,
      layout.heroSecondaryTop,
      { size: layout.heroSecondarySize, weight: 650, color: palette.ink, tracking: -0.3 },
      "left",
      heroMaxWidth,
    );
  } else {
    const primaryText =
      displayMode === "R"
        ? formatReportR(summary.totalR)
        : formatReportMoney(summary.totalUsd, report.currency);
    drawTrackedText(ctx, primaryText, layout.heroLeftX, layout.heroMainTop, {
      size: layout.heroMainSize,
      weight: 750,
      color: style.accent,
      tracking: displayMode === "R" ? -1.4 : -0.9,
    }, "left", heroMaxWidth);
  }

  if (!consolidated) {
    drawTrackedText(
      ctx,
      layout.heroReturnPctText,
      layout.heroReturnPctX,
      layout.heroReturnPctY,
      {
        size: layout.heroReturnPctSize,
        weight: 650,
        color: style.accent,
        tracking: -0.2,
      },
      "left",
      heroMaxWidth,
    );
  }

  if (
    consolidated &&
    layout.heroSystemSubtitleText &&
    layout.heroSystemSubtitleY !== null &&
    layout.heroSystemSubtitleSize !== null
  ) {
    drawTrackedText(
      ctx,
      layout.heroSystemSubtitleText,
      layout.heroLeftX,
      layout.heroSystemSubtitleY,
      {
        size: layout.heroSystemSubtitleSize,
        weight: 650,
        family: "mono",
        color: palette.mist,
        tracking: 0.6,
      },
      "left",
      heroMaxWidth,
    );
  }

  if (cop && layout.heroCopTop !== null && layout.heroCopSize !== null) {
    drawTrackedText(
      ctx,
      formatCopEquivalent(summary.totalUsd, cop.trm),
      layout.heroLeftX,
      layout.heroCopTop,
      { size: layout.heroCopSize, weight: 650, color: palette.mist, tracking: -0.1 },
      "left",
      heroMaxWidth,
    );
  }

  if (!consolidated) {
    drawTrackedText(ctx, "ACTIVOS OPERADOS", layout.heroLeftX, layout.heroAssetsLabelY, {
      size: 7.1,
      weight: 600,
      family: "mono",
      color: palette.dim,
      tracking: 0.6,
    }, "left", heroMaxWidth);
    layout.heroAssetLines.forEach((line, index) => {
      drawTrackedText(
        ctx,
        line,
        layout.heroLeftX,
        layout.heroAssetsY + index * layout.heroAssetLineHeight,
        { size: layout.heroAssetFontSize, weight: 600, color: palette.ink },
        "left",
        heroMaxWidth,
      );
    });
  }

  if (layout.program) drawProgramScene(ctx, layout.program);

  /* KPIs ------------------------------------------------------------------ */
  layout.kpiItems.forEach((item, index) => {
    const x = pad + index * (layout.kpiWidth + layout.kpiGap);
    const y = layout.kpiTop;
    drawPanel(ctx, x, y, layout.kpiWidth, layout.kpiHeight, 13, palette.cardFill, palette.cardBorder);
    drawTrackedText(ctx, item.label, x + PORTRAIT_KPI_PADDING_X, y + PORTRAIT_KPI_LABEL_OFFSET, {
      size: 7.1,
      weight: 600,
      family: "mono",
      color: palette.dim,
      tracking: 0.45,
    });
    drawTrackedText(ctx, item.value, x + PORTRAIT_KPI_PADDING_X, y + PORTRAIT_KPI_VALUE_OFFSET, {
      size: item.valueSize,
      weight: 700,
      color: palette.ink,
      tracking: -0.45,
    });
    drawTrackedText(ctx, item.sub, x + PORTRAIT_KPI_PADDING_X, y + PORTRAIT_KPI_SUB_OFFSET, {
      size: item.subSize,
      weight: 600,
      color: item.subColor,
    });
  });

  /* Desglose -------------------------------------------------------------- */
  drawTrackedText(ctx, "DESGLOSE OPERATIVO", pad, layout.sectionTitleY, {
    size: 8.4,
    weight: 600,
    family: "mono",
    color: palette.mist,
    tracking: 0.85,
  });
  drawTrackedText(
    ctx,
    report.breakdownLabel,
    width - pad,
    layout.sectionTitleY + 0.3,
    { size: 8.2, weight: 500, color: palette.dim },
    "right",
  );

  if (layout.empty) {
    drawPanel(
      ctx,
      layout.empty.x,
      layout.empty.y,
      layout.empty.width,
      layout.empty.height,
      14,
      palette.cardFill,
      palette.cardBorder,
    );
    drawTrackedText(
      ctx,
      "Sin operaciones registradas",
      width / 2,
      layout.empty.y + 16,
      { size: 11, weight: 650, color: palette.mist },
      "center",
    );
    drawTrackedText(
      ctx,
      "No hay actividad para este período.",
      width / 2,
      layout.empty.y + 37,
      { size: 8.4, weight: 500, color: palette.dim },
      "center",
    );
  } else {
    const basisForRow = (row: PerformanceReportRow): number =>
      displayMode === "USD" ? row.resultUsd : row.resultR;
    const maxAbs = layout.rows.reduce(
      (max, entry) => Math.max(max, Math.abs(basisForRow(entry.row))),
      0,
    );

    layout.rows.forEach(({ x, y, width: rowWidth, height: rowHeight, row, labelText }) => {
      const innerX = x + 9;
      const innerWidth = rowWidth - 18;
      const rightWidth = displayMode === "BOTH" ? 65 : 61;
      const leftWidth = innerWidth - rightWidth - 5;
      const displayedSign = displayMode === "USD" ? signOfValue(row.resultUsd) : row.sign;
      const accent = rowColor(displayedSign);

      drawPanel(ctx, x, y, rowWidth, rowHeight, 11, palette.rowFill, palette.rowBorder);
      const titleStyle: TextStyle = {
        size: 10.4,
        weight: 650,
        color: palette.ink,
        tracking: -0.1,
      };
      const titleSize = fitTextSize(
        ctx,
        labelText,
        leftWidth,
        10.4,
        8.6,
        650,
        "sans",
        -0.1,
      );
      titleStyle.size = titleSize;
      const title =
        measureWithStyle(ctx, labelText, titleStyle) <= leftWidth
          ? labelText
          : truncateText(ctx, labelText, leftWidth, titleStyle);
      drawTrackedText(ctx, title, innerX, y + 7, {
        size: titleSize,
        weight: 650,
        color: palette.ink,
        tracking: -0.1,
      });
      const detailSize = fitTextSize(
        ctx,
        row.detailLabel,
        leftWidth,
        8,
        6.8,
        550,
        "sans",
      );
      drawTrackedText(ctx, row.detailLabel, innerX, y + 22, {
        size: detailSize,
        weight: 550,
        color: report.period === "daily" ? accent : palette.dim,
      });

      const rightX = x + rowWidth - 9;
      if (displayMode === "BOTH") {
        const rText = formatReportR(row.resultR);
        const usdText = formatReportMoney(row.resultUsd, report.currency);
        const rSize = fitTextSize(ctx, rText, rightWidth, 10.2, 8, 700, "sans", -0.2);
        const usdSize = fitTextSize(ctx, usdText, rightWidth, 9.2, 7.4, 650, "sans", -0.1);
        drawTrackedText(
          ctx,
          rText,
          rightX,
          y + 6.5,
          { size: rSize, weight: 700, color: accent, tracking: -0.2 },
          "right",
        );
        drawTrackedText(
          ctx,
          usdText,
          rightX,
          y + 23,
          { size: usdSize, weight: 650, color: accent, tracking: -0.1 },
          "right",
        );
      } else {
        const valueText =
          displayMode === "R"
            ? formatReportR(row.resultR)
            : formatReportMoney(row.resultUsd, report.currency);
        const valueSize = fitTextSize(ctx, valueText, rightWidth, 10.8, 8.2, 700, "sans", -0.25);
        drawTrackedText(
          ctx,
          valueText,
          rightX,
          y + (rowHeight - valueSize) / 2,
          { size: valueSize, weight: 700, color: accent, tracking: -0.25 },
          "right",
        );
      }

      const trackX = innerX;
      const trackY = y + rowHeight - 6.5;
      drawFill(ctx, trackX, trackY, innerWidth, 3, 1.5, palette.track);
      if (maxAbs > 0) {
        const ratio = Math.min(1, Math.abs(basisForRow(row)) / maxAbs);
        if (ratio > 0) {
          drawFill(ctx, trackX, trackY, innerWidth * ratio, 3, 1.5, accent);
        }
      }
    });
  }

  /* Pie ------------------------------------------------------------------- */
  // Línea divisoria sutil que separa el desglose del pie de tarjeta.
  drawFill(ctx, pad, layout.footerTop, contentWidth, 1, 0.5, palette.line);
  drawTrackedText(ctx, layout.footerSummaryText, pad, layout.footerSummaryY, {
    size: layout.footerSummarySize,
    weight: 600,
    color: palette.mist,
  });

  drawBrandLockup(
    ctx,
    pad,
    layout.brandTop,
    layout.footerBrandMarkSize,
    layout.footerBrandTextSize,
  );

  drawPanel(
    ctx,
    layout.statusPill.x,
    layout.statusPill.y,
    layout.statusPill.width,
    layout.statusPill.height,
    layout.statusPill.height / 2,
    palette.pillFill,
    palette.cardBorder,
  );
  ctx.beginPath();
  ctx.arc(layout.statusPill.x + 11, layout.statusPill.y + layout.statusPill.height / 2, 2.3, 0, Math.PI * 2);
  ctx.fillStyle = layout.statusPill.color;
  ctx.fill();
  drawTrackedText(ctx, layout.statusPill.text, layout.statusPill.textX, layout.statusPill.textY, {
    size: layout.statusPill.fontSize,
    weight: 650,
    color: layout.statusPill.color,
  });

  if (layout.trmNoteY !== null) {
    layout.trmNoteLines.forEach((line, index) => {
      drawTrackedText(
        ctx,
        line,
        pad,
        layout.trmNoteY! + index * layout.trmNoteLineHeight,
        { size: layout.trmNoteFontSize, weight: 550, color: palette.mist },
      );
    });
  }
}

/* ========================================================================== */
/*  Composición panorámica enriquecida (Mensual, 1600 × 900)                   */
/* ========================================================================== */

type MonthlyBuilder = {
  panels: MonthlyPanelCommand[];
  bars: MonthlyBarCommand[];
  dots: MonthlyDotCommand[];
  texts: MonthlyTextCommand[];
  lines: MonthlyLineCommand[];
};

function monthShortFromName(monthName: string): string {
  return monthName.slice(0, 3).toLowerCase();
}

function weekdayShortOfIso(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return WEEKDAY_SHORT_ES[(weekday + 6) % 7] ?? "";
}

function computeMonthlyLayout(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  options: { displayMode: PerformanceReportDisplayMode; cop?: CopConversion | null; theme?: ReportTheme },
): MonthlyInfographicLayout {
  const consolidated = report.scope === "system";
  // El consolidado es R puro: se ignora cualquier preferencia de moneda o COP.
  const displayMode: PerformanceReportDisplayMode = consolidated ? "R" : options.displayMode;
  const theme: ReportTheme = options.theme ?? "dark";
  const cop = consolidated ? null : resolveCopConversion(options.cop, report.currency);
  const summary = report.summary;
  const monthly = report.monthly;
  const width = REPORT_INFOGRAPHIC_MONTHLY_WIDTH;
  const height = REPORT_INFOGRAPHIC_MONTHLY_HEIGHT;

  const padX = 40;
  const colTop = 84;
  const colBottom = 858;
  const leftX = padX;
  const leftW = 384;
  const colGap = 24;
  const centerX = leftX + leftW + colGap;
  const centerW = 630;
  const rightX = centerX + centerW + colGap;
  const rightW = width - padX - rightX;

  const builder: MonthlyBuilder = { panels: [], bars: [], dots: [], texts: [], lines: [] };
  const addText = (
    text: string,
    x: number,
    y: number,
    size: number,
    weight: number,
    color: string,
    extra?: { family?: FontFamily; tracking?: number; align?: CanvasTextAlign },
  ): void => {
    builder.texts.push({
      text,
      x,
      y,
      size,
      weight,
      color,
      family: extra?.family,
      tracking: extra?.tracking,
      align: extra?.align,
    });
  };
  const addPanel = (
    x: number,
    y: number,
    panelWidth: number,
    panelHeight: number,
    radius: number,
    fill: string,
    border?: string,
    lineWidth?: number,
  ): void => {
    builder.panels.push({ x, y, width: panelWidth, height: panelHeight, radius, fill, border, lineWidth });
  };
  const addBar = (
    x: number,
    y: number,
    barWidth: number,
    barHeight: number,
    radius: number,
    color: string,
  ): void => {
    if (barWidth <= 0 || barHeight <= 0) return;
    builder.bars.push({ x, y, width: barWidth, height: barHeight, radius, color });
  };
  const addDot = (cx: number, cy: number, r: number, color: string): void => {
    builder.dots.push({ cx, cy, r, color });
  };

  const monthName = monthly?.monthName ?? MONTH_NAMES_ES[Number(report.startDate.slice(5, 7)) - 1] ?? "";
  const monthShort = monthShortFromName(monthName);
  const year = monthly?.year ?? Number(report.startDate.slice(0, 4));
  const lastDay = Number(report.endDate.slice(8, 10));

  /* Cabecera global -------------------------------------------------------- */
  const style = signStyle(report.sign);
  const labelStyle: TextStyle = {
    size: 8.6,
    weight: 600,
    family: "mono",
    color: palette.mint,
    tracking: 0.8,
  };
  const labelWidth = measureWithStyle(ctx, report.reportLabel, labelStyle) + 20;
  const labelPillX = width - padX - labelWidth;
  addPanel(labelPillX, 26, labelWidth, 24, 12, palette.pillFill, palette.cardBorderStrong);
  addText(report.reportLabel, labelPillX + 10, 32.6, 8.6, 600, palette.mint, {
    family: "mono",
    tracking: 0.8,
  });

  const statusColor =
    report.status === "current"
      ? palette.mint
      : report.status === "future"
        ? palette.gold
        : palette.mist;
  const statusStyle: TextStyle = { size: 8.8, weight: 650, color: statusColor };
  const statusWidth = measureWithStyle(ctx, report.statusLabel, statusStyle) + 36;
  const statusX = labelPillX - 8 - statusWidth;
  addPanel(statusX, 26, statusWidth, 24, 12, palette.pillFill, palette.cardBorder);
  addDot(statusX + 13, 38, 2.6, statusColor);
  addText(report.statusLabel, statusX + 21, 32.5, 8.8, 650, statusColor);

  // Líneas verticales muy sutiles para separar las tres columnas.
  builder.lines.push({
    x1: centerX - colGap / 2,
    y1: colTop,
    x2: centerX - colGap / 2,
    y2: colBottom,
    color: palette.line,
    width: 1,
  });
  builder.lines.push({
    x1: rightX - colGap / 2,
    y1: colTop,
    x2: rightX - colGap / 2,
    y2: colBottom,
    color: palette.line,
    width: 1,
  });

  /* ── Columna izquierda: resumen ejecutivo y financiero ─────────────────── */
  let cursor = colTop;
  addText("CIERRE MENSUAL", leftX, cursor, 8.8, 600, palette.mint, {
    family: "mono",
    tracking: 1.1,
  });
  cursor += 12;

  const monthTitle = `${monthName} ${year}`;
  const monthTitleSize = fitTextSize(ctx, monthTitle, leftW, 46, 32, 750, "sans", -1.2);
  addText(monthTitle, leftX, cursor, monthTitleSize, 750, palette.ink, { tracking: -1.2 });
  cursor += monthTitleSize * 1.08 + 2;

  addText(
    `1 – ${lastDay} de ${monthName.toLowerCase()} de ${year}`,
    leftX,
    cursor,
    10.6,
    550,
    palette.mist,
  );
  cursor += 13 + 8;

  const heroTop = cursor;
  const heroX = leftX;
  const heroW = leftW;
  const heroInnerX = heroX + 18;
  const heroInnerW = heroW - 36;
  let hy = heroTop + 15;
  addText(consolidated ? "PNL NETO DEL MES · R" : "PNL NETO DEL MES", heroInnerX, hy, 8.8, 600, palette.mist, {
    family: "mono",
    tracking: 0.9,
  });
  hy += 13 + 5;

  const rText = formatReportR(summary.totalR);
  const usdText = formatReportMoney(summary.totalUsd, report.currency);
  const returnPctText = consolidated ? "" : `(${formatReportSignedPercent(report.returnPct)})`;
  let rSize: number;
  let usdSize = 0;
  let rY: number;
  let usdY = 0;
  if (consolidated) {
    rSize = fitTextSize(ctx, rText, heroInnerW, 48, 22, 750, "sans", -1.2);
    rY = hy;
    hy += rSize * 1.07 + 4;
    addText(rText, heroInnerX, rY, rSize, 750, style.accent, { tracking: -1.1 });
    const subtitle = `CONSOLIDADO · ${report.breakdown.length} ACTIVOS / SESIONES`;
    const subtitleSize = fitTextSize(ctx, subtitle, heroInnerW, 10.6, 8, 650, "mono", 0.7);
    addText(subtitle, heroInnerX, hy, subtitleSize, 650, palette.mist, {
      family: "mono",
      tracking: 0.7,
    });
    hy += subtitleSize * 1.3 + 2;
  } else {
    if (displayMode === "USD") {
      usdSize = fitTextSize(ctx, usdText, heroInnerW, 39, 21, 750, "sans", -0.9);
      usdY = hy;
      hy += usdSize * 1.07 + 2;
      rSize = fitTextSize(ctx, rText, heroInnerW, 25, 14, 650, "sans", -0.5);
      rY = hy;
      hy += rSize * 1.14 + 2;
    } else if (displayMode === "BOTH") {
      rSize = fitTextSize(ctx, rText, heroInnerW, 36, 19, 750, "sans", -1.2);
      rY = hy;
      hy += rSize * 1.07 + 1;
      usdSize = fitTextSize(ctx, usdText, heroInnerW, 30, 16, 700, "sans", -0.7);
      usdY = hy;
      hy += usdSize * 1.12 + 2;
    } else {
      rSize = fitTextSize(ctx, rText, heroInnerW, 42, 21, 750, "sans", -1.2);
      rY = hy;
      hy += rSize * 1.07 + 2;
      usdSize = fitTextSize(ctx, usdText, heroInnerW, 25, 14, 650, "sans", -0.4);
      usdY = hy;
      hy += usdSize * 1.14 + 2;
    }

    addText(rText, heroInnerX, rY, rSize, 750, displayMode === "USD" ? palette.ink : style.accent, {
      tracking: -1.1,
    });
    const rWidth = measureWithStyle(ctx, rText, {
      size: rSize,
      weight: 750,
      tracking: -1.1,
    });
    const returnGap = Math.max(5, rSize * 0.16);
    const returnPctSize = fitTextSize(
      ctx,
      returnPctText,
      Math.max(20, heroInnerW - rWidth - returnGap),
      Math.max(12.5, Math.min(17, rSize * 0.42)),
      9,
      650,
      "sans",
      -0.2,
    );
    addText(
      returnPctText,
      heroInnerX + rWidth + returnGap,
      rY + (rSize - returnPctSize) * 0.82,
      returnPctSize,
      650,
      style.accent,
      { tracking: -0.2 },
    );
    addText(usdText, heroInnerX, usdY, usdSize, displayMode === "USD" || displayMode === "BOTH" ? 750 : 650, displayMode === "USD" || displayMode === "BOTH" ? style.accent : palette.ink, {
      tracking: -0.5,
    });

    let copY: number | null = null;
    let copSize: number | null = null;
    let copColor = palette.mist;
    let copText: string | null = null;
    if (cop) {
      copText = formatCopEquivalent(summary.totalUsd, cop.trm);
      copSize = fitTextSize(ctx, copText, heroInnerW, 15.5, 10.5, 650, "sans", -0.15);
      copY = hy;
      hy += copSize * 1.2 + 2;
    } else {
      copText = "Activa la conversión a COP en Ajustes para ver el equivalente.";
      copSize = fitTextSize(ctx, copText, heroInnerW, 10.6, 8.6, 550, "sans");
      copY = hy;
      copColor = palette.dim;
      hy += copSize * 1.2 + 2;
    }
    if (copText && copSize !== null && copY !== null) {
      addText(copText, heroInnerX, copY, copSize, 650, copColor, { tracking: -0.15 });
    }

    if (cop) {
      addText(`TRM aplicada: ${formatCop(cop.trm)} por USD · conversión referencial`, heroInnerX, hy, 8.6, 550, palette.dim);
      hy += 11;
    }
  }
  const heroHeight = hy + 13 - heroTop;

  addPanel(heroX, heroTop, heroW, heroHeight, 22, style.fill, style.border, 1.1);

  cursor = heroTop + heroHeight + 12;

  let program: ProgramSceneLayout | null = null;
  if (consolidated) {
    // Sin bloques de fondeo ni resúmenes de cuenta en el consolidado.
    cursor += 12;
  } else {
    const draft = resolveProgramDraft(report, cop) ?? resolveAccountSummaryDraft(report);
    program = buildProgramScene(ctx, draft, {
      x: leftX,
      y: cursor,
      width: leftW,
      radius: 18,
      paddingX: 16,
      paddingY: 14,
      badgeStart: 8.8,
      badgeMin: 6.6,
      badgeGap: 7,
      labelSize: 7,
      valueStart: 12.2,
      emphasisValueStart: 22,
      heroValueMin: 13,
      valueMin: 8.2,
      copStart: 13.5,
      copMin: 9.4,
      rowGap: 8,
      colGap: 16,
      noteSize: 9,
      noteLineHeight: 11.2,
      noteGap: 4,
      heroPadX: 10,
      heroPadY: 10,
      heroGutter: 8,
      heroRadius: 11,
    });
    cursor += program.height + 14;
  }

  /* KPIs del mes ----------------------------------------------------------- */
  addText("MÉTRICAS DEL MES", leftX, cursor, 8.9, 600, palette.mist, {
    family: "mono",
    tracking: 1.0,
  });
  cursor += 12 + 8;

  const kpiGap = 10;
  const kpiColW = (leftW - kpiGap) / 2;
  const daysH = 92;
  const availableKpi = colBottom - cursor;
  const computedRowH = Math.floor((availableKpi - kpiGap * 2 - daysH) / 2);
  const kpiRowH = Math.max(70, Math.min(124, computedRowH));
  const daysTop = Math.max(cursor + kpiRowH * 2 + kpiGap * 2, colBottom - daysH);

  type KpiDraft = {
    label: string;
    value: string;
    sub: string;
    valueColor: string;
    subColor: string;
    wide: boolean;
    bar?: Array<{ ratio: number; color: string }>;
  };
  const profitFactor = monthly?.profitFactor ?? (summary.grossLossR > 0 ? summary.grossProfitR / summary.grossLossR : null);
  const kpiDrafts: KpiDraft[] = [
    {
      label: "TOTAL OPERACIONES",
      value: String(summary.totalTrades),
      sub: `${summary.wins} ganadas · ${summary.losses} perdidas${summary.breakEven > 0 ? ` · ${summary.breakEven} BE` : ""}`,
      valueColor: palette.ink,
      subColor: palette.mist,
      wide: false,
    },
    {
      label: "WIN RATE",
      value: summary.winRateLabel,
      sub: summary.proportionLabel,
      valueColor:
        summary.winRatePct !== null && summary.winRatePct >= 50 ? palette.mint : palette.ink,
      subColor: palette.mist,
      wide: false,
    },
    {
      label: "PROFIT FACTOR",
      value: formatReportRatio(profitFactor),
      sub: `Bruto ${formatReportR(summary.grossProfitR)} · Pérdida ${formatReportR(-summary.grossLossR)}`,
      valueColor: palette.ink,
      subColor: palette.mist,
      wide: false,
    },
    {
      label: "MAX DRAWDOWN DEL MES",
      value: consolidated
        ? summary.totalTrades > 0
          ? formatReportR(-Math.abs(monthly?.maxDrawdownR ?? 0))
          : "—"
        : monthly?.maxDrawdownPct !== null && monthly?.maxDrawdownPct !== undefined
          ? formatReportPercent(monthly.maxDrawdownPct)
          : "—",
      sub: consolidated
        ? summary.totalTrades > 0
          ? "Caída máxima desde el pico en R"
          : "Sin actividad en el mes"
        : monthly?.maxDrawdownPct !== null && monthly?.maxDrawdownPct !== undefined
          ? `Caída máxima ${formatReportMoney(-monthly.maxDrawdownUsd, report.currency)}`
          : "Sin actividad en el mes",
      valueColor: palette.ink,
      subColor: palette.mist,
      wide: false,
    },
    {
      label: "DÍAS OPERATIVOS",
      value: `${monthly?.winningDays ?? 0} G  ·  ${monthly?.losingDays ?? 0} P`,
      sub: `${monthly?.flatDays ? `${monthly.flatDays} neutros · ` : ""}${monthly?.tradingDays ?? 0} días con actividad`,
      valueColor: palette.ink,
      subColor: palette.mist,
      wide: true,
      bar:
        (monthly?.tradingDays ?? 0) > 0
          ? [
              { ratio: (monthly?.winningDays ?? 0) / (monthly?.tradingDays ?? 1), color: palette.mint },
              { ratio: (monthly?.losingDays ?? 0) / (monthly?.tradingDays ?? 1), color: palette.coral },
              { ratio: (monthly?.flatDays ?? 0) / (monthly?.tradingDays ?? 1), color: palette.gold },
            ]
          : undefined,
    },
  ];

  kpiDrafts.forEach((kpi, index) => {
    const wide = kpi.wide;
    const x = wide ? leftX : leftX + (index % 2) * (kpiColW + kpiGap);
    const y = wide ? daysTop : cursor + Math.floor(index / 2) * (kpiRowH + kpiGap);
    const cardW = wide ? leftW : kpiColW;
    const cardH = wide ? daysH : kpiRowH;
    addPanel(x, y, cardW, cardH, 16, palette.cardFill, palette.cardBorder);

    const pad = 14;
    const innerW = cardW - pad * 2;
    addText(kpi.label, x + pad, y + (wide ? 12 : 13), 7.3, 600, palette.dim, {
      family: "mono",
      tracking: 0.65,
    });
    const valueStart = wide ? 32 : kpiRowH >= 100 ? 34 : 27;
    const valueSize = fitTextSize(ctx, kpi.value, innerW, valueStart, 16, 750, "sans", -0.6);
    const valueY = y + (wide ? 28 : kpiRowH >= 100 ? 32 : 27);
    addText(kpi.value, x + pad, valueY, valueSize, 750, kpi.valueColor, { tracking: -0.6 });
    const subSize = fitTextSize(ctx, kpi.sub, innerW, 9.1, 7, 550, "sans");
    addText(kpi.sub, x + pad, y + cardH - 25, subSize, 550, kpi.subColor);

    if (wide) {
      const barX = x + pad;
      const barW = innerW;
      const barY = y + cardH - 13;
      const barH = 4.5;
      addBar(barX, barY, barW, barH, barH / 2, palette.track);
      let segmentX = barX;
      if (kpi.bar) {
        for (const segment of kpi.bar) {
          const segmentW = Math.max(0, barW * segment.ratio);
          if (segmentW > 0) addBar(segmentX, barY, segmentW, barH, Math.min(2, segmentW / 2), segment.color);
          segmentX += segmentW;
        }
      }
    }
  });

  /* ── Columna central: evolución del mes y desglose semanal ──────────────── */
  let cy = colTop;
  addText("EVOLUCIÓN DEL MES", centerX, cy, 9.2, 600, palette.mint, {
    family: "mono",
    tracking: 1.1,
  });
  addText(`CURVA DE EQUITY · ${consolidated ? "R" : report.currency}`, centerX + centerW, cy + 0.4, 8.6, 500, palette.dim, {
    align: "right",
  });

  const chartTop = cy + 14;
  const chartH = 282;
  addPanel(centerX, chartTop, centerW, chartH, 20, palette.cardFill, palette.cardBorder);

  const chartInnerX = centerX + 18;
  const chartInnerW = centerW - 36;
  addText(consolidated ? "EQUITY ACUMULADA · R" : "EQUITY ACUMULADA", chartInnerX, chartTop + 15, 8.6, 600, palette.mist, {
    family: "mono",
    tracking: 0.9,
  });
  const initialEquity = monthly?.initialEquityUsd ?? report.capitalBase;
  const finalEquity = monthly?.finalEquityUsd ?? report.capitalBase;
  const rightHeader = consolidated
    ? `Inicio ${formatReportR(0)}  →  Cierre ${formatReportR(summary.totalR)}`
    : `Inicio ${formatReportMoneyAmount(initialEquity, report.currency)}  →  Cierre ${formatReportMoneyAmount(finalEquity, report.currency)}`;
  const rightHeaderSize = fitTextSize(ctx, rightHeader, chartInnerW - 140, 9.2, 7.5, 550, "sans");
  addText(rightHeader, centerX + centerW - 18, chartTop + 15, rightHeaderSize, 550, palette.mist, {
    align: "right",
  });

  const headlineText = consolidated
    ? formatReportR(summary.totalR)
    : formatReportSignedPercent(report.returnPct, 2);
  const headlineSize = consolidated ? 27 : 24;
  const returnColor = consolidated
    ? summary.totalR < 0
      ? palette.coral
      : summary.totalR > 0
        ? palette.mint
        : palette.mist
    : report.returnPct < 0
      ? palette.coral
      : report.returnPct > 0
        ? palette.mint
        : palette.mist;
  addText(headlineText, chartInnerX, chartTop + 31, headlineSize, 750, returnColor, { tracking: -0.6 });
  const returnWidth = measureWithStyle(ctx, headlineText, {
    size: headlineSize,
    weight: 750,
    tracking: -0.6,
  });
  addText(
    consolidated ? "PnL neto acumulado en R" : "retorno del mes",
    chartInnerX + returnWidth + 8,
    chartTop + 43,
    9,
    550,
    palette.dim,
  );

  const plotLeftInset = consolidated ? 64 : 48;
  const plotX = chartInnerX + plotLeftInset;
  const plotWidth = chartInnerW - plotLeftInset;
  const plotY = chartTop + 76;
  const plotBottom = chartTop + chartH - 30;
  const plotHeight = plotBottom - plotY;

  const equityData = monthly?.equity ?? [];
  const metricOfPoint = (point: (typeof equityData)[number]): number =>
    consolidated ? point.cumulativeR : point.equityUsd;
  let minEquity = consolidated ? 0 : initialEquity;
  let maxEquity = consolidated ? 0 : initialEquity;
  for (const point of equityData) {
    const metric = metricOfPoint(point);
    if (metric < minEquity) minEquity = metric;
    if (metric > maxEquity) maxEquity = metric;
  }
  const equityRange = maxEquity - minEquity;
  const equityPad = consolidated
    ? equityRange > 1e-9
      ? equityRange * 0.12
      : Math.max(0.5, Math.abs(maxEquity) * 0.05)
    : equityRange > 1e-9
      ? equityRange * 0.1
      : Math.max(1, Math.abs(maxEquity) * 0.015);
  const yMin = minEquity - equityPad;
  const yMax = maxEquity + equityPad;
  const equityToY = (value: number): number =>
    plotY + ((yMax - value) / Math.max(1e-9, yMax - yMin)) * plotHeight;
  const count = equityData.length;
  const points = equityData.map((point, index) => ({
    x: plotX + (count <= 1 ? 0 : (index / (count - 1)) * plotWidth),
    y: equityToY(metricOfPoint(point)),
    day: point.day,
    trades: point.trades,
    equityUsd: point.equityUsd,
    equityR: point.cumulativeR,
  }));

  const yTicks = [yMax, yMax - (yMax - yMin) / 3, yMax - ((yMax - yMin) * 2) / 3, yMin].map(
    (value) => ({ value, y: equityToY(value) }),
  );
  for (const tick of yTicks) {
    const tickText = consolidated
      ? formatReportR(tick.value)
      : formatReportMoneyAmount(tick.value, report.currency);
    const tickSize = fitTextSize(
      ctx,
      tickText,
      consolidated ? 64 : 46,
      8.3,
      6.8,
      550,
      "sans",
    );
    addText(tickText, plotX - 8, tick.y - 4.4, tickSize, 550, palette.dim, { align: "right" });
  }
  const tickDays = Array.from(new Set([1, 8, 15, 22, Math.max(1, lastDay)])).filter(
    (day) => day >= 1 && day <= Math.max(1, lastDay),
  );
  for (const day of tickDays) {
    const x = plotX + (lastDay <= 1 ? 0 : ((day - 1) / (lastDay - 1)) * plotWidth);
    addText(String(day), x, plotBottom + 9, 8.3, 550, palette.dim, { align: "center" });
  }

  const chartScene: MonthlyChartScene = {
    plotX,
    plotY,
    plotWidth,
    plotHeight,
    points,
    yTicks,
    baselineY: equityToY(consolidated ? 0 : initialEquity),
    accent: style.accent,
    hasActivity: summary.totalTrades > 0,
  };

  if (summary.totalTrades === 0) {
    addText("Sin operaciones en el mes", plotX + plotWidth / 2, plotY + plotHeight / 2 - 26, 12, 600, palette.mist, {
      align: "center",
    });
  }

  const weeksTopBase = chartTop + chartH + 14;
  addText("DESGLOSE SEMANAL", centerX, weeksTopBase, 9.2, 600, palette.mist, {
    family: "mono",
    tracking: 1.1,
  });
  addText(
    consolidated
      ? "OPERACIONES Y PNL NETO (R) POR SEMANA"
      : "OPERACIONES Y PNL NETO POR SEMANA",
    centerX + centerW,
    weeksTopBase + 0.4,
    8.3,
    500,
    palette.dim,
    {
    align: "right",
    },
  );

  const weeksTop = weeksTopBase + 12 + 8;
  const weeks = monthly?.weeks ?? [];
  const weekGap = 8;
  const weekRowH = Math.max(
    54,
    Math.min(82, Math.floor((colBottom - weeksTop - weekGap * 4) / 5)),
  );
  const maxWeekAbs = weeks.reduce((max, week) => Math.max(max, Math.abs(week.resultR)), 0);
  weeks.forEach((week, index) => {
    const y = weeksTop + index * (weekRowH + weekGap);
    const accent = rowColor(signOfValue(week.resultR));
    addPanel(centerX, y, centerW, weekRowH, 14, palette.rowFill, palette.rowBorder);
    addBar(centerX, y + 13, 3, weekRowH - 26, 1.5, week.trades > 0 ? accent : palette.line);
    addText(week.label, centerX + 18, y + 12, 15.5, 700, week.trades > 0 ? palette.ink : palette.mist);
    addText(week.rangeLabel, centerX + 18, y + 35, 9.3, 550, palette.dim);

    addText("OPERACIONES", centerX + 160, y + 13, 6.9, 600, palette.dim, {
      family: "mono",
      tracking: 0.6,
    });
    addText(
      String(week.trades),
      centerX + 160,
      y + 25,
      21,
      700,
      week.trades > 0 ? palette.ink : palette.dim,
    );
    addText(
      `${week.wins}G · ${week.losses}P · ${week.breakEven}BE`,
      centerX + 160,
      y + 53,
      8.2,
      550,
      palette.dim,
    );

    const rValueX = consolidated ? centerX + centerW - 18 : centerX + 452;
    addText("PNL NETO · R", rValueX, y + 13, 6.9, 600, palette.dim, {
      family: "mono",
      tracking: 0.6,
      align: "right",
    });
    const weekRText = formatReportR(week.resultR);
    const weekRSize = fitTextSize(
      ctx,
      weekRText,
      consolidated ? 180 : 150,
      consolidated ? 22 : 19,
      12,
      700,
      "sans",
      -0.4,
    );
    addText(weekRText, rValueX, y + 25, weekRSize, 700, accent, { tracking: -0.4, align: "right" });
    if (!consolidated) {
      const weekReturnPctText = `(${formatReportSignedPercent(week.returnPct)})`;
      const weekReturnPctSize = fitTextSize(
        ctx,
        weekReturnPctText,
        150,
        9.8,
        8,
        600,
        "sans",
        -0.1,
      );
      addText(weekReturnPctText, rValueX, y + 48, weekReturnPctSize, 600, accent, {
        tracking: -0.1,
        align: "right",
      });

      const usdValueX = centerX + centerW - 18;
      addText("PNL NETO · USD", usdValueX, y + 13, 6.9, 600, palette.dim, {
        family: "mono",
        tracking: 0.6,
        align: "right",
      });
      const weekUsdText = formatReportMoney(week.resultUsd, report.currency);
      const weekUsdSize = fitTextSize(ctx, weekUsdText, 135, 13.6, 9.5, 650, "sans", -0.2);
      addText(weekUsdText, usdValueX, y + 27, weekUsdSize, 650, accent, {
        tracking: -0.2,
        align: "right",
      });
    }

    const barX = centerX + 18;
    const barW = centerW - 36;
    const barY = y + weekRowH - 8;
    addBar(barX, barY, barW, 3.4, 1.7, palette.track);
    if (maxWeekAbs > 0 && week.trades > 0 && Math.abs(week.resultR) > 0) {
      addBar(barX, barY, barW * Math.min(1, Math.abs(week.resultR) / maxWeekAbs), 3.4, 1.7, accent);
    }
  });

  /* ── Columna derecha: activos/sesiones y extremos ───────────────────────── */
  let ry = colTop;
  addText(
    consolidated
      ? "RANKING POR ACTIVO / SESIÓN · R"
      : "RENDIMIENTO POR ACTIVO / SESIÓN",
    rightX,
    ry,
    9.1,
    600,
    palette.mint,
    {
    family: "mono",
    tracking: 1.0,
    },
  );
  addText(
    `${report.breakdown.length} ${report.breakdown.length === 1 ? "grupo" : "grupos"}`,
    rightX + rightW,
    ry + 0.4,
    8.4,
    500,
    palette.dim,
    { align: "right" },
  );

  const assetsTop = ry + 14;
  const extremeCardH = 140;
  const extremesTop = colBottom - extremeCardH;
  const extremesTitleY = extremesTop - 24;
  const assetsBottom = extremesTitleY - 8;
  const assets = report.breakdown;

  if (assets.length > 0) {
    const n = assets.length;
    const cols = n > 32 ? 3 : n > 16 ? 2 : 1;
    const perCol = Math.ceil(n / cols);
    const gapX = cols === 1 ? 0 : cols === 2 ? 8 : 6;
    const colW = (rightW - gapX * (cols - 1)) / cols;
    const listHeight = assetsBottom - assetsTop;
    let gapY = perCol > 12 ? 3 : 5;
    let rowH = Math.floor((listHeight - gapY * (perCol - 1)) / perCol);
    if (rowH > 74) rowH = 74;
    if (rowH < 22) rowH = 22;
    if (perCol > 1) {
      const leftover = listHeight - perCol * rowH;
      gapY = Math.max(gapY, Math.min(12, Math.floor(leftover / (perCol - 1))));
    }
    const comfortable = rowH >= 42;
    const maxAbs = assets.reduce((max, row) => Math.max(max, Math.abs(row.resultR)), 0);
    const rightWidth = cols === 1 ? (comfortable ? 118 : 88) : comfortable ? 74 : 60;
    const rankWidth = cols === 1 ? 24 : 18;
    const leftPad = cols === 1 ? 12 : 8;
    const rightPad = cols === 1 ? 12 : 7;

    assets.forEach((row, index) => {
      const col = Math.floor(index / perCol);
      const rowIndex = index - col * perCol;
      const x = rightX + col * (colW + gapX);
      const y = assetsTop + rowIndex * (rowH + gapY);
      const accent = rowColor(row.sign);
      addPanel(x, y, colW, rowH, comfortable ? 12 : 8, palette.rowFill, palette.rowBorder);

      const labelX = x + leftPad + rankWidth;
      const valueRightX = x + colW - rightPad;
      const labelSize = comfortable
        ? Math.min(13.2, Math.max(10.5, rowH * 0.21))
        : Math.max(8.6, Math.min(11.2, rowH * 0.37));
      const subSize = comfortable ? Math.min(9.2, Math.max(8, rowH * 0.15)) : Math.max(6.9, Math.min(8.3, rowH * 0.26));
      const valueSize = comfortable
        ? Math.min(14, Math.max(10.8, rowH * 0.22))
        : Math.max(8.4, Math.min(10.8, rowH * 0.36));
      const usdSize = comfortable
        ? Math.min(10.8, Math.max(8.6, rowH * 0.17))
        : Math.max(6.9, Math.min(8.8, rowH * 0.27));
      const labelY = comfortable ? y + 8 : y + 3.5;
      const subY = comfortable ? y + 27 : y + 17;
      const valueY = comfortable ? y + 8 : y + 3;
      const usdY = comfortable ? y + 26 : y + 15;

      if (comfortable) {
        addText(String(index + 1).padStart(2, "0"), x + leftPad, y + 12, 8.2, 600, palette.dim, {
          family: "mono",
          tracking: 0.2,
        });
      }
      const labelMax = Math.max(
        40,
        colW - leftPad - rankWidth - rightPad - rightWidth - 6,
      );
      const label = truncateText(ctx, row.label, labelMax, {
        size: labelSize,
        weight: 650,
        color: palette.ink,
      });
      addText(label, labelX, labelY, labelSize, 650, palette.ink);
      const subText = comfortable
        ? `${row.trades} ${row.trades === 1 ? "op" : "ops"} · Win Rate ${formatReportPercent(row.winRatePct)}`
        : `${row.trades} ops · WR ${formatReportPercent(row.winRatePct)}`;
      addText(
        truncateText(ctx, subText, labelMax, { size: subSize, weight: 550, color: palette.dim }),
        labelX,
        subY,
        subSize,
        550,
        palette.dim,
      );

      const rText = formatReportR(row.resultR);
      const fittedR = fitTextSize(ctx, rText, rightWidth, valueSize, 7.4, 700, "sans", -0.2);
      if (consolidated) {
        const centeredY = y + Math.max(5, (rowH - fittedR * 1.08) / 2);
        addText(rText, valueRightX, centeredY, fittedR, 700, accent, {
          tracking: -0.2,
          align: "right",
        });
      } else {
        const usdText = formatReportMoney(row.resultUsd, report.currency);
        const fittedUsd = fitTextSize(ctx, usdText, rightWidth, usdSize, 6.8, 650, "sans", -0.1);
        addText(rText, valueRightX, valueY, fittedR, 700, accent, { tracking: -0.2, align: "right" });
        addText(usdText, valueRightX, usdY, fittedUsd, 650, accent, { tracking: -0.1, align: "right" });
      }

      const barX = x + leftPad;
      const barW = colW - leftPad - rightPad;
      const barH = comfortable ? 4 : 2.8;
      const barY = y + rowH - (comfortable ? 9 : 5);
      addBar(barX, barY, barW, barH, barH / 2, palette.track);
      if (maxAbs > 0 && Math.abs(row.resultR) > 0) {
        addBar(barX, barY, barW * Math.min(1, Math.abs(row.resultR) / maxAbs), barH, barH / 2, accent);
      }
    });
  } else {
    addPanel(rightX, assetsTop, rightW, 142, 16, palette.cardFill, palette.cardBorder);
    addText("Sin activos operados este mes", rightX + rightW / 2, assetsTop + 42, 13.5, 650, palette.mist, {
      align: "center",
    });
    addText("No hay operaciones registradas para este período.", rightX + rightW / 2, assetsTop + 67, 9.5, 500, palette.dim, {
      align: "center",
    });
  }

  addText("EXTREMOS DEL MES", rightX, extremesTitleY, 9.2, 600, palette.mist, {
    family: "mono",
    tracking: 1.0,
  });
  addText("MEJOR / PEOR DÍA Y RACHA", rightX + rightW, extremesTitleY + 0.4, 8.3, 500, palette.dim, {
    align: "right",
  });

  const extremeGap = 8;
  const extremeW = (rightW - extremeGap * 2) / 3;
  const bestDay = monthly?.bestDay ?? null;
  const worstDay = monthly?.worstDay ?? null;
  const bestStreak = monthly?.bestWinStreak ?? null;

  type ExtremeDraft = {
    label: string;
    labelColor: string;
    subtitle: string;
    primary: string;
    primaryColor: string;
    secondary: string;
    secondaryColor: string;
    style: { fill: string; border: string };
  };
  const daySubtitle = (date: string, day: number, trades: number, winRatePct: number | null): string => {
    const weekday = weekdayShortOfIso(date);
    return `${weekday} ${day} ${monthShort} · ${trades} ${trades === 1 ? "op" : "ops"} · WR ${formatReportPercent(winRatePct)}`;
  };
  const streakSubtitle = (startDate: string, endDate: string): string => {
    const startDay = Number(startDate.slice(8, 10));
    const endDay = Number(endDate.slice(8, 10));
    const startMonth = Number(startDate.slice(5, 7));
    const endMonth = Number(endDate.slice(5, 7));
    const startShort = monthShortFromName(MONTH_NAMES_ES[startMonth - 1] ?? "");
    const endShort = monthShortFromName(MONTH_NAMES_ES[endMonth - 1] ?? "");
    if (startDate === endDate) return `${startDay} ${startShort}`;
    if (startMonth === endMonth) return `${startDay}–${endDay} ${endShort}`;
    return `${startDay} ${startShort}–${endDay} ${endShort}`;
  };

  const extremes: ExtremeDraft[] = [
    bestDay
      ? {
          label: "MEJOR DÍA",
          labelColor: rowColor(signOfValue(bestDay.resultR)),
          subtitle: daySubtitle(bestDay.date, bestDay.day, bestDay.trades, bestDay.winRatePct),
          primary: formatReportR(bestDay.resultR),
          primaryColor: rowColor(signOfValue(bestDay.resultR)),
          secondary: consolidated ? "" : formatReportMoney(bestDay.resultUsd, report.currency),
          secondaryColor: palette.mist,
          style: signStyle(signOfValue(bestDay.resultR)),
        }
      : {
          label: "MEJOR DÍA",
          labelColor: palette.dim,
          subtitle: "Sin operaciones",
          primary: "—",
          primaryColor: palette.dim,
          secondary: "",
          secondaryColor: palette.dim,
          style: { fill: palette.cardFill, border: palette.cardBorder },
        },
    worstDay
      ? {
          label: "PEOR DÍA",
          labelColor: rowColor(signOfValue(worstDay.resultR)),
          subtitle: daySubtitle(worstDay.date, worstDay.day, worstDay.trades, worstDay.winRatePct),
          primary: formatReportR(worstDay.resultR),
          primaryColor: rowColor(signOfValue(worstDay.resultR)),
          secondary: consolidated ? "" : formatReportMoney(worstDay.resultUsd, report.currency),
          secondaryColor: palette.mist,
          style: signStyle(signOfValue(worstDay.resultR)),
        }
      : {
          label: "PEOR DÍA",
          labelColor: palette.dim,
          subtitle: "Sin operaciones",
          primary: "—",
          primaryColor: palette.dim,
          secondary: "",
          secondaryColor: palette.dim,
          style: { fill: palette.cardFill, border: palette.cardBorder },
        },
    bestStreak
      ? {
          label: "MEJOR RACHA GANADORA",
          labelColor: palette.gold,
          subtitle: streakSubtitle(bestStreak.startDate, bestStreak.endDate),
          primary: `${bestStreak.length} ${bestStreak.length === 1 ? "trade" : "trades"}`,
          primaryColor: palette.gold,
          secondary: `${formatReportR(bestStreak.resultR)} acumulados`,
          secondaryColor: palette.mist,
          style: { fill: palette.heroFlatFill, border: palette.heroFlatBorder },
        }
      : {
          label: "MEJOR RACHA GANADORA",
          labelColor: palette.dim,
          subtitle: "Sin rachas ganadoras",
          primary: "—",
          primaryColor: palette.dim,
          secondary: "",
          secondaryColor: palette.dim,
          style: { fill: palette.cardFill, border: palette.cardBorder },
        },
  ];

  extremes.forEach((extreme, index) => {
    const x = rightX + index * (extremeW + extremeGap);
    const y = extremesTop;
    addPanel(x, y, extremeW, extremeCardH, 16, extreme.style.fill, extreme.style.border);
    addDot(x + extremeW - 14, y + 16, 2.6, extreme.labelColor);
    addText(extreme.label, x + 12, y + 12, 6.9, 600, extreme.labelColor, {
      family: "mono",
      tracking: 0.55,
    });
    addText(extreme.subtitle, x + 12, y + 27, 8.4, 550, palette.mist);
    const primarySize = fitTextSize(ctx, extreme.primary, extremeW - 24, 23, 11.5, 750, "sans", -0.4);
    addText(extreme.primary, x + 12, y + 48, primarySize, 750, extreme.primaryColor, {
      tracking: -0.4,
    });
    const secondarySize = fitTextSize(ctx, extreme.secondary, extremeW - 24, 10.4, 7.2, 600, "sans");
    addText(extreme.secondary, x + 12, y + 82, secondarySize, 600, extreme.secondaryColor);
  });

  /* Pie global ------------------------------------------------------------- */
  builder.lines.push({
    x1: padX,
    y1: 864,
    x2: width - padX,
    y2: 864,
    color: palette.line,
    width: 1,
  });
  const efficiencyText =
    summary.totalTrades > 0
      ? `${summary.wins} de ${summary.totalTrades} ganados (${formatReportPercent(summary.winRatePct)})`
      : "0 de 0 ganados (—)";
  const balanceText = `Ganado ${formatReportR(summary.grossProfitR)} · Perdido ${formatReportR(-summary.grossLossR)}`;
  addText(`EFICIENCIA · ${efficiencyText}     BALANCE · ${balanceText}`, padX, 874, 9.2, 600, palette.mist);
  const accountMeta = consolidated
    ? `Sistema ${report.systemName ?? report.accountName} · Consolidado · Hora Bogotá (UTC−5)`
    : `Cuenta ${report.accountName} · Hora Bogotá (UTC−5)`;
  const accountMetaSize = fitTextSize(ctx, accountMeta, 430, 9.2, 7.2, 550, "sans");
  addText(accountMeta, width - padX, 874, accountMetaSize, 550, palette.dim, { align: "right" });

  return {
    kind: "monthly",
    period: "monthly",
    width,
    height,
    theme,
    scene: { ...builder, chart: chartScene },
    program,
  };
}

function drawMonthlyBackground(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  style: ReturnType<typeof signStyle>,
): void {
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, width, height);

  const glow = ctx.createRadialGradient(width * 0.84, 0, 0, width * 0.84, 0, width * 0.62);
  glow.addColorStop(0, style.glow);
  glow.addColorStop(0.55, style.glow);
  glow.addColorStop(1, palette.transparent);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, 560);

  const glowSecondary = ctx.createRadialGradient(
    width * 0.08,
    height * 0.76,
    0,
    width * 0.08,
    height * 0.76,
    width * 0.52,
  );
  glowSecondary.addColorStop(0, palette.glowSecondary);
  glowSecondary.addColorStop(1, palette.transparent);
  ctx.fillStyle = glowSecondary;
  ctx.fillRect(0, 0, width, height);

  const glowMint = ctx.createRadialGradient(
    width * 0.98,
    height * 0.95,
    0,
    width * 0.98,
    height * 0.95,
    width * 0.38,
  );
  glowMint.addColorStop(0, palette.glowSecondary);
  glowMint.addColorStop(1, palette.transparent);
  ctx.fillStyle = glowMint;
  ctx.fillRect(0, 0, width, height);
}

function drawMonthlyChart(ctx: CanvasRenderingContext2D, chart: MonthlyChartScene): void {
  const { plotX, plotY, plotWidth, plotHeight, points, yTicks, accent } = chart;

  ctx.save();
  ctx.strokeStyle = palette.line;
  ctx.lineWidth = 1;
  for (const tick of yTicks) {
    ctx.beginPath();
    ctx.moveTo(plotX, tick.y + 0.5);
    ctx.lineTo(plotX + plotWidth, tick.y + 0.5);
    ctx.stroke();
  }
  // Línea base: equity al iniciar el mes.
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = palette.lineStrong;
  ctx.beginPath();
  ctx.moveTo(plotX, chart.baselineY + 0.5);
  ctx.lineTo(plotX + plotWidth, chart.baselineY + 0.5);
  ctx.stroke();
  ctx.restore();

  if (points.length === 0) return;
  const first = points[0];
  const last = points[points.length - 1];

  ctx.save();
  const gradient = ctx.createLinearGradient(0, plotY, 0, plotY + plotHeight);
  gradient.addColorStop(0, colorWithAlpha(accent, 0.32));
  gradient.addColorStop(0.62, colorWithAlpha(accent, 0.11));
  gradient.addColorStop(1, colorWithAlpha(accent, 0.012));
  ctx.beginPath();
  ctx.moveTo(first.x, plotY + plotHeight);
  ctx.lineTo(first.x, first.y);
  for (let index = 1; index < points.length; index += 1) ctx.lineTo(points[index].x, points[index].y);
  ctx.lineTo(last.x, plotY + plotHeight);
  ctx.closePath();
  ctx.fillStyle = gradient;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(first.x, first.y);
  for (let index = 1; index < points.length; index += 1) ctx.lineTo(points[index].x, points[index].y);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();

  // Halo del último punto y luego todos los puntos diarios.
  ctx.beginPath();
  ctx.arc(last.x, last.y, 6.4, 0, Math.PI * 2);
  ctx.fillStyle = colorWithAlpha(accent, 0.16);
  ctx.fill();
  for (const point of points) {
    const radius = point.trades > 0 ? 3.1 : 1.5;
    ctx.beginPath();
    ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = point.trades > 0 ? accent : colorWithAlpha(accent, 0.42);
    ctx.fill();
    if (point.trades > 0) {
      ctx.strokeStyle = palette.background;
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawMonthlyInfographic(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  layout: MonthlyInfographicLayout,
  options: ReportInfographicRenderOptions,
): void {
  const { pixelRatio } = options;
  const width = layout.width;
  const height = layout.height;
  const style = signStyle(report.sign);

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  drawMonthlyBackground(ctx, width, height, style);

  for (const line of layout.scene.lines) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(line.x1, line.y1 + 0.5);
    ctx.lineTo(line.x2, line.y2 + 0.5);
    ctx.strokeStyle = line.color;
    ctx.lineWidth = line.width;
    if (line.dash) ctx.setLineDash(line.dash);
    ctx.stroke();
    ctx.restore();
  }

  drawBrandLockup(ctx, 40, 26, 26, 20);

  for (const panel of layout.scene.panels) {
    drawPanel(ctx, panel.x, panel.y, panel.width, panel.height, panel.radius, panel.fill, panel.border, panel.lineWidth ?? 1);
  }

  if (layout.scene.chart) drawMonthlyChart(ctx, layout.scene.chart);

  for (const bar of layout.scene.bars) {
    drawFill(ctx, bar.x, bar.y, bar.width, bar.height, bar.radius, bar.color);
  }
  for (const dot of layout.scene.dots) {
    ctx.beginPath();
    ctx.arc(dot.cx, dot.cy, dot.r, 0, Math.PI * 2);
    ctx.fillStyle = dot.color;
    ctx.fill();
  }
  for (const text of layout.scene.texts) {
    drawTrackedText(
      ctx,
      text.text,
      text.x,
      text.y,
      {
        size: text.size,
        weight: text.weight,
        family: text.family,
        color: text.color,
        tracking: text.tracking,
      },
      text.align ?? "left",
    );
  }
  if (layout.program) drawProgramScene(ctx, layout.program);
}

/* ========================================================================== */
/*  API pública: medir, pintar, canvas, fuentes y descarga                    */
/* ========================================================================== */

/** Dimensiones base (1×) según el período del informe. */
export function reportInfographicBaseSize(period: PerformanceReportPeriod): {
  width: number;
  height: number;
} {
  if (period === "monthly") {
    return { width: REPORT_INFOGRAPHIC_MONTHLY_WIDTH, height: REPORT_INFOGRAPHIC_MONTHLY_HEIGHT };
  }
  return { width: REPORT_INFOGRAPHIC_WIDTH, height: REPORT_INFOGRAPHIC_MIN_HEIGHT };
}

/**
 * Calcula todos los puntos de la composición. Se usa tanto para reservar el
 * canvas como para pintar, de modo que la altura descargada coincide siempre
 * con el contenido real (incluidas listas largas).
 */
export function computeReportInfographicLayout(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  options: { displayMode: PerformanceReportDisplayMode; cop?: CopConversion | null; theme?: ReportTheme },
): ReportInfographicLayout {
  activatePalette(options.theme);
  if (report.period === "monthly") return computeMonthlyLayout(ctx, report, options);
  return computePortraitLayout(ctx, report, options);
}

/** Única fuente de verdad de la altura: útil también para reservar el canvas. */
export function measurePerformanceReportInfographic(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  cop?: CopConversion | null,
  theme?: ReportTheme,
): ReportInfographicLayout {
  return computeReportInfographicLayout(ctx, report, { displayMode, cop, theme });
}

/** Pinta la infografía completa. El canvas debe medir width×ratio por height×ratio. */
export function drawPerformanceReportInfographic(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  options: ReportInfographicRenderOptions,
): ReportInfographicLayout {
  activatePalette(options.theme);
  if (report.period === "monthly") {
    const layout = computeMonthlyLayout(ctx, report, options);
    drawMonthlyInfographic(ctx, report, layout, options);
    return layout;
  }
  const layout = computePortraitLayout(ctx, report, options);
  drawPortraitInfographic(ctx, report, layout, options);
  return layout;
}

/**
 * Alias descriptivo del renderizador para consumidores y pruebas que llaman
 * «render» al hecho de medir y pintar sobre un contexto Canvas 2D.
 */
export function renderPerformanceInfographic(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  options: ReportInfographicRenderOptions,
): ReportInfographicLayout {
  return drawPerformanceReportInfographic(ctx, report, options);
}

/** Carga explícita de las dos fuentes variables antes de medir o exportar. */
export async function ensureReportFonts(): Promise<void> {
  if (typeof document === "undefined" || !("fonts" in document)) return;

  const samples = [
    '500 12px "Manrope Variable"',
    '600 14px "Manrope Variable"',
    '700 24px "Manrope Variable"',
    '750 48px "Manrope Variable"',
    '600 10px "JetBrains Mono Variable"',
  ];
  await Promise.all(
    samples.map((font) =>
      document.fonts.load(font, "Racha 0123456789 áéíóúñ (%) +−$ → ·").catch(() => []),
    ),
  );
  await document.fonts.ready.catch(() => undefined);
}

/** Devuelve el mayor ratio de exportación permitido para una altura lógica. */
export function chooseReportExportPixelRatio(logicalHeight: number): number {
  const height = Math.max(1, logicalHeight);
  if (height * DEFAULT_EXPORT_PIXEL_RATIO <= MAX_EXPORT_CANVAS_HEIGHT) {
    return DEFAULT_EXPORT_PIXEL_RATIO;
  }
  if (height * 2 <= MAX_EXPORT_CANVAS_HEIGHT) return 2;
  return Math.max(1, Math.floor(MAX_EXPORT_CANVAS_HEIGHT / height));
}

/** Ratio efectivo: respeta 1×/2×/3× y el límite de altura del canvas. */
export function resolveReportExportPixelRatio(
  logicalHeight: number,
  requestedRatio?: number,
): number {
  const allowed = chooseReportExportPixelRatio(logicalHeight);
  if (requestedRatio === undefined || !Number.isFinite(requestedRatio)) return allowed;
  const requested = Math.min(
    REPORT_MAX_EXPORT_PIXEL_RATIO,
    Math.max(1, Math.round(requestedRatio)),
  );
  return Math.min(requested, allowed);
}

/** Crea un canvas fuera de pantalla a la resolución solicitada. */
export function renderPerformanceReportToCanvas(
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  pixelRatio: number,
  cop?: CopConversion | null,
  theme?: ReportTheme,
): { canvas: HTMLCanvasElement; layout: ReportInfographicLayout } {
  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) throw new Error("Canvas 2D no está disponible en este navegador.");

  const measured = computeReportInfographicLayout(measureCtx, report, {
    displayMode,
    cop,
    theme,
  });
  const ratio = Math.max(1, pixelRatio);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(measured.width * ratio);
  canvas.height = Math.round(measured.height * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D no está disponible en este navegador.");

  const layout = drawPerformanceReportInfographic(ctx, report, {
    displayMode,
    pixelRatio: ratio,
    cop,
    theme,
  });
  return { canvas, layout };
}

export type ReportPngDownload = {
  filename: string;
  width: number;
  height: number;
  pixelRatio: number;
  bytes: number;
};

/**
 * Genera el PNG en memoria, lo descarga con un nombre descriptivo y devuelve
 * las dimensiones reales para el aviso de éxito. Sin peticiones de red.
 */
export async function downloadPerformanceReportPng(
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  cop?: CopConversion | null,
  theme?: ReportTheme,
  requestedPixelRatio?: number,
): Promise<ReportPngDownload> {
  await ensureReportFonts();

  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) throw new Error("Canvas 2D no está disponible en este navegador.");
  const logical = computeReportInfographicLayout(measureCtx, report, {
    displayMode,
    cop,
    theme,
  });
  const pixelRatio = resolveReportExportPixelRatio(logical.height, requestedPixelRatio);
  const { canvas } = renderPerformanceReportToCanvas(
    report,
    displayMode,
    pixelRatio,
    cop,
    theme,
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error("El navegador no pudo codificar la infografía en PNG."));
      },
      "image/png",
    );
  });

  const filename = buildPerformanceReportFilenameForReport(report);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);

  return {
    filename,
    width: canvas.width,
    height: canvas.height,
    pixelRatio,
    bytes: blob.size,
  };
}
