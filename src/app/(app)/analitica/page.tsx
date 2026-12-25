import { AnalyticsPageView } from "@/components/analytics/AnalyticsPageView";

export const metadata = {
  title: "Análisis",
  description:
    "Motor estadístico de Racha: salud de cuenta, edge por operación, riesgo diario, desgloses, rachas, análisis de día siguiente, comparador lado a lado de sistemas R:R y simulador Montecarlo de meta y ruina.",
};

export default function AnalyticsPage() {
  return <AnalyticsPageView />;
}
