import { ReportsPageView } from "@/components/reports/ReportsPageView";

export const metadata = {
  title: "Informes",
  description:
    "Informes visuales de Racha: rendimiento diario, semanal y mensual en una infografía lista para consultar o descargar en PNG de alta resolución.",
};

export default function ReportsPage() {
  return <ReportsPageView />;
}
