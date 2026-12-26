"use client";

import {
  ArrowDownRight,
  Check,
  Info,
  Landmark,
  Layers,
  LoaderCircle,
  Pencil,
  Percent,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  TriangleAlert,
  WalletCards,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AxiSelectBadge } from "@/components/axi/AxiSelectBadge";
import { PropFirmBadge } from "@/components/prop-firm/PropFirmBadge";
import {
  PropFirmAccountFieldsSection,
  type PropFirmAccountFormErrors,
  type PropFirmAccountFormValues,
} from "@/components/portfolios/PropFirmAccountFieldsSection";
import { useWorkspace } from "@/components/providers/WorkspaceProvider";
import { PageHeader } from "@/components/ui/PageHeader";
import { useModalDialog } from "@/components/ui/useModalDialog";
import {
  AXI_SELECT_CUSTOM_PHASE,
  AXI_SELECT_PHASES,
  axiSelectBadgeLabel,
  axiSelectExample,
  findAxiSelectPhasePreset,
  resolveAxiSelectSettings,
} from "@/lib/axiSelect";
import { DEMO_PORTFOLIO_NAME, DEMO_TRADE_COUNT, isDemoPortfolio } from "@/lib/demo/demoPortfolio";
import {
  PROP_FIRM_ACCOUNT_DEFAULTS,
  findPropFirmAccountPreset,
  normalizePropFirmAccountFields,
  propFirmBadgeLabel,
  propFirmStageOptions,
  reconcilePropFirmStage,
  resolvePropFirmAccountSettings,
  type PropFirmAccountFields,
  type PropFirmAccountPhaseCount,
  type PropFirmAccountPresetId,
  type PropFirmAccountStage,
} from "@/lib/propFirmAccount";
import {
  cn,
  formatCurrency,
  formatDateLong,
  formatDateWithYear,
  formatPercent,
  formatRR,
} from "@/lib/format";
import {
  rulePairKey,
  systemAssetKey,
  systemAssetMap,
} from "@/lib/portfolio/selection";
import {
  formatAssetSessionLabel,
  sessionOffsetLabel,
  shouldShowSessionLabel,
} from "@/lib/portfolio/session";
import { getBogotaDateTime, isValidIsoDate } from "@/lib/tradingAnalytics";
import type {
  Portfolio,
  PortfolioRule,
  System,
  SystemAsset,
} from "@/types/trading";

type AccountKind = "estandar" | "axi" | "prop";

type PortfolioFormState = PropFirmAccountFormValues & {
  nombre: string;
  capital_base: string;
  riesgo_pct: string;
  interes_compuesto: "si" | "no";
  moneda: string;
  max_daily_dd_pct: string;
  max_total_dd_pct: string;
  tipo_dd_total: "estatico" | "trailing";
  /** Cadena vacía = sin corte (todo el historial). */
  fecha_inicio: string;
  tipo_cuenta: AccountKind;
  axi_fase: string;
  axi_multiplicador: string;
  /** Porcentaje editable: 50 = 50 %. Se guarda como fracción 0.5. */
  axi_profit_share_pct: string;
  selectedPairKeys: string[];
};

type BaseFormErrors = Partial<
  Record<
    | "nombre"
    | "capital_base"
    | "riesgo_pct"
    | "moneda"
    | "max_daily_dd_pct"
    | "max_total_dd_pct"
    | "fecha_inicio"
    | "axi_multiplicador"
    | "axi_profit_share_pct"
    | "form",
    string
  >
>;

type FormErrors = BaseFormErrors & PropFirmAccountFormErrors;

type ModalState =
  | { mode: "create" }
  | { mode: "edit"; portfolio: Portfolio }
  | { mode: "delete"; portfolio: Portfolio }
  | null;

function parseDecimal(value: string): number {
  return Number(value.trim().replace(",", "."));
}

function percentInputFromFraction(fraction: number): string {
  const pct = fraction * 100;
  return String(Number(pct.toFixed(3)));
}

function propFormFromFields(fields: PropFirmAccountFields): PropFirmAccountFormValues {
  return {
    prop_fases: String(fields.prop_fases),
    prop_fase_actual: String(fields.prop_fase_actual),
    prop_objetivo_f1_pct: String(fields.prop_objetivo_f1_pct),
    prop_objetivo_f2_pct: String(fields.prop_objetivo_f2_pct),
    prop_dias_minimos: String(fields.prop_dias_minimos),
    prop_dd_diario_pct: String(fields.prop_dd_diario_pct),
    prop_dd_total_pct: String(fields.prop_dd_total_pct),
    prop_dd_tipo: fields.prop_dd_tipo,
    prop_profit_split_pct: percentInputFromFraction(fields.prop_profit_split),
    prop_frecuencia_pago: fields.prop_frecuencia_pago,
    prop_fee_monto: String(fields.prop_fee_monto),
    prop_riesgo_evaluacion_pct:
      fields.prop_riesgo_evaluacion_pct === null
        ? ""
        : String(fields.prop_riesgo_evaluacion_pct),
    prop_riesgo_fondeada_pct:
      fields.prop_riesgo_fondeada_pct === null
        ? ""
        : String(fields.prop_riesgo_fondeada_pct),
    prop_fecha_inicio_etapa: fields.prop_fecha_inicio_etapa ?? "",
  };
}

function emptyForm(
  systems: readonly System[],
  systemAssets: readonly SystemAsset[],
): PortfolioFormState {
  const activeSystems = new Set(
    systems.filter((system) => system.activo).map((system) => system.id),
  );
  return {
    nombre: "",
    capital_base: "1000",
    riesgo_pct: "1",
    interes_compuesto: "si",
    moneda: "USD",
    max_daily_dd_pct: "",
    max_total_dd_pct: "",
    tipo_dd_total: "estatico",
    fecha_inicio: "",
    tipo_cuenta: "estandar",
    axi_fase: AXI_SELECT_CUSTOM_PHASE,
    axi_multiplicador: "1",
    axi_profit_share_pct: "100",
    ...propFormFromFields(PROP_FIRM_ACCOUNT_DEFAULTS),
    selectedPairKeys: systemAssets
      .filter((configured) => activeSystems.has(configured.system_id))
      .map(systemAssetKey),
  };
}

