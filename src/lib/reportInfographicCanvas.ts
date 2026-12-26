import palette from "./reportPalette.json";
import {
  formatCop,
  formatCopEquivalent,
  resolveCopConversion,
  type CopConversion,
} from "./currencyCop";
import {
  buildPerformanceReportFilename,
  formatReportMoney,
  formatReportMoneyAmount,
  formatReportPercent,
  formatReportR,
  type PerformanceReport,
  type PerformanceReportDisplayMode,
  type PerformanceReportRow,
  type PerformanceReportSign,
} from "./performanceReport";

/**
 * Renderizador nativo de la infografía de /informes.
 *
 * Todo se dibuja con primitivas de Canvas 2D (texto, degradados y formas): no
 * hay imágenes remotas, SVG externos ni captura del DOM. Así la exportación no
 * puede fallar por CORS ni por hojas de estilo, y las fuentes se cargan de
 * forma explícita antes de pintar. El diseño lógico mide 400 px de ancho y la
 * exportación usa 3× (o 2× en informes extraordinariamente altos).
 */

export const REPORT_INFOGRAPHIC_WIDTH = 400;
export const REPORT_INFOGRAPHIC_MIN_HEIGHT = 720;
export const REPORT_INFOGRAPHIC_HORIZONTAL_PADDING = 22;
const CONTENT_WIDTH = REPORT_INFOGRAPHIC_WIDTH - REPORT_INFOGRAPHIC_HORIZONTAL_PADDING * 2;
const MAX_EXPORT_CANVAS_HEIGHT = 16_000;
const DEFAULT_EXPORT_PIXEL_RATIO = 3;

const SANS_FONT = '"Manrope Variable", "Manrope", ui-sans-serif, system-ui, sans-serif';
const MONO_FONT = '"JetBrains Mono Variable", "JetBrains Mono", ui-monospace, monospace';
const DATE_LINE_HEIGHT = 17;
const KPI_HEIGHT = 82;
const KPI_GAP = 7;
const ROW_GAP = 6;
const SINGLE_ROW_HEIGHT = 50;
const BOTH_ROW_HEIGHT = 62;
const EMPTY_ROW_HEIGHT = 66;
const FOOTER_PILL_HEIGHT = 37;
const FOOTER_PILL_GAP = 5;
const FOOTER_BRAND_HEIGHT = 24;
const AXI_HERO_ROW_HEIGHT = 18;
const AXI_HERO_COP_EXTRA = 12;
const AXI_NOTE_LINE_HEIGHT = 11.5;
const AXI_FOOTER_BADGE_TOP_OFFSET = 10;
const AXI_FOOTER_GRID_TOP_OFFSET = 26;
const AXI_FOOTER_ROW_HEIGHT = 26;
const AXI_FOOTER_COP_EXTRA = 11;
const AXI_FOOTER_NOTE_LINE_HEIGHT = 10.5;
const AXI_FOOTER_BOTTOM_PADDING = 10;
const TRM_NOTE_LINE_HEIGHT = 10;
const AXI_HERO_LOSS_NOTE =
  "Las pérdidas solo afectan tu cuenta base. El Profit Share solo aplica sobre ganancias netas positivas.";
const AXI_FOOTER_LOSS_NOTE =
  "Pérdidas solo en tu cuenta base · Profit Share no aplica sobre resultados negativos";

type FontFamily = "sans" | "mono";

type TextStyle = {
  size: number;
  weight: number;
  family?: FontFamily;
  color?: string;
  tracking?: number;
};

type SignStyle = {
  accent: string;
  glow: string;
  fill: string;
  border: string;
};

type KpiScene = {
  label: string;
  value: string;
  sub: string;
  valueSize: number;
  subSize: number;
  subColor: string;
};

export type AxiSceneTone = "ink" | "mint" | "coral" | "mist";

export type AxiSceneRow = {
  label: string;
  value: string;
  tone: AxiSceneTone;
  /** Equivalente en COP debajo del importe USD cuando la conversión está activa. */
  copValue?: string;
};

export type AxiHeroLayout = {
  dividerY: number;
  badgeY: number;
  badgeSize: number;
  rowsTop: number;
  rowHeight: number;
  /** Top absoluto de cada fila (las filas con COP son más altas). */
  rowTops: number[];
  rows: AxiSceneRow[];
  noteY: number | null;
  noteLines: string[];
};

export type AxiFooterLayout = {
  top: number;
  height: number;
  rowHeight: number;
  badgeSize: number;
  rows: AxiSceneRow[];
  noteLines: string[];
};

export type ReportInfographicRowLayout = {
  top: number;
  height: number;
  row: PerformanceReportRow;
};

export type ReportInfographicLayout = {
  width: number;
  height: number;
  topRowTop: number;
  titleY: number;
  titleFontSize: number;
  dateText: string;
  dateLines: string[];
  dateY: number;
  dateFontSize: number;
  metaTop: number;
  metaHeight: number;
  accountLines: string[];
  heroTop: number;
  heroHeight: number;
  heroEyebrowY: number;
  heroMainTop: number;
  heroMainSize: number;
  heroSecondaryTop: number | null;
  heroSecondarySize: number | null;
  /** Línea «≈ $… COP» debajo del resultado neto (solo en USD o Ambos). */
  heroCopTop: number | null;
  heroCopSize: number | null;
  heroAssetsLabelY: number;
  heroAssetsY: number;
  heroAssetLines: string[];
  heroAssetLineHeight: number;
  kpiTop: number;
  kpiWidth: number;
  kpiItems: KpiScene[];
  sectionTitleY: number;
  rows: ReportInfographicRowLayout[];
  emptyTop: number;
  emptyHeight: number;
  footerTop: number;
  efficiencyPillTop: number;
  balancePillTop: number;
  footerBrandTop: number;
  trmNoteLines: string[];
  trmNoteTop: number | null;
  /** Proyección Axi Select dentro de la tarjeta principal (hero). */
  axiHero: AxiHeroLayout | null;
  /** Resumen Prop Firm en etapa Fondeada dentro del hero; null si no aplica. */
  propFirmHero: AxiHeroLayout | null;
  /** Bloque Axi Select del pie; null si la cuenta no es del programa. */
  axiFooter: AxiFooterLayout | null;
};

