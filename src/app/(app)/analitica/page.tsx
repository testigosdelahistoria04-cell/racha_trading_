import { AnalyticsPageView } from "@/components/analytics/AnalyticsPageView";

export const metadata = {
  title: "Análisis",
  description:
    "Motor estadístico de Racha: salud de cuenta, edge por operación, riesgo diario, desgloses, rachas, análisis de día siguiente y comparador lado a lado de sistemas R:R.",
};

export default function AnalyticsPage() {
  return <AnalyticsPageView />;
}