function formFromPortfolio(
  portfolio: Portfolio,
  rules: readonly PortfolioRule[],
  systemAssets: readonly SystemAsset[],
): PortfolioFormState {
  const validKeys = new Set(
    systemAssets.map(systemAssetKey),
  );
  return {
    nombre: portfolio.nombre,
    capital_base: String(portfolio.capital_base),
    riesgo_pct: percentInputFromFraction(portfolio.riesgo_por_operacion),
    interes_compuesto: portfolio.interes_compuesto ? "si" : "no",
    moneda: portfolio.moneda,
    max_daily_dd_pct:
      portfolio.max_daily_dd_pct === null ? "" : String(portfolio.max_daily_dd_pct),
    max_total_dd_pct:
      portfolio.max_total_dd_pct === null ? "" : String(portfolio.max_total_dd_pct),
    tipo_dd_total: portfolio.tipo_dd_total === "trailing" ? "trailing" : "estatico",
    fecha_inicio: portfolio.fecha_inicio ?? "",
    tipo_cuenta: portfolio.es_prop_firm
      ? "prop"
      : portfolio.es_axi_select
        ? "axi"
        : "estandar",
    axi_fase: findAxiSelectPhasePreset(portfolio.axi_fase)?.id ?? AXI_SELECT_CUSTOM_PHASE,
    axi_multiplicador: String(portfolio.axi_multiplicador ?? 1),
    axi_profit_share_pct: percentInputFromFraction(portfolio.axi_profit_share ?? 1),
    ...propFormFromFields(normalizePropFirmAccountFields(portfolio)),
    selectedPairKeys: rules
      .filter((rule) => rule.portfolio_id === portfolio.id)
      .map(rulePairKey)
      .filter((key) => validKeys.has(key)),
  };
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="mt-1.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-coral">
      <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

const ACCOUNT_TYPE_OPTIONS = [
  {
    value: "estandar",
    title: "Estándar / Personal",
    description: "Capital, riesgo y DD libres.",
    icon: WalletCards,
    tone: "border-mint/20 bg-mint/[0.06] text-mint",
  },
  {
    value: "axi",
    title: "Axi Select",
    description: "Proyección a cuenta de asignación.",
    icon: Sparkles,
    tone: "border-sky/20 bg-sky/[0.06] text-sky",
  },
  {
    value: "prop",
    title: "Cuenta de Fondeo",
    description: "Prop Firm CFD: fases, DD, split y fee.",
    icon: Landmark,
    tone: "border-gold/25 bg-gold/[0.07] text-gold",
  },
] as const;

/**
 * Gestión completa de cuentas: alta, edición, borrado y demo. Cada cuenta
 * define capital, riesgo y drawdown, y elige sus pares (Sistema R:R + Activo)
 * dentro de la matriz de la Bitácora Maestra. Una cuenta nunca duplica trades.
 */
export function PortfoliosManager() {
  const {
    portfolios,
    systems,
    systemAssets,
    rules,
    activePortfolioId,
    createPortfolio,
    createDemoPortfolio,
    updatePortfolio,
    deletePortfolio,
  } = useWorkspace();

  const configuredByPair = systemAssetMap(systemAssets);
  const sortedSystems = [...systems].sort(
    (a, b) =>
      Number(a.rr_objetivo) - Number(b.rr_objetivo) ||
      a.created_at.localeCompare(b.created_at) ||
      a.id.localeCompare(b.id),
  );

  const [modal, setModal] = useState<ModalState>(null);
  const [form, setForm] = useState<PortfolioFormState>(() =>
    emptyForm(systems, systemAssets),
  );
  const [errors, setErrors] = useState<FormErrors>({});
  const [isSaving, setIsSaving] = useState(false);
  const [isSeedingDemo, setIsSeedingDemo] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [demoError, setDemoError] = useState<string | null>(null);
  const dialogRef = useModalDialog(modal !== null);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 5200);
    return () => window.clearTimeout(timer);
  }, [notice]);

  function openCreate() {
    setForm(emptyForm(systems, systemAssets));
    setErrors({});
    setNotice(null);
    setDemoError(null);
    setModal({ mode: "create" });
  }

  function openEdit(portfolio: Portfolio) {
    setForm(formFromPortfolio(portfolio, rules, systemAssets));
    setErrors({});
    setNotice(null);
    setDemoError(null);
    setModal({ mode: "edit", portfolio });
  }

  function openDelete(portfolio: Portfolio) {
    setForm(emptyForm(systems, systemAssets));
    setErrors({});
    setNotice(null);
    setDemoError(null);
    setModal({ mode: "delete", portfolio });
  }

  function closeModal() {
    if (isSaving) return;
    setModal(null);
  }

  function updateField<K extends keyof PortfolioFormState>(
    field: K,
    value: PortfolioFormState[K],
  ) {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => {
      const key = field as keyof FormErrors;
      if (!current[key] && !current.form) return current;
      const next = { ...current };
      delete next[key];
      delete next.form;
      return next;
    });
  }

  function clearErrorFields(fields: Array<keyof FormErrors>) {
    setErrors((current) => {
      const hasAny = fields.some((field) => current[field] !== undefined);
      if (!hasAny && !current.form) return current;
      const next = { ...current };
      for (const field of fields) delete next[field];
      delete next.form;
      return next;
    });
  }

  function selectAccountType(kind: AccountKind) {
    setForm((current) => {
      if (kind !== "prop" || current.tipo_cuenta === "prop") {
        return { ...current, tipo_cuenta: kind };
      }
      // Al pasar una cuenta existente a Prop Firm, sus límites genéricos (si
      // los tenía) sirven como punto de partida editable del bloque.
      const hasDaily = Boolean(current.max_daily_dd_pct.trim());
      const hasTotal = Boolean(current.max_total_dd_pct.trim());
      return {
        ...current,
        tipo_cuenta: kind,
        prop_dd_diario_pct: hasDaily
          ? current.max_daily_dd_pct
          : current.prop_dd_diario_pct,
        prop_dd_total_pct: hasTotal
          ? current.max_total_dd_pct
          : current.prop_dd_total_pct,
        prop_dd_tipo:
          hasDaily || hasTotal
            ? current.tipo_dd_total === "trailing"
              ? "trailing"
              : "static"
            : current.prop_dd_tipo,
      };
    });
    setErrors({});
  }

  function updatePropFirmField(
    field: keyof PropFirmAccountFormValues,
    value: string,
  ) {
    setForm((current) => {
      const next: PortfolioFormState = { ...current, [field]: value };
      const today = getBogotaDateTime(new Date()).date;
      if (field === "prop_fases") {
        const fases = (value === "0" ? 0 : value === "1" ? 1 : 2) as PropFirmAccountPhaseCount;
        next.prop_fase_actual = String(
          reconcilePropFirmStage(
            fases,
            Number(current.prop_fase_actual) as PropFirmAccountStage,
          ),
        );
      }
      // Cambiar de etapa abre un ciclo nuevo: el punto de partida pasa a hoy.
      if (
        field === "prop_fase_actual" &&
        value !== current.prop_fase_actual &&
        current.tipo_cuenta === "prop"
      ) {
        next.prop_fecha_inicio_etapa = today;
      } else if (
        (field === "prop_fases" || field === "prop_fase_actual") &&
        next.prop_fase_actual !== current.prop_fase_actual &&
        current.tipo_cuenta === "prop"
      ) {
        next.prop_fecha_inicio_etapa = today;
      }
      if (field === "prop_dd_diario_pct") next.max_daily_dd_pct = value;
      if (field === "prop_dd_total_pct") next.max_total_dd_pct = value;
      if (field === "prop_dd_tipo") {
        next.tipo_dd_total = value === "trailing" ? "trailing" : "estatico";
      }
      return next;
    });
    if (field === "prop_fases") {
      clearErrorFields([field, "prop_fase_actual"]);
    } else {
      clearErrorFields([field]);
    }
  }

  function applyPropFirmAccountPreset(presetId: PropFirmAccountPresetId) {
    const preset = findPropFirmAccountPreset(presetId);
    if (!preset) return;
    setForm((current) => {
      const merged: PropFirmAccountFields = {
        ...normalizePropFirmAccountFields(current),
        ...preset.values,
      };
      const presetForm = propFormFromFields(merged);
      // Un preset que cambia la etapa también abre el ciclo desde hoy.
      if (presetForm.prop_fase_actual !== current.prop_fase_actual) {
        presetForm.prop_fecha_inicio_etapa = getBogotaDateTime(new Date()).date;
      } else {
        presetForm.prop_fecha_inicio_etapa = current.prop_fecha_inicio_etapa;
      }
      return {
        ...current,
        ...presetForm,
        max_daily_dd_pct: String(preset.values.prop_dd_diario_pct),
        max_total_dd_pct: String(preset.values.prop_dd_total_pct),
        tipo_dd_total: preset.values.prop_dd_tipo === "trailing" ? "trailing" : "estatico",
      };
    });
    setErrors({});
  }

  function selectAxiPhase(phaseId: string) {
    const preset = AXI_SELECT_PHASES.find((candidate) => candidate.id === phaseId) ?? null;
    setForm((current) =>
      preset
        ? {
            ...current,
            axi_fase: preset.id,
            axi_multiplicador: String(preset.multiplicador),
            axi_profit_share_pct: String(Number((preset.profitShare * 100).toFixed(2))),
          }
        : { ...current, axi_fase: AXI_SELECT_CUSTOM_PHASE },
    );
    clearErrorFields(["axi_multiplicador", "axi_profit_share_pct"]);
  }

  function updateAxiNumberField(
    field: "axi_multiplicador" | "axi_profit_share_pct",
    value: string,
  ) {
    setForm((current) => ({
      ...current,
      [field]: value,
      // Cualquier ajuste manual deja de coincidir con la fase elegida.
      axi_fase: AXI_SELECT_CUSTOM_PHASE,
    }));
    clearErrorFields([field]);
  }

  function togglePair(key: string) {
    setForm((current) => {
      const has = current.selectedPairKeys.includes(key);
      return {
        ...current,
        selectedPairKeys: has
          ? current.selectedPairKeys.filter((item) => item !== key)
          : [...current.selectedPairKeys, key],
      };
    });
    setErrors((current) => {
      if (!current.form) return current;
      const next = { ...current };
      delete next.form;
      return next;
    });
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!modal || modal.mode === "delete" || isSaving) return;

    const nextErrors: FormErrors = {};
    const cleanName = form.nombre.trim();

    if (!cleanName) {
      nextErrors.nombre = "Escribe un nombre para la cuenta.";
    } else if (cleanName.length > 80) {
      nextErrors.nombre = "El nombre admite como máximo 80 caracteres.";
    }

    const capital = parseDecimal(form.capital_base);
    const roundedCapital = Math.round(capital * 100) / 100;
    if (!form.capital_base.trim() || !Number.isFinite(capital) || roundedCapital <= 0) {
      nextErrors.capital_base = "El capital base debe ser mayor que 0.";
    } else if (roundedCapital > 999_999_999_999.99) {
      nextErrors.capital_base = "El capital base es demasiado grande.";
    }

    const riskPct = parseDecimal(form.riesgo_pct);
    let riskFraction = 0;
    if (
      !form.riesgo_pct.trim() ||
      !Number.isFinite(riskPct) ||
      riskPct <= 0 ||
      riskPct > 100
    ) {
      nextErrors.riesgo_pct = "Escribe un porcentaje mayor que 0 y hasta 100. Ejemplo: 1 para 1 %.";
    } else {
      riskFraction = Math.round((riskPct / 100) * 100000) / 100000;
      if (riskFraction <= 0) {
        nextErrors.riesgo_pct = "El riesgo es demasiado pequeño. Usa al menos 0,001 %.";
      }
    }

    const currency = form.moneda.trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      nextErrors.moneda = "Usa un código de 3 letras. Ejemplo: USD.";
    }

    const startDate = form.fecha_inicio.trim();
    if (startDate && !isValidIsoDate(startDate)) {
      nextErrors.fecha_inicio =
        "Elige una fecha válida o pulsa «Todo el historial (Sin corte)».";
    }

    let axiFase: string | null = null;
    let axiMultiplier = 1;
    let axiProfitShare = 1;

    const isAxi = form.tipo_cuenta === "axi";
    const isProp = form.tipo_cuenta === "prop";
    const propStageStart = form.prop_fecha_inicio_etapa.trim();
    if (isProp && propStageStart && !isValidIsoDate(propStageStart)) {
      nextErrors.prop_fecha_inicio_etapa =
        "Elige una fecha válida para el inicio de la etapa o déjala vacía para usar la fecha general.";
    }

    if (isAxi) {
      const rawMultiplier = form.axi_multiplicador.trim();
      const parsedMultiplier = parseDecimal(rawMultiplier);
      const roundedMultiplier = Math.round(parsedMultiplier * 100) / 100;
      if (
        !rawMultiplier ||
        !Number.isFinite(parsedMultiplier) ||
        roundedMultiplier <= 0
      ) {
        nextErrors.axi_multiplicador =
          "Escribe un multiplicador mayor que 0. Ejemplo: 25 para 25x.";
      } else if (roundedMultiplier > 99_999_999.99) {
        nextErrors.axi_multiplicador = "El multiplicador es demasiado grande.";
      } else {
        axiMultiplier = roundedMultiplier;
      }

      const rawSharePct = form.axi_profit_share_pct.trim();
      const parsedSharePct = parseDecimal(rawSharePct);
      if (
        !rawSharePct ||
        !Number.isFinite(parsedSharePct) ||
        parsedSharePct < 0 ||
        parsedSharePct > 100
      ) {
        nextErrors.axi_profit_share_pct =
          "Escribe un porcentaje entre 0 y 100. Ejemplo: 50 para 50 %.";
      } else {
        axiProfitShare = Math.min(
          1,
          Math.max(0, Math.round(parsedSharePct * 100) / 10000),
        );
      }

      axiFase = form.axi_fase.trim() || AXI_SELECT_CUSTOM_PHASE;
    }

    let propFields: PropFirmAccountFields = {
      ...normalizePropFirmAccountFields(form),
      es_prop_firm: isProp,
    };

    if (isProp) {
      const fases: PropFirmAccountPhaseCount =
        form.prop_fases === "0" ? 0 : form.prop_fases === "1" ? 1 : 2;
      const stage = Number(form.prop_fase_actual) as PropFirmAccountStage;
      const stageAllowed = propFirmStageOptions(fases).includes(stage);
      if (!stageAllowed) {
        nextErrors.prop_fase_actual =
          fases === 0
            ? "Con 0 fases la etapa debe ser Fondeada."
            : "Elige una etapa válida para el número de fases.";
      }

      const parseBounded = (
        field: keyof PropFirmAccountFormValues,
        raw: string,
        message: string,
        min: number,
        max: number,
      ): number | null => {
        const parsed = parseDecimal(raw);
        if (!raw.trim() || !Number.isFinite(parsed) || parsed < min || parsed > max) {
          nextErrors[field] = message;
          return null;
        }
        return Math.round(parsed * 100) / 100;
      };

      const f1 =
        fases >= 1
          ? parseBounded(
              "prop_objetivo_f1_pct",
              form.prop_objetivo_f1_pct,
              "Objetivo Fase 1: número mayor que 0 y hasta 9.999,99 %.",
              0.01,
              9999.99,
            )
          : propFields.prop_objetivo_f1_pct;
      const f2 =
        fases === 2
          ? parseBounded(
              "prop_objetivo_f2_pct",
              form.prop_objetivo_f2_pct,
              "Objetivo Fase 2: número mayor que 0 y hasta 9.999,99 %.",
              0.01,
              9999.99,
            )
          : propFields.prop_objetivo_f2_pct;

      const daysParsed = parseDecimal(form.prop_dias_minimos);
      let minDays = propFields.prop_dias_minimos;
      if (fases >= 1) {
        if (
          !form.prop_dias_minimos.trim() ||
          !Number.isFinite(daysParsed) ||
          !Number.isInteger(daysParsed) ||
          daysParsed < 0 ||
          daysParsed > 365
        ) {
          nextErrors.prop_dias_minimos = "Días mínimos: entero entre 0 y 365.";
        } else {
          minDays = daysParsed;
        }
      }

      const dailyDd = parseBounded(
        "prop_dd_diario_pct",
        form.prop_dd_diario_pct,
        "Daily DD: número mayor que 0 y hasta 100 %.",
        0.01,
        100,
      );
      const totalDd = parseBounded(
        "prop_dd_total_pct",
        form.prop_dd_total_pct,
        "Max DD: número mayor que 0 y hasta 100 %.",
        0.01,
        100,
      );
      const splitPct = parseBounded(
        "prop_profit_split_pct",
        form.prop_profit_split_pct,
        "Profit Split: porcentaje entre 0 y 100.",
        0,
        100,
      );
      const fee = form.prop_fee_monto.trim()
        ? parseBounded(
            "prop_fee_monto",
            form.prop_fee_monto,
            "Fee pagado: importe entre 0 y 9.999.999.999,99.",
            0,
            9_999_999_999.99,
          )
        : 0;
      // Vacío = null → el motor usa el riesgo general de la cuenta
      // (riesgo_por_operacion). Un valor debe ser un porcentaje válido.
      let evaluationRiskPct: number | null = null;
      if (form.prop_riesgo_evaluacion_pct.trim()) {
        const parsedRisk = parseDecimal(form.prop_riesgo_evaluacion_pct);
        if (!Number.isFinite(parsedRisk) || parsedRisk <= 0 || parsedRisk > 100) {
          nextErrors.prop_riesgo_evaluacion_pct =
            "Riesgo Evaluación: número mayor que 0 y hasta 100, o déjalo vacío para usar el riesgo general.";
        } else {
          evaluationRiskPct = Math.round(parsedRisk * 1000) / 1000;
          if (evaluationRiskPct <= 0) {
            nextErrors.prop_riesgo_evaluacion_pct =
              "El riesgo de evaluación es demasiado pequeño. Usa al menos 0,001 %.";
          }
        }
      }
      let fundedRiskPct: number | null = null;
      if (form.prop_riesgo_fondeada_pct.trim()) {
        const parsedRisk = parseDecimal(form.prop_riesgo_fondeada_pct);
        if (!Number.isFinite(parsedRisk) || parsedRisk <= 0 || parsedRisk > 100) {
          nextErrors.prop_riesgo_fondeada_pct =
            "Riesgo Fondeada: número mayor que 0 y hasta 100, o déjalo vacío para usar el riesgo general.";
        } else {
          fundedRiskPct = Math.round(parsedRisk * 1000) / 1000;
          if (fundedRiskPct <= 0) {
            nextErrors.prop_riesgo_fondeada_pct =
              "El riesgo de fondeada es demasiado pequeño. Usa al menos 0,001 %.";
          }
        }
      }

      if (form.prop_dd_tipo !== "static" && form.prop_dd_tipo !== "trailing") {
        nextErrors.prop_dd_tipo = "Elige drawdown total estático o trailing.";
      }
      if (
        form.prop_frecuencia_pago !== "biweekly" &&
        form.prop_frecuencia_pago !== "monthly" &&
        form.prop_frecuencia_pago !== "ondemand"
      ) {
        nextErrors.prop_frecuencia_pago = "Elige una frecuencia de pago válida.";
      }

      propFields = {
        es_prop_firm: true,
        prop_fases: fases,
        prop_fase_actual: stageAllowed ? stage : fases === 0 ? 3 : 1,
        prop_objetivo_f1_pct: f1 ?? propFields.prop_objetivo_f1_pct,
        prop_objetivo_f2_pct: f2 ?? propFields.prop_objetivo_f2_pct,
        prop_dias_minimos: minDays,
        prop_dd_diario_pct: dailyDd ?? propFields.prop_dd_diario_pct,
        prop_dd_total_pct: totalDd ?? propFields.prop_dd_total_pct,
        prop_dd_tipo: form.prop_dd_tipo === "trailing" ? "trailing" : "static",
        prop_profit_split:
          splitPct === null
            ? propFields.prop_profit_split
            : Math.min(1, Math.max(0, Math.round(splitPct * 100) / 10_000)),
        prop_frecuencia_pago:
          form.prop_frecuencia_pago === "monthly" ||
          form.prop_frecuencia_pago === "ondemand"
            ? form.prop_frecuencia_pago
            : "biweekly",
        prop_fee_monto: fee ?? propFields.prop_fee_monto,
        prop_riesgo_evaluacion_pct: evaluationRiskPct,
        prop_riesgo_fondeada_pct: fundedRiskPct,
        prop_fecha_inicio_etapa: propStageStart || null,
      };
    }

    const parseOptionalLimit = (
      raw: string,
      field: "max_daily_dd_pct" | "max_total_dd_pct",
    ): number | null => {
      if (!raw.trim()) return null;
      const parsed = parseDecimal(raw);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 100) {
        nextErrors[field] = "Escribe un porcentaje mayor que 0 y hasta 100, o déjalo vacío.";
        return null;
      }
      return Math.round(parsed * 100) / 100;
    };

    const maxDaily = parseOptionalLimit(form.max_daily_dd_pct, "max_daily_dd_pct");
    const maxTotal = parseOptionalLimit(form.max_total_dd_pct, "max_total_dd_pct");

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      return;
    }

    const payload = {
      nombre: cleanName,
      capital_base: roundedCapital,
      riesgo_por_operacion: riskFraction,
      interes_compuesto: form.interes_compuesto === "si",
      moneda: currency,
      max_daily_dd_pct: isProp ? propFields.prop_dd_diario_pct : maxDaily,
      max_total_dd_pct: isProp ? propFields.prop_dd_total_pct : maxTotal,
      tipo_dd_total: isProp
        ? propFields.prop_dd_tipo === "trailing"
          ? ("trailing" as const)
          : ("estatico" as const)
        : form.tipo_dd_total === "trailing"
          ? ("trailing" as const)
          : ("estatico" as const),
      fecha_inicio: startDate || null,
      es_axi_select: isAxi,
      axi_fase: isAxi ? axiFase : null,
      axi_multiplicador: isAxi ? axiMultiplier : 1,
      axi_profit_share: isAxi ? axiProfitShare : 1,
      ...propFields,
      es_prop_firm: isProp,
      prop_fecha_inicio_etapa: isProp ? propFields.prop_fecha_inicio_etapa : null,
    };
    const selectedKeys = new Set(form.selectedPairKeys);
    const selectedPairs = systemAssets
      .filter((configured) => selectedKeys.has(systemAssetKey(configured)))
      .map((configured) => ({
        system_id: configured.system_id,
        asset_id: configured.asset_id,
        system_asset_id: configured.id,
      }));

    setErrors({});
    setIsSaving(true);

    try {
      const result =
        modal.mode === "create"
          ? await createPortfolio(payload, selectedPairs)
          : await updatePortfolio(modal.portfolio.id, payload, selectedPairs);

      if (result.error) {
        setErrors(
          result.error.field === "nombre"
            ? { nombre: result.error.message }
            : { form: result.error.message },
        );
        return;
      }

      setNotice(
        modal.mode === "create"
          ? `«${cleanName}» se creó y quedó como cuenta activa. Lee ${selectedPairs.length} ${
              selectedPairs.length === 1 ? "par" : "pares"
            } de la Bitácora Maestra.`
          : `«${cleanName}» actualizada. Sus reglas ya filtran la Bitácora Maestra.`,
      );
      setModal(null);
    } catch (caught) {
      console.error("[racha] Error inesperado guardando cuenta:", caught);
      setErrors({
        form: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (!modal || modal.mode !== "delete" || isSaving) return;

    const target = modal.portfolio;
    setErrors({});
    setIsSaving(true);

    try {
      const result = await deletePortfolio(target.id);
      if (result.error) {
        setErrors({ form: result.error.message });
        return;
      }

      setNotice(
        isDemoPortfolio(target)
          ? `La cuenta «${target.nombre}» y sus operaciones demo se eliminaron. Tus operaciones reales siguen intactas.`
          : `La cuenta «${target.nombre}» se eliminó. Sus reglas se borraron; las operaciones de la Bitácora Maestra se conservan.`,
      );
      setModal(null);
    } catch (caught) {
      console.error("[racha] Error inesperado eliminando cuenta:", caught);
      setErrors({
        form: "No pudimos conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  async function handleCreateDemo() {
    if (isSeedingDemo) return;

    setNotice(null);
    setDemoError(null);

    if (
      portfolios.some((portfolio) => isDemoPortfolio(portfolio))
    ) {
      setDemoError(
        `Ya existe una cuenta demo («${DEMO_PORTFOLIO_NAME}»). Elimínala antes de crear otra.`,
      );
      return;
    }

    setIsSeedingDemo(true);
    try {
      const result = await createDemoPortfolio();
      if (result.error) {
        setDemoError(result.error.message);
        return;
      }

      setNotice(
        `Se creó «${DEMO_PORTFOLIO_NAME}» con ${DEMO_TRADE_COUNT} operaciones demo en los sistemas 1:0.5 y 1:0.75, y quedó como cuenta activa. Combina ambos sistemas; las cuentas reales no leen datos demo y puedes eliminarla como cualquier cuenta.`,
      );
    } catch (caught) {
      console.error("[racha] Error inesperado creando la cuenta demo:", caught);
      setDemoError("No se pudo crear la cuenta demo. Inténtalo de nuevo.");
    } finally {
      setIsSeedingDemo(false);
    }
  }

  // Vista previa Axi Select: se recalcula en cada tecla, sin esperar a guardar.
  const previewMultiplierValue = parseDecimal(form.axi_multiplicador);
  const previewSharePctValue = parseDecimal(form.axi_profit_share_pct);
  const hasAxiPreview =
    Boolean(form.axi_multiplicador.trim()) &&
    Number.isFinite(previewMultiplierValue) &&
    previewMultiplierValue > 0 &&
    Boolean(form.axi_profit_share_pct.trim()) &&
    Number.isFinite(previewSharePctValue) &&
    previewSharePctValue >= 0 &&
    previewSharePctValue <= 100;
  const axiPreview = hasAxiPreview
    ? axiSelectExample(10, previewMultiplierValue, previewSharePctValue / 100)
    : null;
  const previewCurrency = /^[A-Z]{3}$/.test(form.moneda.trim())
    ? form.moneda.trim()
    : "USD";

  const trigger = (
    <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center">
      <button
        type="button"
        onClick={openCreate}
        className="btn-primary w-full cursor-pointer px-5 sm:w-auto"
      >
        <Plus className="size-[17px]" strokeWidth={2.2} aria-hidden="true" />
        Nueva cuenta
      </button>
      <button
        type="button"
        onClick={handleCreateDemo}
        disabled={isSeedingDemo}
        title={`Crea una cuenta demo que combina ambos sistemas con ${DEMO_TRADE_COUNT} operaciones demo en la Bitácora Maestra`}
        className="btn-ghost w-full cursor-pointer px-5 sm:w-auto disabled:cursor-wait disabled:opacity-60"
      >
        {isSeedingDemo ? (
          <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
        ) : (
          <Sparkles className="size-4" strokeWidth={2} aria-hidden="true" />
        )}
        {isSeedingDemo ? "Creando cuenta demo…" : "Crear cuenta demo con datos"}
      </button>
    </div>
  );

  return (
    <div className="pb-1">
      <PageHeader
        eyebrow="Cuentas · Portafolios"
        title={
          <>
            Tus cuentas. <span className="text-mint">Tus reglas.</span>
          </>
        }
        description="Cada cuenta conserva su capital, riesgo y límites de drawdown. No guarda operaciones: lee la Bitácora Maestra filtrando las sesiones Activo + Sesión + Sistema R:R que le asignes."
        action={trigger}
      />

      {demoError ? (
        <div
          role="alert"
          className="mt-5 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12.5px] leading-relaxed text-coral"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
          <p>{demoError}</p>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className="rise mt-5 flex items-start gap-2.5 rounded-2xl border border-mint/15 bg-mint/[0.05] px-4 py-3 text-[12.5px] leading-relaxed text-mint"
        >
          <Check className="mt-0.5 size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
          <p>{notice}</p>
        </div>
      ) : null}

      {portfolios.length === 0 ? (
        <section className="surface-card mt-6 p-6 sm:p-8" aria-labelledby="accounts-empty-title">
          <span className="flex size-12 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
            <WalletCards className="size-5" strokeWidth={1.7} aria-hidden="true" />
          </span>
          <h2
            id="accounts-empty-title"
            className="mt-5 text-[21px] font-semibold tracking-[-0.035em] text-ink"
          >
            Aún no tienes cuentas
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-mist">
            Crea tu primera cuenta con «Nueva cuenta». Define su capital, su riesgo y marca en la
            matriz exactamente qué pares Activo + Sistema R:R la alimentarán.
          </p>
          <button type="button" onClick={openCreate} className="btn-ghost mt-5 cursor-pointer px-4">
            <Plus className="size-4" aria-hidden="true" />
            Crear primera cuenta
          </button>
        </section>
      ) : (
        <div className="mt-6 grid items-start gap-4 sm:mt-7 xl:grid-cols-2 xl:gap-5">
          {portfolios.map((portfolio, index) => {
            const portfolioRules = rules.filter((rule) => rule.portfolio_id === portfolio.id);
            const pairItems = portfolioRules
              .map((rule) => {
                const system = systems.find((candidate) => candidate.id === rule.system_id) ?? null;
                const configured = configuredByPair.get(rulePairKey(rule)) ?? null;
                return system && configured ? { rule, system, configured } : null;
              })
              .filter((item): item is NonNullable<typeof item> => item !== null)
              .sort(
                (a, b) =>
                  Number(a.system.rr_objetivo) - Number(b.system.rr_objetivo) ||
                  a.configured.orden_intradia - b.configured.orden_intradia ||
                  a.configured.asset.simbolo.localeCompare(b.configured.asset.simbolo),
              );
            const titleId = `portfolio-${portfolio.id}`;
            const ddTypeLabel = portfolio.tipo_dd_total === "trailing" ? "Trailing" : "Estático";
            const propFirmSettings = resolvePropFirmAccountSettings(portfolio);
            const isActive = portfolio.id === activePortfolioId;
            const activePairs = pairItems.filter(
              (item) => item.rule.incluido_en_simulacion && item.system.activo,
            ).length;

            return (
              <article
                key={portfolio.id}
                className="surface-card rise-late overflow-hidden"
                aria-labelledby={titleId}
              >
                <div className="hairline-top" aria-hidden="true" />

                <div className="p-5 sm:p-6">
                  <div className="flex items-start justify-between gap-2 sm:gap-3">
                    <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-3.5">
                      <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-mint/15 bg-mint/[0.05] text-mint">
                        <WalletCards className="size-[19px]" strokeWidth={1.75} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p className="eyebrow whitespace-nowrap text-faint">
                          Cuenta {String(index + 1).padStart(2, "0")}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
                          <h2
                            id={titleId}
                            className="min-w-0 max-w-full truncate text-[20px] font-semibold tracking-[-0.035em] text-ink sm:text-[21px]"
                            title={portfolio.nombre}
                          >
                            {portfolio.nombre}
                          </h2>
                          {isDemoPortfolio(portfolio) ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky/20 bg-sky/[0.06] px-2.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-sky">
                              Demo
                            </span>
                          ) : null}
                          {portfolio.es_axi_select ? (
                            <AxiSelectBadge
                              label={axiSelectBadgeLabel(resolveAxiSelectSettings(portfolio))}
                            />
                          ) : null}
                          {propFirmSettings.activa ? (
                            <PropFirmBadge label={propFirmBadgeLabel(propFirmSettings)} />
                          ) : null}
                          {isActive ? (
                            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-mint/15 bg-mint/[0.05] px-2.5 py-1 font-mono text-[9px] font-medium uppercase tracking-[0.12em] text-mint">
                              <span className="size-1.5 rounded-full bg-mint" aria-hidden="true" />
                              Activa
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-1 text-[11px] leading-relaxed text-dim">
                          Creada el {formatDateLong(portfolio.created_at.slice(0, 10))}
                        </p>
                        {portfolio.fecha_inicio ? (
                          <p className="mt-0.5 text-[11px] leading-relaxed text-mint">
                            Cuenta desde el {formatDateWithYear(portfolio.fecha_inicio)} · ignora
                            las operaciones anteriores
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center">
                      <button
                        type="button"
                        onClick={() => openEdit(portfolio)}
                        aria-label={`Editar cuenta ${portfolio.nombre}`}
                        title="Editar cuenta"
                        className="inline-flex size-10 items-center justify-center rounded-xl text-dim transition-colors duration-150 hover:bg-mint/[0.07] hover:text-mint focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint"
                      >
                        <Pencil className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => openDelete(portfolio)}
                        aria-label={`Eliminar cuenta ${portfolio.nombre}`}
                        title="Eliminar cuenta"
                        className="inline-flex size-10 items-center justify-center rounded-xl text-dim transition-colors duration-150 hover:bg-coral/[0.08] hover:text-coral focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral"
                      >
                        <Trash2 className="size-[15px]" strokeWidth={1.85} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  <dl className="mt-5 grid grid-cols-1 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-inset sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                    <div className="flex items-center justify-between gap-3 px-4 py-3 sm:block sm:py-4">
                      <dt className="text-[10.5px] font-medium text-dim">Capital base</dt>
                      <dd className="whitespace-nowrap font-mono text-[15px] font-medium tracking-[-0.035em] text-ink tabular-nums sm:mt-1.5 sm:text-[17px]">
                        {formatCurrency(portfolio.capital_base, portfolio.moneda)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3 sm:block sm:py-4">
                      <dt className="text-[10.5px] font-medium text-dim">Riesgo por operación</dt>
                      <dd className="whitespace-nowrap font-mono text-[15px] font-medium tracking-[-0.035em] text-ink tabular-nums sm:mt-1.5 sm:text-[17px]">
                        {formatPercent(portfolio.riesgo_por_operacion, {
                          fraction: true,
                          decimals: 2,
                        })}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3 px-4 py-3 sm:block sm:py-4">
                      <dt className="text-[10.5px] font-medium text-dim">Moneda</dt>
                      <dd className="font-mono text-[15px] font-medium uppercase tracking-[0.06em] text-ink sm:mt-1.5 sm:text-[17px]">
                        {portfolio.moneda}
                      </dd>
                    </div>
                  </dl>

                  <dl className="mt-5 space-y-3.5">
                    <div className="flex items-center justify-between gap-4">
                      <dt className="flex items-center gap-2.5 text-[12.5px] text-mist">
                        <span className="flex size-6 items-center justify-center rounded-lg border border-line bg-veil text-mint">
                          <Layers className="size-[12px]" strokeWidth={1.9} aria-hidden="true" />
                        </span>
                        Interés compuesto
                      </dt>
                      <dd
                        className={cn(
                          "inline-flex items-center gap-1.5 text-[12px] font-medium",
                          portfolio.interes_compuesto ? "text-ink" : "text-mist",
                        )}
                      >
                        <span
                          className={cn(
                            "size-1.5 rounded-full",
                            portfolio.interes_compuesto ? "bg-mint" : "bg-faint",
                          )}
                          aria-hidden="true"
                        />
                        {portfolio.interes_compuesto ? "Activado" : "Desactivado"}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                      <dt className="flex items-center gap-2.5 text-[12.5px] text-mist">
                        <span className="flex size-6 items-center justify-center rounded-lg border border-line bg-veil text-mint">
                          <Percent className="size-[12px]" strokeWidth={1.9} aria-hidden="true" />
                        </span>
                        Drawdown diario máximo
                      </dt>
                      <dd
                        className={cn(
                          "text-[12px] font-medium",
                          portfolio.max_daily_dd_pct === null
                            ? "text-mist"
                            : "font-mono text-ink tabular-nums",
                        )}
                      >
                        {portfolio.max_daily_dd_pct === null
                          ? "Sin definir"
                          : formatPercent(portfolio.max_daily_dd_pct, {
                              decimals: portfolio.max_daily_dd_pct % 1 === 0 ? 0 : 2,
                            })}
                      </dd>
                    </div>

                    <div className="flex items-center justify-between gap-4">
                      <dt className="flex items-center gap-2.5 text-[12.5px] text-mist">
                        <span className="flex size-6 items-center justify-center rounded-lg border border-line bg-veil text-mint">
                          <ArrowDownRight className="size-[12px]" strokeWidth={1.9} aria-hidden="true" />
                        </span>
                        Drawdown total máximo
                      </dt>
                      <dd className="flex flex-wrap items-center justify-end gap-2 text-[12px] font-medium">
                        <span
                          className={cn(
                            portfolio.max_total_dd_pct === null
                              ? "text-mist"
                              : "font-mono text-ink tabular-nums",
                          )}
                        >
                          {portfolio.max_total_dd_pct === null
                            ? "Sin definir"
                            : formatPercent(portfolio.max_total_dd_pct, {
                                decimals: portfolio.max_total_dd_pct % 1 === 0 ? 0 : 2,
                              })}
                        </span>
                        <span className="rounded-md border border-line bg-veil px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase tracking-[0.1em] text-dim">
                          {ddTypeLabel}
                        </span>
                      </dd>
                    </div>
                  </dl>

                  <div className="mt-5 border-t border-line pt-5">
                    <div className="flex items-center justify-between gap-3">
                      <p className="eyebrow text-faint">Sesiones activo + sistema asignadas</p>
                      <span className="text-[10.5px] text-dim">
                        {pairItems.length} {pairItems.length === 1 ? "sesión" : "sesiones"}
                        {pairItems.length > 0 ? ` · ${activePairs} en simulación` : ""}
                      </span>
                    </div>

                    {pairItems.length > 0 ? (
                      <ul className="mt-3 flex flex-wrap gap-2">
                        {pairItems.map(({ rule, system, configured }) => {
                          const isIncluded = rule.incluido_en_simulacion && system.activo;
                          const displayLabel = formatAssetSessionLabel(
                            configured.asset.simbolo,
                            configured.sesion,
                            shouldShowSessionLabel(configured, systemAssets),
                          );
                          return (
                            <li key={rule.id}>
                              <span
                                title={`${displayLabel} · ${system.nombre} · ${sessionOffsetLabel(
                                  configured.desplazamiento_dia,
                                )} · orden ${configured.orden_intradia}${
                                  isIncluded ? "" : " · fuera de simulación"
                                }`}
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-[10.5px] font-medium",
                                  isIncluded
                                    ? "border-line bg-veil text-ink"
                                    : "border-line bg-transparent text-dim",
                                )}
                              >
                                <span
                                  className={cn(
                                    "size-1.5 rounded-full",
                                    isIncluded ? "bg-mint" : "bg-faint",
                                  )}
                                  aria-hidden="true"
                                />
                                {displayLabel}
                                <span
                                  className={cn(
                                    "rounded-full border px-1.5 py-0.5 text-[8.5px] uppercase tracking-[0.05em]",
                                    isIncluded
                                      ? "border-mint/20 text-mint"
                                      : "border-line text-dim",
                                  )}
                                >
                                  {formatRR(system.rr_objetivo)}
                                </span>
                                {!isIncluded ? (
                                  <span className="font-sans text-[9px] font-medium uppercase tracking-[0.09em] text-gold">
                                    Pausado
                                  </span>
                                ) : null}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    ) : (
                      <p className="mt-3 text-xs text-dim">
                        Sin pares asignados. Edita la cuenta para marcar alguno en la matriz de
                        sistemas.
                      </p>
                    )}
                  </div>
                </div>
              </article>
            );
          })}

          <aside className="surface-card hidden overflow-hidden p-5 sm:p-6 xl:block">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="size-4 text-mint" aria-hidden="true" />
              <p className="eyebrow text-mint">Cuentas como lentes</p>
            </div>
            <h2 className="mt-3 text-[18px] font-semibold tracking-[-0.03em] text-ink">
              Una bitácora, muchas carteras.
            </h2>
            <p className="mt-2 text-[13px] leading-[1.75] text-mist">
              Cada cuenta solo guarda capital, riesgo y reglas. Las operaciones viven una sola vez
              en la Bitácora Maestra y cada cuenta lee los pares (Sistema R:R + Activo) que tenga
              marcados.
            </p>
            <div className="mt-5 rounded-[16px] border border-line bg-inset px-4 py-3.5">
              <p className="font-mono text-[9px] font-medium uppercase tracking-[0.15em] text-faint">
                Cómo se lee una cuenta
              </p>
              <ul className="mt-3 space-y-2.5 text-[12px] leading-relaxed text-mist">
                <li className="flex gap-2.5">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-mint/70" aria-hidden="true" />
                  <span>Una misma operación puede alimentar varias cuentas a la vez.</span>
                </li>
                <li className="flex gap-2.5">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-mint/70" aria-hidden="true" />
                  <span>El riesgo se guarda como fracción: 0,01 es 1 %.</span>
                </li>
                <li className="flex gap-2.5">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-mint/70" aria-hidden="true" />
                  <span>Pausar un par en Panel o Análisis no borra operaciones de la Bitácora.</span>
                </li>
                <li className="flex gap-2.5">
                  <span className="mt-[7px] size-1 shrink-0 rounded-full bg-mint/70" aria-hidden="true" />
                  <span>Las operaciones demo nunca entran en cuentas reales.</span>
                </li>
              </ul>
            </div>
            <p className="mt-4 flex items-start gap-2 text-[10.5px] leading-relaxed text-dim">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Al eliminar una cuenta se borran sus reglas; las operaciones reales de la Bitácora
                Maestra permanecen intactas. Solo la demo elimina sus propios datos demo.
              </span>
            </p>
          </aside>
        </div>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="portfolio-dialog-title"
        className="asset-dialog m-auto max-h-none w-[calc(100%-1rem)] max-w-[640px] overflow-hidden rounded-[26px] border border-line bg-surface p-0 text-ink shadow-dialog sm:w-[calc(100%-2rem)]"
        onClose={() => {
          if (!isSaving) setModal(null);
        }}
        onCancel={(event) => {
          if (isSaving) event.preventDefault();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget && !isSaving) setModal(null);
        }}
      >
        {modal?.mode === "delete" ? (
          <div className="p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-coral/20 bg-coral/[0.08] text-coral">
                <Trash2 className="size-[19px]" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <button
                type="button"
                onClick={closeModal}
                disabled={isSaving}
                aria-label="Cerrar confirmación de borrado de cuenta"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-dim transition-colors hover:bg-veil-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-40"
              >
                <X className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>

            <p className="eyebrow mt-4 text-coral">Eliminar cuenta</p>
            <h2
              id="portfolio-dialog-title"
              className="mt-2 text-[23px] font-semibold leading-tight tracking-[-0.04em] text-ink"
            >
              ¿Eliminar «{modal.portfolio.nombre}»?
            </h2>
            {isDemoPortfolio(modal.portfolio) ? (
              <p className="mt-2 text-[12.5px] leading-[1.75] text-mist">
                Se eliminarán la cuenta demo, sus reglas y <strong className="font-semibold text-ink">sus operaciones demo</strong>{" "}
                de la Bitácora Maestra. Tus operaciones reales y demás cuentas no se tocan. Esta
                acción no se puede deshacer.
              </p>
            ) : (
              <p className="mt-2 text-[12.5px] leading-[1.75] text-mist">
                Se eliminarán esta cuenta y sus reglas de pares activo + sistema. Las{" "}
                <strong className="font-semibold text-ink">operaciones de la Bitácora Maestra NO se borran</strong>:
                siguen disponibles para el registro maestro y para cualquier otra cuenta que lea
                esos pares. Esta acción no se puede deshacer.
              </p>
            )}

            <div className="surface-inset mt-4 flex items-center justify-between gap-4 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-ink">{modal.portfolio.nombre}</p>
                <p className="mt-1 text-[10.5px] text-dim">
                  {modal.portfolio.moneda} · riesgo{" "}
                  {formatPercent(modal.portfolio.riesgo_por_operacion, { fraction: true, decimals: 2 })}
                </p>
              </div>
              <p className="shrink-0 font-mono text-[14px] font-medium text-ink tabular-nums">
                {formatCurrency(modal.portfolio.capital_base, modal.portfolio.moneda)}
              </p>
            </div>

            {errors.form ? (
              <div
                role="alert"
                className="mt-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12px] leading-relaxed text-coral"
              >
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
                <p>{errors.form}</p>
              </div>
            ) : null}

            <div className="mt-5 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={closeModal}
                disabled={isSaving}
                className="btn-ghost w-full cursor-pointer px-5 sm:w-auto"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={isSaving}
                className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-[14px] border border-coral/30 bg-coral/[0.12] px-5 text-[13.5px] font-bold text-coral transition-colors duration-150 hover:border-coral/45 hover:bg-coral/[0.17] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral disabled:cursor-wait disabled:opacity-55 sm:w-auto"
              >
                {isSaving ? (
                  <>
                    <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                    Eliminando…
                  </>
                ) : (
                  <>
                    <Trash2 className="size-4" strokeWidth={1.9} aria-hidden="true" />
                    Eliminar cuenta
                  </>
                )}
              </button>
            </div>
          </div>
        ) : modal ? (
          <div className="flex max-h-[calc(100dvh-1.5rem)] flex-col sm:max-h-[min(92dvh,900px)]">
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6 sm:py-5">
              <div>
                <p className="eyebrow text-mint">
                  {modal.mode === "edit" ? "Editar cuenta" : "Nueva cuenta"}
                </p>
                <h2
                  id="portfolio-dialog-title"
                  className="mt-1.5 text-[22px] font-semibold leading-tight tracking-[-0.04em] text-ink"
                >
                  {modal.mode === "edit" ? `Ajusta ${modal.portfolio.nombre}` : "Abre una nueva cuenta"}
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-mist">
                  Capital y riesgo de la cuenta, más los pares Activo + Sistema R:R que leerá de
                  la Bitácora Maestra.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={isSaving}
                aria-label="Cerrar formulario de cuenta"
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl text-dim transition-colors hover:bg-veil-strong hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint disabled:opacity-40"
              >
                <X className="size-[18px]" strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSave} noValidate className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 sm:px-6 sm:py-5">
                {errors.form ? (
                  <div
                    role="alert"
                    className="mb-4 flex items-start gap-2.5 rounded-2xl border border-coral/20 bg-coral/[0.065] px-4 py-3 text-[12.5px] leading-relaxed text-coral"
                  >
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-coral" aria-hidden="true" />
                    <p>{errors.form}</p>
                  </div>
                ) : null}

                <div>
                  <label htmlFor="pf-name" className="mb-2 block text-[12.5px] font-semibold text-ink">
                    Nombre
                  </label>
                  <input
                    id="pf-name"
                    name="nombre"
                    type="text"
                    value={form.nombre}
                    onChange={(event) => updateField("nombre", event.target.value)}
                    maxLength={80}
                    autoComplete="off"
                    placeholder="Cuenta Fondo"
                    disabled={isSaving}
                    aria-invalid={Boolean(errors.nombre)}
                    aria-describedby={errors.nombre ? "pf-name-error" : undefined}
                    className="field h-[52px] min-h-[52px] px-4 text-[14px]"
                  />
                  {errors.nombre ? <FieldError id="pf-name-error">{errors.nombre}</FieldError> : null}
                </div>

                <fieldset className="mt-4">
                  <legend className="mb-2 block text-[12.5px] font-semibold text-ink">
                    Tipo de cuenta
                  </legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {ACCOUNT_TYPE_OPTIONS.map((option) => {
                      const selected = form.tipo_cuenta === option.value;
                      const Icon = option.icon;
                      return (
                        <label
                          key={option.value}
                          className={cn(
                            "flex min-h-[86px] cursor-pointer items-start gap-2.5 rounded-[16px] border px-3 py-3 transition-colors duration-150 focus-within:ring-2 focus-within:ring-mint",
                            selected
                              ? "border-mint/40 bg-mint/[0.07]"
                              : "border-line bg-inset hover:border-line-strong",
                          )}
                        >
                          <input
                            type="radio"
                            name="tipo_cuenta"
                            value={option.value}
                            checked={selected}
                            onChange={() => selectAccountType(option.value)}
                            disabled={isSaving}
                            className="sr-only"
                          />
                          <span
                            className={cn(
                              "flex size-7 shrink-0 items-center justify-center rounded-lg border",
                              option.tone,
                            )}
                          >
                            <Icon className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                          </span>
                          <span className="min-w-0">
                            <span
                              className={cn(
                                "block text-[11.5px] font-semibold leading-snug",
                                selected ? "text-ink" : "text-mist",
                              )}
                            >
                              {option.title}
                            </span>
                            <span className="mt-1 block text-[9.5px] leading-snug text-dim">
                              {option.description}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[10px] leading-relaxed text-dim">
                    El tipo define qué reglas extra se guardan. Una cuenta es Estándar/Personal,
                    Axi Select o Cuenta de Fondeo; los campos de los otros tipos quedan inertes.
                  </p>
                </fieldset>

                <div className="mt-4 rounded-2xl border border-line bg-veil-soft px-4 py-4">
                  <label
                    htmlFor="pf-start-date"
                    className="block text-[12.5px] font-semibold text-ink"
                  >
                    Contar operaciones desde (Fecha de inicio)
                  </label>
                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                    <input
                      id="pf-start-date"
                      name="fecha_inicio"
                      type="date"
                      value={form.fecha_inicio}
                      onChange={(event) => updateField("fecha_inicio", event.target.value)}
                      disabled={isSaving}
                      aria-invalid={Boolean(errors.fecha_inicio)}
                      aria-describedby={
                        errors.fecha_inicio ? "pf-start-date-error" : "pf-start-date-hint"
                      }
                      className="field h-11 min-h-11 w-full px-3.5 font-mono text-[13px] sm:w-[190px]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        updateField("fecha_inicio", getBogotaDateTime(new Date()).date)
                      }
                      disabled={isSaving}
                      className="btn-ghost min-h-11 cursor-pointer px-3.5 text-[12px] disabled:cursor-wait disabled:opacity-60"
                    >
                      Desde hoy
                    </button>
                    <button
                      type="button"
                      onClick={() => updateField("fecha_inicio", "")}
                      disabled={isSaving}
                      className="btn-ghost min-h-11 cursor-pointer px-3.5 text-[12px] disabled:cursor-wait disabled:opacity-60"
                    >
                      Todo el historial (Sin corte)
                    </button>
                  </div>
                  {errors.fecha_inicio ? (
                    <FieldError id="pf-start-date-error">{errors.fecha_inicio}</FieldError>
                  ) : (
                    <p
                      id="pf-start-date-hint"
                      className="mt-2 text-[10.5px] leading-relaxed text-dim"
                    >
                      {form.fecha_inicio && isValidIsoDate(form.fecha_inicio)
                        ? `Solo contarán las operaciones del ${formatDateWithYear(form.fecha_inicio)} en adelante. Las anteriores seguirán en la Bitácora, pero esta cuenta las ignorará.`
                        : "Sin corte: la cuenta lee todo el historial de la Bitácora que coincida con sus pares."}
                    </p>
                  )}
                </div>

                {form.tipo_cuenta === "axi" ? (
                  <div className="mt-4 rounded-2xl border border-line bg-veil-soft px-4 py-4">
                    <div className="flex items-start gap-2.5">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-[11px] border border-sky/20 bg-sky/[0.06] text-sky">
                        <Sparkles className="size-4" strokeWidth={1.85} aria-hidden="true" />
                      </span>
                      <div className="min-w-0">
                        <p id="pf-axi-label" className="text-[12.5px] font-semibold text-ink">
                          Programa Axi Select
                        </p>
                        <p className="mt-1 text-[10.5px] leading-relaxed text-dim">
                          Proyecta tus ganancias a una cuenta de asignación con su multiplicador
                          y Profit Share. Elige la fase o edita los valores a mano.
                        </p>
                      </div>
                    </div>
                    <div className="mt-4 border-t border-line pt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="pf-axi-phase"
                          className="text-[12px] font-semibold text-ink"
                        >
                          Fase del programa
                        </label>
                        <span className="text-[10px] text-dim">
                          Elige una fase o edita los valores a mano
                        </span>
                      </div>
                      <select
                        id="pf-axi-phase"
                        name="axi_fase"
                        value={form.axi_fase}
                        onChange={(event) => selectAxiPhase(event.target.value)}
                        disabled={isSaving}
                        className="field mt-2 h-11 min-h-11 w-full cursor-pointer px-3.5 text-[13px] font-semibold"
                      >
                        {AXI_SELECT_PHASES.map((preset) => (
                          <option
                            key={preset.id}
                            value={preset.id}
                            className="bg-surface text-ink"
                          >
                            {preset.label}
                          </option>
                        ))}
                        <option
                          value={AXI_SELECT_CUSTOM_PHASE}
                          className="bg-surface text-ink"
                        >
                          Personalizada
                        </option>
                      </select>

                      <div className="mt-3 grid grid-cols-2 gap-3 sm:gap-4">
                        <div>
                          <label
                            htmlFor="pf-axi-multiplier"
                            className="mb-2 block text-[12px] font-semibold text-ink"
                          >
                            Multiplicador de asignación
                          </label>
                          <div className="relative">
                            <input
                              id="pf-axi-multiplier"
                              name="axi_multiplicador"
                              type="number"
                              inputMode="decimal"
                              min="0.01"
                              max="99999999.99"
                              step="0.01"
                              value={form.axi_multiplicador}
                              onChange={(event) =>
                                updateAxiNumberField(
                                  "axi_multiplicador",
                                  event.target.value,
                                )
                              }
                              disabled={isSaving}
                              aria-invalid={Boolean(errors.axi_multiplicador)}
                              aria-describedby={
                                errors.axi_multiplicador
                                  ? "pf-axi-multiplier-error"
                                  : "pf-axi-multiplier-hint"
                              }
                              className="field h-12 min-h-12 pl-4 pr-10 font-mono text-[14px] font-medium"
                            />
                            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim">
                              x
                            </span>
                          </div>
                          {errors.axi_multiplicador ? (
                            <FieldError id="pf-axi-multiplier-error">
                              {errors.axi_multiplicador}
                            </FieldError>
                          ) : (
                            <p
                              id="pf-axi-multiplier-hint"
                              className="mt-1.5 text-[10.5px] leading-relaxed text-dim"
                            >
                              25 = 25x de asignación.
                            </p>
                          )}
                        </div>

                        <div>
                          <label
                            htmlFor="pf-axi-profit-share"
                            className="mb-2 block text-[12px] font-semibold text-ink"
                          >
                            Profit Share{" "}
                            <span className="font-normal text-dim">(%)</span>
                          </label>
                          <div className="relative">
                            <input
                              id="pf-axi-profit-share"
                              name="axi_profit_share_pct"
                              type="number"
                              inputMode="decimal"
                              min="0"
                              max="100"
                              step="0.01"
                              value={form.axi_profit_share_pct}
                              onChange={(event) =>
                                updateAxiNumberField(
                                  "axi_profit_share_pct",
                                  event.target.value,
                                )
                              }
                              disabled={isSaving}
                              aria-invalid={Boolean(errors.axi_profit_share_pct)}
                              aria-describedby={
                                errors.axi_profit_share_pct
                                  ? "pf-axi-profit-share-error"
                                  : "pf-axi-profit-share-hint"
                              }
                              className="field h-12 min-h-12 pl-4 pr-10 font-mono text-[14px] font-medium"
                            />
                            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim">
                              %
                            </span>
                          </div>
                          {errors.axi_profit_share_pct ? (
                            <FieldError id="pf-axi-profit-share-error">
                              {errors.axi_profit_share_pct}
                            </FieldError>
                          ) : (
                            <p
                              id="pf-axi-profit-share-hint"
                              className="mt-1.5 text-[10.5px] leading-relaxed text-dim"
                            >
                              50 = 50 % de la ganancia de asignación.
                            </p>
                          )}
                        </div>
                      </div>

                      <div
                        role="status"
                        aria-live="polite"
                        className="mt-3 rounded-xl border border-mint/15 bg-mint/[0.045] px-3.5 py-3"
                      >
                        <p className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.14em] text-mint">
                          Vista previa
                        </p>
                        {axiPreview ? (
                          <p className="mt-1.5 text-[11.5px] leading-relaxed text-ink">
                            Por cada {formatCurrency(axiPreview.base, previewCurrency)}{" "}
                            {previewCurrency} ganados en tu cuenta{" "}
                            <span className="text-mint" aria-hidden="true">
                              →
                            </span>{" "}
                            {formatCurrency(axiPreview.asignacion, previewCurrency)}{" "}
                            {previewCurrency} en asignación{" "}
                            <span className="text-mint" aria-hidden="true">
                              →
                            </span>{" "}
                            {formatCurrency(axiPreview.neto, previewCurrency)}{" "}
                            {previewCurrency} netos para ti.
                          </p>
                        ) : (
                          <p className="mt-1.5 text-[11.5px] leading-relaxed text-dim">
                            Completa el multiplicador y el Profit Share para ver la vista
                            previa.
                          </p>
                        )}
                      </div>

                      <p className="mt-2 text-[10px] leading-relaxed text-dim">
                        El Profit Share solo se aplica sobre ganancias netas positivas. Si el
                        período cierra en negativo, la pérdida queda en tu cuenta base y lo
                        retirable es $0,00.
                      </p>
                    </div>
                  </div>
                ) : null}

                {form.tipo_cuenta === "prop" ? (
                  <PropFirmAccountFieldsSection
                    values={form}
                    errors={errors}
                    disabled={isSaving}
                    onChange={updatePropFirmField}
                    onApplyPreset={applyPropFirmAccountPreset}
                  />
                ) : null}

                <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label htmlFor="pf-capital" className="mb-2 block text-[12.5px] font-semibold text-ink">
                      Capital base
                    </label>
                    <input
                      id="pf-capital"
                      name="capital_base"
                      type="number"
                      inputMode="decimal"
                      min="0.01"
                      step="0.01"
                      value={form.capital_base}
                      onChange={(event) => updateField("capital_base", event.target.value)}
                      disabled={isSaving}
                      aria-invalid={Boolean(errors.capital_base)}
                      aria-describedby={errors.capital_base ? "pf-capital-error" : "pf-capital-hint"}
                      className="field h-[52px] min-h-[52px] px-4 font-mono text-[14px] font-medium"
                    />
                    {errors.capital_base ? (
                      <FieldError id="pf-capital-error">{errors.capital_base}</FieldError>
                    ) : (
                      <p id="pf-capital-hint" className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
                        En la moneda de la cuenta.
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="pf-risk" className="mb-2 block text-[12.5px] font-semibold text-ink">
                      Riesgo por operación
                    </label>
                    <div className="relative">
                      <input
                        id="pf-risk"
                        name="riesgo_pct"
                        type="number"
                        inputMode="decimal"
                        min="0.001"
                        max="100"
                        step="0.01"
                        value={form.riesgo_pct}
                        onChange={(event) => updateField("riesgo_pct", event.target.value)}
                        disabled={isSaving}
                        aria-invalid={Boolean(errors.riesgo_pct)}
                        aria-describedby={errors.riesgo_pct ? "pf-risk-error" : "pf-risk-hint"}
                        className="field h-[52px] min-h-[52px] pl-4 pr-10 font-mono text-[14px] font-medium"
                      />
                      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim">
                        %
                      </span>
                    </div>
                    {errors.riesgo_pct ? (
                      <FieldError id="pf-risk-error">{errors.riesgo_pct}</FieldError>
                    ) : (
                      <p id="pf-risk-hint" className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
                        1 = 1 % del capital.
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label htmlFor="pf-currency" className="mb-2 block text-[12.5px] font-semibold text-ink">
                      Moneda
                    </label>
                    <input
                      id="pf-currency"
                      name="moneda"
                      type="text"
                      value={form.moneda}
                      onChange={(event) =>
                        updateField("moneda", event.target.value.toUpperCase().slice(0, 3))
                      }
                      maxLength={3}
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      placeholder="USD"
                      disabled={isSaving}
                      aria-invalid={Boolean(errors.moneda)}
                      aria-describedby={errors.moneda ? "pf-currency-error" : "pf-currency-hint"}
                      className="field h-[52px] min-h-[52px] px-4 font-mono text-[14px] font-medium uppercase tracking-[0.08em]"
                    />
                    {errors.moneda ? (
                      <FieldError id="pf-currency-error">{errors.moneda}</FieldError>
                    ) : (
                      <p id="pf-currency-hint" className="mt-1.5 text-[10.5px] text-dim">
                        Código ISO de 3 letras.
                      </p>
                    )}
                  </div>

                  <fieldset>
                    <legend className="mb-2 block text-[12.5px] font-semibold text-ink">
                      Interés compuesto
                    </legend>
                    <div className="grid h-[52px] grid-cols-2 gap-2">
                      {(
                        [
                          { value: "si", label: "Sí" },
                          { value: "no", label: "No" },
                        ] as const
                      ).map((option) => {
                        const selected = form.interes_compuesto === option.value;
                        return (
                          <label
                            key={option.value}
                            className={cn(
                              "flex min-h-[52px] cursor-pointer items-center justify-center rounded-[14px] border text-[12.5px] font-semibold transition-colors duration-150 focus-within:ring-2 focus-within:ring-mint",
                              selected
                                ? "border-mint/40 bg-mint/[0.08] text-mint"
                                : "border-line bg-inset text-mist hover:border-line-strong",
                            )}
                          >
                            <input
                              type="radio"
                              name="interes_compuesto"
                              value={option.value}
                              checked={selected}
                              onChange={() => updateField("interes_compuesto", option.value)}
                              className="sr-only"
                            />
                            {option.label}
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>
                </div>

                {form.tipo_cuenta !== "prop" ? (
                  <>
                <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4">
                  <div>
                    <label htmlFor="pf-dd-daily" className="mb-2 block text-[12.5px] font-semibold text-ink">
                      Drawdown diario <span className="font-normal text-dim">(opcional)</span>
                    </label>
                    <div className="relative">
                      <input
                        id="pf-dd-daily"
                        name="max_daily_dd_pct"
                        type="number"
                        inputMode="decimal"
                        min="0.01"
                        max="100"
                        step="0.01"
                        value={form.max_daily_dd_pct}
                        onChange={(event) => updateField("max_daily_dd_pct", event.target.value)}
                        disabled={isSaving}
                        placeholder="Sin límite"
                        aria-invalid={Boolean(errors.max_daily_dd_pct)}
                        aria-describedby={errors.max_daily_dd_pct ? "pf-dd-daily-error" : "pf-dd-daily-hint"}
                        className="field h-[52px] min-h-[52px] pl-4 pr-10 font-mono text-[14px] font-medium"
                      />
                      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim">
                        %
                      </span>
                    </div>
                    {errors.max_daily_dd_pct ? (
                      <FieldError id="pf-dd-daily-error">{errors.max_daily_dd_pct}</FieldError>
                    ) : (
                      <p id="pf-dd-daily-hint" className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
                        Vacío = sin definir.
                      </p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="pf-dd-total" className="mb-2 block text-[12.5px] font-semibold text-ink">
                      Drawdown total <span className="font-normal text-dim">(opcional)</span>
                    </label>
                    <div className="relative">
                      <input
                        id="pf-dd-total"
                        name="max_total_dd_pct"
                        type="number"
                        inputMode="decimal"
                        min="0.01"
                        max="100"
                        step="0.01"
                        value={form.max_total_dd_pct}
                        onChange={(event) => updateField("max_total_dd_pct", event.target.value)}
                        disabled={isSaving}
                        placeholder="Sin límite"
                        aria-invalid={Boolean(errors.max_total_dd_pct)}
                        aria-describedby={errors.max_total_dd_pct ? "pf-dd-total-error" : "pf-dd-total-hint"}
                        className="field h-[52px] min-h-[52px] pl-4 pr-10 font-mono text-[14px] font-medium"
                      />
                      <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 font-mono text-[12px] text-dim">
                        %
                      </span>
                    </div>
                    {errors.max_total_dd_pct ? (
                      <FieldError id="pf-dd-total-error">{errors.max_total_dd_pct}</FieldError>
                    ) : (
                      <p id="pf-dd-total-hint" className="mt-1.5 text-[10.5px] leading-relaxed text-dim">
                        Vacío = sin definir.
                      </p>
                    )}
                  </div>
                </div>

                <fieldset className="mt-4">
                  <legend className="mb-2 text-[12.5px] font-semibold text-ink">
                    Tipo de drawdown total
                  </legend>
                  <div className="grid grid-cols-2 gap-2.5">
                    {(
                      [
                        {
                          value: "estatico",
                          title: "Estático",
                          description: "Se mide sobre el capital base.",
                        },
                        {
                          value: "trailing",
                          title: "Trailing",
                          description: "Sigue al máximo histórico.",
                        },
                      ] as const
                    ).map((option) => {
                      const selected = form.tipo_dd_total === option.value;
                      return (
                        <label
                          key={option.value}
                          className={cn(
                            "flex min-h-[60px] cursor-pointer items-start gap-2.5 rounded-[16px] border p-3.5 transition-colors duration-150 focus-within:ring-2 focus-within:ring-mint",
                            selected
                              ? "border-mint/35 bg-mint/[0.065]"
                              : "border-line bg-inset hover:border-line-strong",
                          )}
                        >
                          <input
                            type="radio"
                            name="tipo_dd_total"
                            value={option.value}
                            checked={selected}
                            onChange={() => updateField("tipo_dd_total", option.value)}
                            className="sr-only"
                          />
                          <span
                            className={cn(
                              "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
                              selected ? "border-mint bg-transparent" : "border-line-strong",
                            )}
                            aria-hidden="true"
                          >
                            {selected ? <span className="size-2 rounded-full bg-mint" /> : null}
                          </span>
                          <span className="min-w-0">
                            <span className="block text-[12px] font-semibold text-ink">
                              {option.title}
                            </span>
                            <span className="mt-1 block text-[10.5px] leading-snug text-dim">
                              {option.description}
                            </span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
                  </>
                ) : null}

                <fieldset className="mt-5">
                  <legend className="mb-1.5 text-[12.5px] font-semibold text-ink">
                    Sesiones activo + sistema que alimentan esta cuenta
                  </legend>
                  <p className="mb-3 text-[10.5px] leading-relaxed text-dim">
                    Marca exactamente qué activo, sesión y Sistema R:R leerán la Bitácora Maestra.
                    Cada sesión del mismo activo se activa o pausa por separado.
                  </p>
                  {sortedSystems.length === 0 ? (
                    <div className="rounded-2xl border border-gold/20 bg-gold/[0.055] px-4 py-3 text-[12px] leading-relaxed text-gold">
                      Aún no hay sistemas operativos.{" "}
                      <Link href="/bitacora" className="text-mint underline decoration-mint/30 underline-offset-2" onClick={closeModal}>
                        Crea el primero en la Bitácora
                      </Link>{" "}
                      y vuelve aquí para asignar sus pares.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {sortedSystems.map((system) => {
                        const configs = systemAssets
                          .filter((configured) => configured.system_id === system.id)
                          .sort(
                            (a, b) =>
                              a.orden_intradia - b.orden_intradia ||
                              a.asset.simbolo.localeCompare(b.asset.simbolo) ||
                              a.sesion.localeCompare(b.sesion),
                          );
                        const selectedCount = configs.filter((configured) =>
                          form.selectedPairKeys.includes(
                            systemAssetKey(configured),
                          ),
                        ).length;
                        return (
                          <section
                            key={system.id}
                            aria-label={`${system.nombre}: pares de la cuenta`}
                            className={cn(
                              "rounded-[18px] border bg-inset p-3.5",
                              system.activo ? "border-line" : "border-gold/15",
                            )}
                          >
                            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <h3 className="truncate text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
                                  {system.nombre}
                                </h3>
                                <span className="rounded-full border border-mint/20 bg-mint/[0.05] px-2 py-0.5 font-mono text-[9px] font-medium text-mint">
                                  {formatRR(system.rr_objetivo)}
                                </span>
                                {!system.activo ? (
                                  <span className="rounded-full border border-gold/20 px-2 py-0.5 font-mono text-[8.5px] font-medium uppercase tracking-[0.08em] text-gold">
                                    Sistema pausado
                                  </span>
                                ) : null}
                              </div>
                              <span className="text-[10px] text-dim">
                                {selectedCount}/{configs.length} seleccionados
                              </span>
                            </div>
                            {configs.length === 0 ? (
                              <p className="text-[11px] leading-relaxed text-dim">
                                Este sistema aún no tiene activos configurados.{" "}
                                <Link href="/bitacora" className="text-mint underline decoration-mint/30 underline-offset-2" onClick={closeModal}>
                                  Añádelos en la Bitácora
                                </Link>
                                .
                              </p>
                            ) : (
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                {configs.map((configured) => {
                                  const key = systemAssetKey(configured);
                                  const checked = form.selectedPairKeys.includes(key);
                                  const inputId = `pair-${key.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
                                  const displayLabel = formatAssetSessionLabel(
                                    configured.asset.simbolo,
                                    configured.sesion,
                                    true,
                                  );
                                  return (
                                    <label
                                      key={configured.id}
                                      htmlFor={inputId}
                                      className={cn(
                                        "flex min-h-[48px] cursor-pointer items-center gap-2.5 rounded-[13px] border px-3 py-2 transition-colors duration-150 focus-within:ring-2 focus-within:ring-mint",
                                        checked
                                          ? "border-mint/25 bg-mint/[0.045]"
                                          : "border-line bg-surface hover:border-line-strong",
                                      )}
                                    >
                                      <input
                                        id={inputId}
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => togglePair(key)}
                                        className="size-4 shrink-0 accent-mint"
                                      />
                                      <span className="min-w-0 flex-1">
                                        <span className="block truncate font-mono text-[12px] font-semibold text-ink">
                                          {displayLabel}
                                        </span>
                                        <span className="mt-0.5 block truncate text-[8.5px] uppercase tracking-[0.05em] text-dim">
                                          orden {configured.orden_intradia} ·{" "}
                                          {sessionOffsetLabel(configured.desplazamiento_dia)}
                                        </span>
                                      </span>
                                    </label>
                                  );
                                })}
                              </div>
                            )}
                            {!system.activo && configs.length > 0 ? (
                              <p className="mt-2 text-[10px] leading-relaxed text-gold">
                                Mientras el sistema esté pausado, estos pares no alimentan la cuenta.
                                Reactívalo en la Bitácora.
                              </p>
                            ) : null}
                          </section>
                        );
                      })}
                    </div>
                  )}
                  <p className="mt-2.5 text-[10.5px] leading-relaxed text-dim">
                    Los pares nuevos entran activos en la simulación. Después puedes prender o
                    apagar cada uno en vivo desde Panel y Análisis.
                  </p>
                </fieldset>
              </div>

              <div className="flex shrink-0 flex-col-reverse gap-2.5 border-t border-line bg-surface px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={isSaving}
                  className="btn-ghost w-full cursor-pointer px-5 sm:w-auto"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="btn-primary w-full cursor-pointer px-5 sm:w-auto"
                >
                  {isSaving ? (
                    <>
                      <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                      Guardando…
                    </>
                  ) : (
                    <>
                      <Check className="size-4" strokeWidth={2.2} aria-hidden="true" />
                      {modal.mode === "edit" ? "Guardar cambios" : "Crear cuenta"}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </dialog>
    </div>
  );
}