export type ReportInfographicRenderOptions = {
  displayMode: PerformanceReportDisplayMode;
  pixelRatio: number;
  /** Preferencia de conversión a COP; ausente/null = sin equivalentes. */
  cop?: CopConversion | null;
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
  let size = startSize;
  while (size > minSize) {
    setText(ctx, { size, weight, family, tracking });
    if (ctx.measureText(text).width <= maxWidth) break;
    size = Math.max(minSize, size - 0.5);
  }
  setText(ctx, { size, weight, family, tracking });
  return size;
}

function truncateText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  style: TextStyle,
): string {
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

  const lines: string[] = [];
  let current = words[0];
  for (let index = 1; index < words.length; index += 1) {
    const candidate = `${current} ${words[index]}`;
    if (measureWithStyle(ctx, candidate, style) <= maxWidth) {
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
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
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

function signStyle(sign: PerformanceReportSign): SignStyle {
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

function signOfValue(value: number): PerformanceReportSign {
  if (Math.abs(value) <= 1e-9) return "flat";
  return value > 0 ? "positive" : "negative";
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
): void {
  setText(ctx, style);
  ctx.textAlign = align;
  ctx.fillText(text, x, y);
  ctx.textAlign = "left";
}

/* ========================================================================== */
/*  Escena / medición                                                         */
/* ========================================================================== */

/**
 * Calcula todos los puntos de la composición. Se usa tanto para reservar el
 * canvas como para pintar, de modo que la altura descargada coincide siempre
 * con el contenido real (incluida una lista diaria larga).
 */
export function computeReportInfographicLayout(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  options: { displayMode: PerformanceReportDisplayMode; cop?: CopConversion | null },
): ReportInfographicLayout {
  const { displayMode } = options;
  const cop = resolveCopConversion(options.cop, report.currency);
  const summary = report.summary;
  const axi = report.axiSelect;
  const axiHeroRows: AxiSceneRow[] = axi
    ? [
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
          copValue: cop
            ? formatCopEquivalent(axi.gananciaNetaRetirable, cop.trm)
            : undefined,
        },
      ]
    : [];
  const axiFooterRows: AxiSceneRow[] = axi
    ? [
        {
          label: "PNL CUENTA BASE",
          value: formatReportMoney(axi.basePnlUsd, report.currency),
          tone: axiToneForValue(axi.basePnlUsd),
        },
        {
          label: "CAPITAL DE ASIGNACIÓN",
          value: formatReportMoneyAmount(axi.capitalAsignacion, report.currency),
          tone: "ink",
        },
        {
          label: "PNL DE ASIGNACIÓN",
          value: formatReportMoney(axi.pnlAsignacion, report.currency),
          tone: axiToneForValue(axi.pnlAsignacion),
        },
        {
          label: "GANANCIA NETA RETIRABLE",
          value: formatReportMoney(axi.gananciaNetaRetirable, report.currency),
          tone: axi.gananciaNetaRetirable > 0 ? "mint" : "ink",
          copValue: cop
            ? formatCopEquivalent(axi.gananciaNetaRetirable, cop.trm)
            : undefined,
        },
      ]
    : [];
  const propFirm = report.propFirm;
  const propFirmPayoutLabel = propFirm
    ? propFirm.payoutFrequency === "monthly"
      ? "Mensual"
      : propFirm.payoutFrequency === "ondemand"
        ? "A demanda"
        : "Quincenal"
    : "";
  const propFirmHeroRows: AxiSceneRow[] = propFirm
    ? [
        {
          label: "GANANCIA NETA RETIRABLE (PROFIT SPLIT)",
          value: formatReportMoney(propFirm.netWithdrawableUsd, report.currency),
          tone: propFirm.netWithdrawableUsd > 0 ? "mint" : "ink",
          copValue: cop
            ? formatCopEquivalent(propFirm.netWithdrawableUsd, cop.trm)
            : undefined,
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
      ]
    : [];
  const trmNoteLines = cop
    ? wrapText(
        ctx,
        `TRM aplicada: ${formatCop(cop.trm)} por USD · conversión referencial`,
        CONTENT_WIDTH,
        { size: 7.8, weight: 550, color: palette.mist },
      )
    : [];
  let cursor = 22;

  /* Cabecera --------------------------------------------------------------- */
  const topRowTop = cursor;
  cursor += 24 + 17;

  const titleY = cursor;
  const titleFontSize = fitTextSize(ctx, report.title, CONTENT_WIDTH, 29, 23, 700, "sans", -0.9);
  cursor += titleFontSize * 1.16 + 6;

  const dateText = `${report.periodLabel} · Hora Bogotá (UTC−5)`;
  const dateFontSize = 12.3;
  const dateStyle: TextStyle = { size: dateFontSize, weight: 500, color: palette.mist };
  const dateLines = wrapText(ctx, dateText, CONTENT_WIDTH, dateStyle);
  const dateY = cursor;
  cursor += dateLines.length * DATE_LINE_HEIGHT + 11;

  const accountStyle: TextStyle = { size: 10.2, weight: 650, color: palette.ink };
  const wrappedAccount = wrapText(ctx, report.accountName, 208, accountStyle);
  const accountLines = wrappedAccount.slice(0, 3);
  if (wrappedAccount.length > 3) {
    accountLines[2] = truncateText(ctx, wrappedAccount.slice(2).join(" "), 208, accountStyle);
  }
  const metaTop = cursor;
  const metaHeight = 42 + (accountLines.length - 1) * 13;
  cursor += metaHeight + 16;

  /* Hero ------------------------------------------------------------------ */
  const heroTop = cursor;
  const heroInnerX = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING + 18;
  const heroInnerWidth = CONTENT_WIDTH - 36;
  let heroY = heroTop + 15;

  const heroEyebrowY = heroY;
  heroY += 11 + 5;

  const heroMainTop = heroY;
  let heroMainSize: number;
  let heroSecondaryTop: number | null = null;
  let heroSecondarySize: number | null = null;
  let heroCopTop: number | null = null;
  let heroCopSize: number | null = null;

  if (displayMode === "BOTH") {
    heroMainSize = fitTextSize(
      ctx,
      formatReportR(summary.totalR),
      heroInnerWidth,
      48,
      31,
      750,
      "sans",
      -1.3,
    );
    heroY += heroMainSize * 1.04 + 2;
    heroSecondaryTop = heroY;

    const secondaryText = formatReportMoney(summary.totalUsd, report.currency);
    heroSecondarySize = fitTextSize(
      ctx,
      secondaryText,
      heroInnerWidth,
      25,
      17,
      650,
      "sans",
      -0.35,
    );
    heroY += heroSecondarySize * 1.14;
  } else {
    const primaryText =
      displayMode === "R"
        ? formatReportR(summary.totalR)
        : formatReportMoney(summary.totalUsd, report.currency);
    heroMainSize = fitTextSize(ctx, primaryText, heroInnerWidth, 60, 36, 750, "sans", -1.8);
    heroY += heroMainSize * 1.04;
  }

  if (cop && (displayMode === "USD" || displayMode === "BOTH")) {
    heroY += 5;
    heroCopTop = heroY;
    heroCopSize = fitTextSize(
      ctx,
      formatCopEquivalent(summary.totalUsd, cop.trm),
      heroInnerWidth,
      14,
      10.5,
      650,
      "sans",
      -0.15,
    );
    heroY += heroCopSize * 1.2;
  }

  heroY += 12;
  const heroAssetsLabelY = heroY;
  heroY += 10 + 5;

  const assetText =
    report.operatedAssets.length > 0
      ? report.operatedAssets.join(" · ")
      : "Sin activos operados";
  const heroAssetLineHeight = 14;
  const heroAssetLines = wrapText(ctx, assetText, heroInnerWidth, {
    size: 10.2,
    weight: 600,
    color: palette.ink,
  });
  const heroAssetsY = heroY;
  const heroAssetsBottom = heroY + heroAssetLines.length * heroAssetLineHeight;
  let axiHero: AxiHeroLayout | null = null;
  let propFirmHero: AxiHeroLayout | null = null;
  const measureHeroRows = (rows: AxiSceneRow[], rowsTop: number) => {
    const rowTops: number[] = [];
    let bottom = rowsTop;
    for (const row of rows) {
      rowTops.push(bottom);
      bottom += AXI_HERO_ROW_HEIGHT + (row.copValue ? AXI_HERO_COP_EXTRA : 0);
    }
    return { rowTops, bottom };
  };
  if (axi) {
    const dividerY = heroAssetsBottom + 5;
    const badgeY = dividerY + 11;
    const badgeSize = fitTextSize(
      ctx,
      axi.badgeLabel,
      heroInnerWidth,
      8,
      6.4,
      600,
      "mono",
      0.45,
    );
    const rowsTop = badgeY + 10 + 7;
    const measuredRows = measureHeroRows(axiHeroRows, rowsTop);
    let noteY: number | null = null;
    let noteLines: string[] = [];
    let bottom = measuredRows.bottom;
    if (axi.esNegativo) {
      noteY = bottom + 4;
      noteLines = wrapText(ctx, AXI_HERO_LOSS_NOTE, heroInnerWidth, {
        size: 8.2,
        weight: 550,
        color: palette.mist,
      });
      bottom = noteY + noteLines.length * AXI_NOTE_LINE_HEIGHT;
    }
    heroY = bottom + 15;
    axiHero = {
      dividerY,
      badgeY,
      badgeSize,
      rowsTop,
      rowHeight: AXI_HERO_ROW_HEIGHT,
      rowTops: measuredRows.rowTops,
      rows: axiHeroRows,
      noteY,
      noteLines,
    };
  } else if (propFirm) {
    const dividerY = heroAssetsBottom + 5;
    const badgeY = dividerY + 11;
    const badgeSize = fitTextSize(
      ctx,
      propFirm.badgeLabel,
      heroInnerWidth,
      8,
      6.4,
      600,
      "mono",
      0.45,
    );
    const rowsTop = badgeY + 10 + 7;
    const measuredRows = measureHeroRows(propFirmHeroRows, rowsTop);
    const bottom = measuredRows.bottom;
    heroY = bottom + 15;
    propFirmHero = {
      dividerY,
      badgeY,
      badgeSize,
      rowsTop,
      rowHeight: AXI_HERO_ROW_HEIGHT,
      rowTops: measuredRows.rowTops,
      rows: propFirmHeroRows,
      noteY: null,
      noteLines: [],
    };
  } else {
    heroY = heroAssetsBottom + 15;
  }
  const heroHeight = heroY - heroTop;
  cursor = heroTop + heroHeight + 14;

  const axiFooterNoteLines =
    axi && axi.esNegativo
      ? wrapText(ctx, AXI_FOOTER_LOSS_NOTE, CONTENT_WIDTH - 28, {
          size: 7.5,
          weight: 550,
          color: palette.mist,
        })
      : [];
  const axiFooterRowHeight =
    AXI_FOOTER_ROW_HEIGHT +
    (axiFooterRows.some((row) => Boolean(row.copValue)) ? AXI_FOOTER_COP_EXTRA : 0);
  const axiFooterDraft: Omit<AxiFooterLayout, "top"> | null = axi
    ? {
        height:
          AXI_FOOTER_GRID_TOP_OFFSET +
          axiFooterRowHeight * 2 +
          (axiFooterNoteLines.length > 0
            ? 4 + axiFooterNoteLines.length * AXI_FOOTER_NOTE_LINE_HEIGHT
            : 0) +
          AXI_FOOTER_BOTTOM_PADDING,
        rowHeight: axiFooterRowHeight,
        badgeSize: fitTextSize(
          ctx,
          axi.badgeLabel,
          CONTENT_WIDTH - 28,
          7.6,
          6.4,
          600,
          "mono",
          0.45,
        ),
        rows: axiFooterRows,
        noteLines: axiFooterNoteLines,
      }
    : null;

  /* KPI ------------------------------------------------------------------- */
  const kpiTop = cursor;
  const kpiWidth = (CONTENT_WIDTH - KPI_GAP * 3) / 4;
  const kpiInnerWidth = kpiWidth - 18;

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
      valueStart: 21,
      subColor: palette.mist,
    },
    {
      label: "GANADOS",
      value: String(summary.wins),
      sub: formatReportR(summary.grossProfitR),
      valueStart: 21,
      subColor: summary.wins > 0 ? palette.mint : palette.dim,
    },
    {
      label: "PERDIDOS",
      value: String(summary.losses),
      sub: formatReportR(-summary.grossLossR),
      valueStart: 21,
      subColor: summary.losses > 0 ? palette.coral : palette.dim,
    },
    {
      label: "WIN RATE",
      value: summary.winRateLabel,
      sub: summary.proportionLabel,
      valueStart: 17.5,
      subColor: palette.dim,
    },
  ];
  const kpiItems: KpiScene[] = kpiRaw.map((item) => ({
    label: item.label,
    value: item.value,
    sub: item.sub,
    valueSize: fitTextSize(ctx, item.value, kpiInnerWidth, item.valueStart, 11.5, 700, "sans", -0.45),
    subSize: fitTextSize(ctx, item.sub, kpiInnerWidth, 8.6, 6.8, 600, "sans"),
    subColor: item.subColor,
  }));
  cursor += KPI_HEIGHT + 21;

  /* Desglose -------------------------------------------------------------- */
  const sectionTitleY = cursor;
  cursor += 12 + 9;

  const rowHeight = displayMode === "BOTH" ? BOTH_ROW_HEIGHT : SINGLE_ROW_HEIGHT;
  const rows: ReportInfographicRowLayout[] = [];
  for (let index = 0; index < report.breakdown.length; index += 1) {
    rows.push({
      top: cursor,
      height: rowHeight,
      row: report.breakdown[index],
    });
    cursor += rowHeight;
    if (index < report.breakdown.length - 1) cursor += ROW_GAP;
  }

  if (rows.length > 0) {
    cursor += 17;
  } else {
    const emptyTop = cursor;
    cursor += EMPTY_ROW_HEIGHT + 17;
    return finishLayout({
      topRowTop,
      titleY,
      titleFontSize,
      dateText,
      dateLines,
      dateY,
      dateFontSize,
      metaTop,
      metaHeight,
      accountLines,
      heroTop,
      heroHeight,
      heroEyebrowY,
      heroMainTop,
      heroMainSize,
      heroSecondaryTop,
      heroSecondarySize,
      heroCopTop,
      heroCopSize,
      heroAssetsLabelY,
      heroAssetsY,
      heroAssetLines,
      heroAssetLineHeight,
      kpiTop,
      kpiWidth,
      kpiItems,
      sectionTitleY,
      rows,
      emptyTop,
      emptyHeight: EMPTY_ROW_HEIGHT,
      axiHero,
      propFirmHero,
      axiFooter: axiFooterDraft,
      trmNoteLines,
      contentBottom: cursor,
    });
  }

  return finishLayout({
    topRowTop,
    titleY,
    titleFontSize,
    dateText,
    dateLines,
    dateY,
    dateFontSize,
    metaTop,
    metaHeight,
    accountLines,
    heroTop,
    heroHeight,
    heroEyebrowY,
    heroMainTop,
    heroMainSize,
    heroSecondaryTop,
    heroSecondarySize,
    heroCopTop,
    heroCopSize,
    heroAssetsLabelY,
    heroAssetsY,
    heroAssetLines,
    heroAssetLineHeight,
    kpiTop,
    kpiWidth,
    kpiItems,
    sectionTitleY,
    rows,
    emptyTop: cursor,
    emptyHeight: 0,
    axiHero,
    propFirmHero,
    axiFooter: axiFooterDraft,
    trmNoteLines,
    contentBottom: cursor,
  });
}

type ReportInfographicLayoutDraft = Omit<
  ReportInfographicLayout,
  | "width"
  | "height"
  | "footerTop"
  | "efficiencyPillTop"
  | "balancePillTop"
  | "footerBrandTop"
  | "trmNoteTop"
  | "axiFooter"
> & {
  contentBottom: number;
  axiFooter: Omit<AxiFooterLayout, "top"> | null;
};

function finishLayout(
  partial: ReportInfographicLayoutDraft,
): ReportInfographicLayout {
  const footerBaseHeight =
    FOOTER_PILL_HEIGHT * 2 +
    FOOTER_PILL_GAP +
    14 +
    FOOTER_BRAND_HEIGHT +
    (partial.trmNoteLines.length > 0
      ? partial.trmNoteLines.length * TRM_NOTE_LINE_HEIGHT + 7
      : 0);
  const axiFooterExtraHeight = partial.axiFooter
    ? partial.axiFooter.height + FOOTER_PILL_GAP
    : 0;
  const footerHeight = footerBaseHeight + axiFooterExtraHeight;
  const height = Math.max(
    REPORT_INFOGRAPHIC_MIN_HEIGHT,
    partial.contentBottom + footerHeight + 20,
  );
  const footerTop = Math.max(partial.contentBottom, height - 20 - footerHeight);
  const axiFooter = partial.axiFooter
    ? { ...partial.axiFooter, top: footerTop }
    : null;
  const efficiencyPillTop = footerTop + axiFooterExtraHeight;
  const balancePillTop = efficiencyPillTop + FOOTER_PILL_HEIGHT + FOOTER_PILL_GAP;
  const footerBrandTop = balancePillTop + FOOTER_PILL_HEIGHT + 14;
  const trmNoteTop =
    partial.trmNoteLines.length > 0 ? footerBrandTop + FOOTER_BRAND_HEIGHT + 7 : null;

  const { contentBottom: _contentBottom, axiFooter: _axiFooter, ...rest } = partial;
  void _contentBottom;
  void _axiFooter;

  return {
    width: REPORT_INFOGRAPHIC_WIDTH,
    height,
    ...rest,
    axiFooter,
    footerTop,
    efficiencyPillTop,
    balancePillTop,
    footerBrandTop,
    trmNoteTop,
  };
}

/** Única fuente de verdad de la altura: útil también para reservar el canvas. */
export function measurePerformanceReportInfographic(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  cop?: CopConversion | null,
): ReportInfographicLayout {
  return computeReportInfographicLayout(ctx, report, { displayMode, cop });
}

/* ========================================================================== */
/*  Pintura                                                                   */
/* ========================================================================== */

/** Bloque de programa (Axi Select o Prop Firm) dentro del hero. */
function drawProgramHero(
  ctx: CanvasRenderingContext2D,
  scene: AxiHeroLayout,
  badgeLabel: string,
  innerX: number,
  innerWidth: number,
): void {
  ctx.save();
  ctx.strokeStyle = palette.cardBorderStrong;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, scene.dividerY + 0.5);
  ctx.lineTo(innerX + innerWidth, scene.dividerY + 0.5);
  ctx.stroke();
  ctx.restore();

  drawTrackedText(ctx, badgeLabel, innerX, scene.badgeY, {
    size: scene.badgeSize,
    weight: 600,
    family: "mono",
    color: palette.mint,
    tracking: 0.45,
  });

  scene.rows.forEach((row, index) => {
    const y = scene.rowTops[index] ?? scene.rowsTop + index * scene.rowHeight;
    drawTrackedText(ctx, row.label, innerX, y + 2.4, {
      size: 6.85,
      weight: 600,
      family: "mono",
      color: palette.dim,
      tracking: 0.4,
    });
    const valueSize = fitTextSize(
      ctx,
      row.value,
      innerWidth * 0.46,
      10.7,
      7.4,
      700,
      "sans",
      -0.25,
    );
    drawTrackedText(
      ctx,
      row.value,
      innerX + innerWidth,
      y,
      {
        size: valueSize,
        weight: 700,
        color: axiToneColor(row.tone),
        tracking: -0.25,
      },
      "right",
    );
    if (row.copValue) {
      const copSize = fitTextSize(
        ctx,
        row.copValue,
        innerWidth * 0.58,
        8.5,
        6.3,
        650,
        "sans",
        -0.1,
      );
      drawTrackedText(
        ctx,
        row.copValue,
        innerX + innerWidth,
        y + 12.4,
        {
          size: copSize,
          weight: 650,
          color: palette.mist,
          tracking: -0.1,
        },
        "right",
      );
    }
  });

  if (scene.noteY !== null) {
    scene.noteLines.forEach((line, index) => {
      drawTrackedText(
        ctx,
        line,
        innerX,
        scene.noteY! + index * AXI_NOTE_LINE_HEIGHT,
        { size: 8.2, weight: 550, color: palette.mist },
      );
    });
  }
}

/** Pinta la infografía completa. El canvas debe medir width×ratio por height×ratio. */
export function drawPerformanceReportInfographic(
  ctx: CanvasRenderingContext2D,
  report: PerformanceReport,
  options: ReportInfographicRenderOptions,
): ReportInfographicLayout {
  const { displayMode, pixelRatio } = options;
  const cop = resolveCopConversion(options.cop, report.currency);
  const layout = computeReportInfographicLayout(ctx, report, {
    displayMode,
    cop: options.cop,
  });
  const width = layout.width;
  const height = layout.height;
  const summary = report.summary;
  // En modo USD el color y el brillo siguen al importe mostrado; con interés
  // compuesto puede existir una diferencia mínima respecto al signo en R.
  const style = signStyle(displayMode === "USD" ? signOfValue(summary.totalUsd) : report.sign);

  ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";

  /* Fondo abisal + brillo radial según el resultado ----------------------- */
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

  /* Cabecera -------------------------------------------------------------- */
  drawBrandLockup(ctx, REPORT_INFOGRAPHIC_HORIZONTAL_PADDING, layout.topRowTop, 24, 19);

  const labelStyle: TextStyle = {
    size: 8.5,
    weight: 600,
    family: "mono",
    color: palette.mint,
    tracking: 0.8,
  };
  setText(ctx, labelStyle);
  const labelWidth = ctx.measureText(report.reportLabel).width;
  const labelPillWidth = labelWidth + 18;
  const labelPillX = width - REPORT_INFOGRAPHIC_HORIZONTAL_PADDING - labelPillWidth;
  drawPanel(
    ctx,
    labelPillX,
    layout.topRowTop,
    labelPillWidth,
    24,
    12,
    palette.pillFill,
    palette.cardBorderStrong,
  );
  drawTrackedText(ctx, report.reportLabel, labelPillX + 9, layout.topRowTop + 7, labelStyle);

  drawTrackedText(ctx, report.title, REPORT_INFOGRAPHIC_HORIZONTAL_PADDING, layout.titleY, {
    size: layout.titleFontSize,
    weight: 700,
    color: palette.ink,
    tracking: -0.9,
  });

  layout.dateLines.forEach((line, index) => {
    drawTrackedText(
      ctx,
      line,
      REPORT_INFOGRAPHIC_HORIZONTAL_PADDING,
      layout.dateY + index * DATE_LINE_HEIGHT,
      { size: layout.dateFontSize, weight: 500, color: palette.mist },
    );
  });

  const metaX = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING;
  drawPanel(ctx, metaX, layout.metaTop, CONTENT_WIDTH, layout.metaHeight, 12, palette.cardFill, palette.cardBorder);
  drawTrackedText(ctx, "CUENTA", metaX + 12, layout.metaTop + 7, {
    size: 7.2,
    weight: 600,
    family: "mono",
    color: palette.dim,
    tracking: 0.7,
  });
  layout.accountLines.forEach((line, index) => {
    drawTrackedText(ctx, line, metaX + 12, layout.metaTop + 20 + index * 13, {
      size: 10.2,
      weight: 650,
      color: palette.ink,
    });
  });

  const operationsCount = `${summary.totalTrades} ${summary.totalTrades === 1 ? "operación" : "operaciones"}`;
  drawTrackedText(ctx, "OPERACIONES", metaX + CONTENT_WIDTH - 12, layout.metaTop + 7, {
    size: 7.2,
    weight: 600,
    family: "mono",
    color: palette.dim,
    tracking: 0.7,
  }, "right");
  drawTrackedText(ctx, operationsCount, metaX + CONTENT_WIDTH - 12, layout.metaTop + 20, {
    size: 10.2,
    weight: 650,
    color: palette.ink,
  }, "right");

  /* Hero ------------------------------------------------------------------ */
  const heroX = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING;
  drawPanel(ctx, heroX, layout.heroTop, CONTENT_WIDTH, layout.heroHeight, 20, style.fill, style.border, 1.1);

  const heroInnerX = heroX + 18;
  const heroInnerWidth = CONTENT_WIDTH - 36;
  drawTrackedText(
    ctx,
    report.axiSelect ? "PNL DE LA CUENTA BASE · PERÍODO" : "RESULTADO NETO DEL PERÍODO",
    heroInnerX,
    layout.heroEyebrowY,
    {
      size: 8.4,
      weight: 600,
      family: "mono",
      color: palette.mist,
      tracking: 0.75,
    },
  );

  if (displayMode === "BOTH" && layout.heroSecondaryTop !== null && layout.heroSecondarySize !== null) {
    drawTrackedText(ctx, formatReportR(summary.totalR), heroInnerX, layout.heroMainTop, {
      size: layout.heroMainSize,
      weight: 750,
      color: style.accent,
      tracking: -1.3,
    });
    drawTrackedText(
      ctx,
      formatReportMoney(summary.totalUsd, report.currency),
      heroInnerX,
      layout.heroSecondaryTop,
      { size: layout.heroSecondarySize, weight: 650, color: palette.ink, tracking: -0.35 },
    );
  } else {
    const primaryText =
      displayMode === "R"
        ? formatReportR(summary.totalR)
        : formatReportMoney(summary.totalUsd, report.currency);
    drawTrackedText(ctx, primaryText, heroInnerX, layout.heroMainTop, {
      size: layout.heroMainSize,
      weight: 750,
      color: style.accent,
      tracking: displayMode === "R" ? -1.8 : -1.1,
    });
  }

  if (
    cop &&
    layout.heroCopTop !== null &&
    layout.heroCopSize !== null
  ) {
    drawTrackedText(
      ctx,
      formatCopEquivalent(summary.totalUsd, cop.trm),
      heroInnerX,
      layout.heroCopTop,
      {
        size: layout.heroCopSize,
        weight: 650,
        color: palette.mist,
        tracking: -0.15,
      },
    );
  }

  drawTrackedText(ctx, "ACTIVOS OPERADOS", heroInnerX, layout.heroAssetsLabelY, {
    size: 7.4,
    weight: 600,
    family: "mono",
    color: palette.dim,
    tracking: 0.7,
  });
  layout.heroAssetLines.forEach((line, index) => {
    drawTrackedText(
      ctx,
      line,
      heroInnerX,
      layout.heroAssetsY + index * layout.heroAssetLineHeight,
      { size: 10.2, weight: 600, color: palette.ink },
    );
  });

  if (layout.axiHero && report.axiSelect) {
    drawProgramHero(
      ctx,
      layout.axiHero,
      report.axiSelect.badgeLabel,
      heroInnerX,
      heroInnerWidth,
    );
  }
  if (layout.propFirmHero && report.propFirm) {
    drawProgramHero(
      ctx,
      layout.propFirmHero,
      report.propFirm.badgeLabel,
      heroInnerX,
      heroInnerWidth,
    );
  }

  /* KPI ------------------------------------------------------------------- */
  layout.kpiItems.forEach((item, index) => {
    const x = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING + index * (layout.kpiWidth + KPI_GAP);
    const y = layout.kpiTop;
    drawPanel(ctx, x, y, layout.kpiWidth, KPI_HEIGHT, 14, palette.cardFill, palette.cardBorder);
    const innerX = x + 9;

    drawTrackedText(ctx, item.label, innerX, y + 10, {
      size: 7.5,
      weight: 600,
      family: "mono",
      color: palette.dim,
      tracking: 0.5,
    });
    drawTrackedText(ctx, item.value, innerX, y + 25, {
      size: item.valueSize,
      weight: 700,
      color: palette.ink,
      tracking: -0.45,
    });
    drawTrackedText(ctx, item.sub, innerX, y + 57, {
      size: item.subSize,
      weight: 600,
      color: item.subColor,
    });
  });

  /* Desglose -------------------------------------------------------------- */
  drawTrackedText(
    ctx,
    "DESGLOSE OPERATIVO",
    REPORT_INFOGRAPHIC_HORIZONTAL_PADDING,
    layout.sectionTitleY,
    { size: 8.6, weight: 600, family: "mono", color: palette.mist, tracking: 0.9 },
  );
  drawTrackedText(
    ctx,
    report.breakdownLabel,
    width - REPORT_INFOGRAPHIC_HORIZONTAL_PADDING,
    layout.sectionTitleY + 0.3,
    { size: 8.5, weight: 500, color: palette.dim },
    "right",
  );

  if (layout.rows.length === 0) {
    drawPanel(
      ctx,
      REPORT_INFOGRAPHIC_HORIZONTAL_PADDING,
      layout.emptyTop,
      CONTENT_WIDTH,
      layout.emptyHeight,
      16,
      palette.cardFill,
      palette.cardBorder,
    );
    drawTrackedText(
      ctx,
      "Sin operaciones registradas",
      width / 2,
      layout.emptyTop + 17,
      { size: 11.5, weight: 650, color: palette.mist },
      "center",
    );
    drawTrackedText(
      ctx,
      "No hay actividad para este período.",
      width / 2,
      layout.emptyTop + 37,
      { size: 8.8, weight: 500, color: palette.dim },
      "center",
    );
  } else {
    const basisForRow = (row: PerformanceReportRow): number =>
      displayMode === "USD" ? row.resultUsd : row.resultR;
    const maxAbs = layout.rows.reduce(
      (max, entry) => Math.max(max, Math.abs(basisForRow(entry.row))),
      0,
    );

    layout.rows.forEach(({ top, height, row }) => {
      const x = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING;
      const innerX = x + 11;
      const innerWidth = CONTENT_WIDTH - 22;
      const rightWidth = displayMode === "BOTH" ? 103 : 91;
      const leftWidth = innerWidth - rightWidth - 8;
      const displayedSign =
        displayMode === "USD" ? signOfValue(row.resultUsd) : row.sign;
      const accent = rowColor(displayedSign);

      drawPanel(ctx, x, top, CONTENT_WIDTH, height, 12, palette.rowFill, palette.rowBorder);
      const title = truncateText(ctx, row.label, leftWidth, {
        size: 10.7,
        weight: 650,
        color: palette.ink,
      });
      drawTrackedText(ctx, title, innerX, top + 9, {
        size: 10.7,
        weight: 650,
        color: palette.ink,
      });
      drawTrackedText(
        ctx,
        row.detailLabel,
        innerX,
        top + 24,
        { size: 8.4, weight: 550, color: report.period === "daily" ? accent : palette.dim },
      );

      const rightX = x + CONTENT_WIDTH - 11;
      if (displayMode === "BOTH") {
        const rText = formatReportR(row.resultR);
        const usdText = formatReportMoney(row.resultUsd, report.currency);
        const rSize = fitTextSize(ctx, rText, rightWidth, 10.8, 8.7, 700, "sans", -0.2);
        const usdSize = fitTextSize(ctx, usdText, rightWidth, 9.6, 8, 650, "sans", -0.1);
        drawTrackedText(ctx, rText, rightX, top + 8, {
          size: rSize,
          weight: 700,
          color: accent,
          tracking: -0.2,
        }, "right");
        drawTrackedText(ctx, usdText, rightX, top + 23, {
          size: usdSize,
          weight: 650,
          color: accent,
          tracking: -0.1,
        }, "right");
      } else {
        const valueText =
          displayMode === "R"
            ? formatReportR(row.resultR)
            : formatReportMoney(row.resultUsd, report.currency);
        const valueSize = fitTextSize(ctx, valueText, rightWidth, 11.8, 9, 700, "sans", -0.25);
        drawTrackedText(ctx, valueText, rightX, top + 11, {
          size: valueSize,
          weight: 700,
          color: accent,
          tracking: -0.25,
        }, "right");
      }

      const trackX = innerX;
      const trackY = top + height - 12;
      drawFill(ctx, trackX, trackY, innerWidth, 4, 2, palette.track);
      if (maxAbs > 0) {
        const ratio = Math.min(1, Math.abs(basisForRow(row)) / maxAbs);
        if (ratio > 0) drawFill(ctx, trackX, trackY, innerWidth * ratio, 4, 2, accent);
      }
    });
  }

  /* Pie ------------------------------------------------------------------- */
  if (layout.axiFooter && report.axiSelect) {
    const axiFooter = layout.axiFooter;
    const axiFooterX = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING;
    const axiFooterTop = axiFooter.top;
    drawPanel(
      ctx,
      axiFooterX,
      axiFooterTop,
      CONTENT_WIDTH,
      axiFooter.height,
      18,
      palette.pillFill,
      palette.cardBorder,
    );
    const axiInnerX = axiFooterX + 14;
    const axiInnerWidth = CONTENT_WIDTH - 28;
    drawTrackedText(
      ctx,
      report.axiSelect.badgeLabel,
      axiInnerX,
      axiFooterTop + AXI_FOOTER_BADGE_TOP_OFFSET,
      {
        size: axiFooter.badgeSize,
        weight: 600,
        family: "mono",
        color: palette.mint,
        tracking: 0.45,
      },
    );
    const gridTop = axiFooterTop + AXI_FOOTER_GRID_TOP_OFFSET;
    const columnGap = 16;
    const cellWidth = (axiInnerWidth - columnGap) / 2;
    axiFooter.rows.forEach((row, index) => {
      const column = index % 2;
      const rowIndex = Math.floor(index / 2);
      const cellX = axiInnerX + column * (cellWidth + columnGap);
      const cellY = gridTop + rowIndex * axiFooter.rowHeight;
      drawTrackedText(ctx, row.label, cellX, cellY, {
        size: 6.8,
        weight: 600,
        family: "mono",
        color: palette.dim,
        tracking: 0.45,
      });
      const valueSize = fitTextSize(
        ctx,
        row.value,
        cellWidth,
        10.3,
        7.2,
        700,
        "sans",
        -0.2,
      );
      drawTrackedText(ctx, row.value, cellX, cellY + 11, {
        size: valueSize,
        weight: 700,
        color: axiToneColor(row.tone),
        tracking: -0.2,
      });
      if (row.copValue) {
        const copSize = fitTextSize(ctx, row.copValue, cellWidth, 8.3, 6.1, 600);
        drawTrackedText(ctx, row.copValue, cellX, cellY + 23, {
          size: copSize,
          weight: 600,
          color: palette.mist,
          tracking: -0.1,
        });
      }
    });
    if (axiFooter.noteLines.length > 0) {
      const noteTop = gridTop + axiFooter.rowHeight * 2 + 4;
      axiFooter.noteLines.forEach((line, index) => {
        drawTrackedText(
          ctx,
          line,
          axiInnerX,
          noteTop + index * AXI_FOOTER_NOTE_LINE_HEIGHT,
          { size: 7.5, weight: 550, color: palette.mist },
        );
      });
    }
  }

  const efficiencyText =
    summary.totalTrades > 0
      ? `${summary.wins} de ${summary.totalTrades} ganados (${formatReportPercent(summary.winRatePct)})`
      : "0 de 0 ganados (—)";
  const balanceText = `Ganado ${formatReportR(summary.grossProfitR)}  |  Perdido ${formatReportR(-summary.grossLossR)}`;

  const drawSummaryPill = (
    top: number,
    label: string,
    value: string,
    maxValueWidth: number,
  ): void => {
    drawPanel(
      ctx,
      REPORT_INFOGRAPHIC_HORIZONTAL_PADDING,
      top,
      CONTENT_WIDTH,
      FOOTER_PILL_HEIGHT,
      18.5,
      palette.pillFill,
      palette.cardBorder,
    );
    const labelX = REPORT_INFOGRAPHIC_HORIZONTAL_PADDING + 14;
    const valueX = labelX + 65;
    drawTrackedText(ctx, label, labelX, top + 13, {
      size: 7.2,
      weight: 600,
      family: "mono",
      color: palette.dim,
      tracking: 0.65,
    });
    const valueSize = fitTextSize(ctx, value, maxValueWidth, 9.35, 7.2, 600);
    drawTrackedText(ctx, value, valueX, top + 12.5, {
      size: valueSize,
      weight: 600,
      color: palette.ink,
    });
  };

  const summaryValueWidth =
    CONTENT_WIDTH - 14 - 65 - 14;
  drawSummaryPill(layout.efficiencyPillTop, "EFICIENCIA", efficiencyText, summaryValueWidth);
  drawSummaryPill(layout.balancePillTop, "BALANCE", balanceText, summaryValueWidth);

  drawBrandLockup(ctx, REPORT_INFOGRAPHIC_HORIZONTAL_PADDING, layout.footerBrandTop, 21, 15.5);

  const statusColor =
    report.status === "current"
      ? palette.mint
      : report.status === "future"
        ? palette.gold
        : palette.mist;
  const statusStyle: TextStyle = { size: 8.5, weight: 650, color: statusColor };
  setText(ctx, statusStyle);
  const statusWidth = ctx.measureText(report.statusLabel).width;
  const statusPillWidth = statusWidth + 30;
  const statusPillX = width - REPORT_INFOGRAPHIC_HORIZONTAL_PADDING - statusPillWidth;
  drawPanel(
    ctx,
    statusPillX,
    layout.footerBrandTop,
    statusPillWidth,
    24,
    12,
    palette.pillFill,
    palette.cardBorder,
  );
  ctx.beginPath();
  ctx.arc(statusPillX + 12, layout.footerBrandTop + 12, 2.6, 0, Math.PI * 2);
  ctx.fillStyle = statusColor;
  ctx.fill();
  drawTrackedText(ctx, report.statusLabel, statusPillX + 19, layout.footerBrandTop + 7, statusStyle);

  if (layout.trmNoteTop !== null) {
    layout.trmNoteLines.forEach((line, index) => {
      drawTrackedText(
        ctx,
        line,
        REPORT_INFOGRAPHIC_HORIZONTAL_PADDING,
        layout.trmNoteTop! + index * TRM_NOTE_LINE_HEIGHT,
        { size: 7.8, weight: 550, color: palette.mist },
      );
    });
  }

  return layout;
}

/* ========================================================================== */
/*  Canvas, fuentes y descarga                                                */
/* ========================================================================== */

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
      document.fonts.load(font, "Racha 0123456789 áéíóúñ (%) +−$").catch(() => []),
    ),
  );
  await document.fonts.ready.catch(() => undefined);
}

