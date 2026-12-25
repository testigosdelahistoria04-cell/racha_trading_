import { redirect } from "next/navigation";

/** El catálogo de símbolos y su configuración viven ahora en la Bitácora. */
export default function AssetsPage() {
  redirect("/bitacora");
}
