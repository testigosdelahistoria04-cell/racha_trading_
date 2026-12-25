import { LogbookView } from "@/components/bitacora/LogbookView";

export const metadata = {
  title: "Bitácora",
  description:
    "Bitácora Maestra de Racha: sistemas operativos R:R, activos por sistema y registro único de operaciones reales.",
};

export default function LogbookPage() {
  return <LogbookView />;
}
