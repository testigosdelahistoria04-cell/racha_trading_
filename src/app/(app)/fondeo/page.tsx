import { PropFirmPageView } from "@/components/funding/PropFirmPageView";

export const metadata = {
  title: "Cuentas de Fondeo CFDs",
  description:
    "Simulador cronológico de cuentas de fondeo CFD con tus trades reales: reglas editables, presets de dos fases o una fase, drawdown diario y total, payouts con profit split, reembolso del fee y buscador de riesgo óptimo.",
};

export default function FundingPage() {
  return <PropFirmPageView />;
}
