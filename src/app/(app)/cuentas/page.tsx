import { PortfoliosManager } from "@/components/portfolios/PortfoliosManager";

export const metadata = {
  title: "Cuentas",
  description:
    "Cuentas de Racha: capital, riesgo, drawdowns y reglas de pares (Sistema R:R + Activo) que leen la Bitácora Maestra.",
};

export default function AccountsPage() {
  return <PortfoliosManager />;
}
