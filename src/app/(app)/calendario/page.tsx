import { CalendarPageView } from "@/components/calendar/CalendarPageView";

export const metadata = {
  title: "Calendario",
  description:
    "Calendario mensual de Racha: resultado neto diario en R y en dinero, número de operaciones, resumen del mes y detalle de cada fecha.",
};

export default function CalendarPage() {
  return <CalendarPageView />;
}
