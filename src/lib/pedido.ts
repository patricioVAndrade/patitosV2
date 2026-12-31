// Pedido inteligente: lo que rodea a la cuenta (que está en prediccion.ts).
import type { DatosPedido } from "@/lib/prediccion";
import type { EstadoPedido, PedidoArmado } from "@/lib/supabase/database.types";

export const ESTADOS: Record<EstadoPedido, { texto: string; clase: string }> = {
  armado: { texto: "Armado, falta pedirlo", clase: "bg-amber-100 text-amber-900" },
  pedido: { texto: "Pedido, falta que llegue", clase: "bg-sky-100 text-sky-900" },
  recibido: { texto: "Llegó", clase: "bg-emerald-100 text-emerald-900" },
  cancelado: { texto: "Cancelado", clase: "bg-neutral-200 text-neutral-700" },
};

/** Para pegar en un WhatsApp o en un mail. Sin costos: el proveedor pone los suyos. */
export function listaParaMandar(p: Pick<PedidoArmado, "items">): string {
  return p.items.map((i) => `${i.cantidad} × ${i.codigo ? `${i.codigo} ` : ""}${i.nombre}`).join("\n");
}

/** Qué tan bien puede calcular hoy, dicho en una línea. null = ya hay de sobra. */
export function avisoDatos(d: Pick<DatosPedido, "hoy" | "primera_venta" | "temporada" | "anterior">): string | null {
  if (!d.primera_venta) return "Todavía no hay ventas registradas en Cobrar: por ahora no se puede calcular.";
  const dias = Math.round((Date.parse(d.hoy) - Date.parse(d.primera_venta)) / 86_400_000) + 1;
  if (d.temporada && d.anterior && d.primera_venta > d.anterior.hasta) {
    return `Es la primera vez que se calcula ${d.temporada.nombre}: hay ${dias === 1 ? "1 día" : `${dias} días`} de ventas y ninguna de esta temporada. Tomalo como una guía; la próxima vez ya va a tener con qué comparar.`;
  }
  return dias < 60 ? `Hay solo ${dias === 1 ? "1 día" : `${dias} días`} de ventas registradas: tomalo como una guía.` : null;
}

export type Cargado = { hay?: number; cantidad?: number; sacado?: boolean };
const clave = (temporada: number | null) => `patitos.pedido.${temporada ?? "reponer"}`;
/** Lo que se va anotando mientras se recorre el local (lo que hay, lo cambiado a mano) queda en el equipo hasta armar el pedido. */
export function leerCargado(temporada: number | null): Record<string, Cargado> {
  try { return JSON.parse(localStorage.getItem(clave(temporada)) ?? "{}") as Record<string, Cargado>; } catch { return {}; }
}
export function guardarCargado(temporada: number | null, c: Record<string, Cargado>) {
  try { if (Object.keys(c).length) localStorage.setItem(clave(temporada), JSON.stringify(c)); else localStorage.removeItem(clave(temporada)); } catch { /* sin espacio: sigue en la pantalla */ }
}
