import { moneda } from "@/lib/formato";
import type { ConsultaMostrador } from "@/lib/supabase/database.types";

/** En Consultar y Cobrar: la falla de la unidad de outlet, si ya figuraba vendida, o si de este artículo hay más barato en outlet. */
export function AvisoOutlet({ p, enCuenta = 0 }: { p: Extract<ConsultaMostrador, { encontrado: true }>; enCuenta?: number }) {
  if (p.outlet) {
    const vendida = p.outlet.quedan < Math.max(1, enCuenta);
    return (
      <p className={`rounded-xl px-3 py-2 text-sm ${vendida ? "bg-amber-100 text-amber-900" : "bg-crema"}`} data-testid="aviso-outlet">
        <strong>Outlet.</strong> {p.outlet.falla}. {vendida ? "Ojo: esta unidad ya figura vendida o retirada. Si la tenés en la mano, cobrala igual y después corregí la cantidad en Outlet." : "Avisale la falla al cliente."}
      </p>
    );
  }
  if (!p.outlet_hay) return null;
  return (
    <p className="rounded-xl bg-crema px-3 py-2 text-sm" data-testid="hay-outlet">
      También hay {p.outlet_hay.unidades === 1 ? "1 en outlet" : `${p.outlet_hay.unidades} en outlet`} desde <strong>{moneda(p.outlet_hay.desde)}</strong>. Si es esa, escaneá su etiqueta.
    </p>
  );
}