/** 3× para informes normales; 2× si la lista es tan larga que 3× excede el canvas. */
export function chooseReportExportPixelRatio(logicalHeight: number): number {
  const height = Math.max(1, logicalHeight);
  if (height * DEFAULT_EXPORT_PIXEL_RATIO <= MAX_EXPORT_CANVAS_HEIGHT) {
    return DEFAULT_EXPORT_PIXEL_RATIO;
  }
  if (height * 2 <= MAX_EXPORT_CANVAS_HEIGHT) return 2;
  return Math.max(1, Math.floor(MAX_EXPORT_CANVAS_HEIGHT / height));
}

/** Crea un canvas fuera de pantalla a la resolución solicitada. */
export function renderPerformanceReportToCanvas(
  report: PerformanceReport,
  displayMode: PerformanceReportDisplayMode,
  pixelRatio: number,
  cop?: CopConversion | null,
): { canvas: HTMLCanvasElement; layout: ReportInfographicLayout } {
  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) throw new Error("Canvas 2D no está disponible en este navegador.");

  const measured = computeReportInfographicLayout(measureCtx, report, {
    displayMode,
    cop,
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
): Promise<ReportPngDownload> {
  await ensureReportFonts();

  const measureCanvas = document.createElement("canvas");
  const measureCtx = measureCanvas.getContext("2d");
  if (!measureCtx) throw new Error("Canvas 2D no está disponible en este navegador.");
  const logical = computeReportInfographicLayout(measureCtx, report, {
    displayMode,
    cop,
  });
  const pixelRatio = chooseReportExportPixelRatio(logical.height);
  const { canvas } = renderPerformanceReportToCanvas(report, displayMode, pixelRatio, cop);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (result) => {
        if (result) resolve(result);
        else reject(new Error("El navegador no pudo codificar la infografía en PNG."));
      },
      "image/png",
    );
  });

  const filename = buildPerformanceReportFilename(report.period, report.anchorDate);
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
