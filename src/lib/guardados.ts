// Artículos guardados para un cliente que los pasa a buscar después.
import { moneda, normalizar } from "@/lib/formato";
import type { Guardado } from "@/lib/supabase/database.types";

const ZONA = "America/Argentina/Buenos_Aires";

/** La fecha de hoy en el local, más los días que se pidan, como «2026-12-24». */
export function fechaLocal(dias = 0, ahora = new Date()): string {
  const hoy = ahora.toLocaleDateString("en-CA", { timeZone: ZONA });
  const d = new Date(`${hoy}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** «2026-12-24» → «jue 24/12» */
export function fechaCorta(fecha: string): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  const dia = d.toLocaleDateString("es-AR", { weekday: "short", timeZone: "UTC" }).replace(".", "");
  return `${dia} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/** Desde cuántos días el precio guardado se marca como viejo. */
export const PRECIO_VIEJO = 30;
/** De cuándo es el precio de lo guardado: «Precio del 13/11/26 (hace 40 días)». */
export function edadPrecio(iso: string, ahora = new Date()): { dias: number; texto: string } {
  const fecha = fechaLocal(0, new Date(iso));
  const dias = Math.max(0, Math.round((Date.parse(fechaLocal(0, ahora)) - Date.parse(fecha)) / 86_400_000));
  if (!dias) return { dias, texto: "Precio de hoy" };
  const [a, m, d] = fecha.split("-");
  return { dias, texto: `Precio del ${d}/${m}/${a!.slice(2)} (${dias === 1 ? "ayer" : `hace ${dias} días`})` };
}

export type Plazo = "vencido" | "hoy" | "despues" | "sin_fecha";
export function plazo(hasta: string | null, hoy = fechaLocal()): Plazo {
  if (!hasta) return "sin_fecha";
  return hasta < hoy ? "vencido" : hasta === hoy ? "hoy" : "despues";
}

export const totalGuardado = (g: Pick<Guardado, "items">) =>
  Math.round(g.items.reduce((s, i) => s + (i.precio ?? 0) * i.cantidad, 0) * 100) / 100;

/** Busca por cliente, teléfono, nota o artículo; todas las palabras, sin importar tildes. */
export function coincideGuardado(g: Guardado, texto: string): boolean {
  const donde = normalizar([g.nombre, g.telefono, g.telefono?.replace(/\D/g, ""), g.nota, ...g.items.map((i) => `${i.nombre} ${i.sku ?? ""}`)].join(" "));
  return normalizar(texto).split(/\s+/).every((p) => donde.includes(p));
}

/** «0358 15-4000001», «3582 43-2556» → «5493584000001» (celular argentino para wa.me); null si no parece un teléfono. */
export function telefonoWhatsApp(telefono: string | null): string | null {
  let n = (telefono ?? "").replace(/\D/g, "");
  if (n.startsWith("549") && n.length === 13) return n;
  if (n.startsWith("54") && n.length >= 12) n = n.slice(2);
  if (n.startsWith("0")) n = n.slice(1);
  // el 15 va después de la característica (2 a 4 números)
  if (n.length === 12) for (const c of [4, 3, 2]) if (n.slice(c, c + 2) === "15") { n = n.slice(0, c) + n.slice(c + 2); break; }
  return n.length === 10 ? `549${n}` : null;
}

export function textoAviso(g: Guardado, hoy = fechaLocal()): string {
  const cosas = g.items.map((i) => `• ${i.cantidad > 1 ? `${i.cantidad} × ` : ""}${i.nombre}`).join("\n");
  const cuando = plazo(g.hasta, hoy) === "hoy" ? "\nTe lo guardamos hasta hoy." : plazo(g.hasta, hoy) === "despues" ? `\nTe lo guardamos hasta el ${fechaCorta(g.hasta!)}.` : "";
  const total = totalGuardado(g);
  const pago = g.fiado ? "" : g.pagado ? "\nYa está pago." : total > 0 && g.items.every((i) => i.precio !== null) ? `\nTotal: ${moneda(total)}.` : "";
  // los nombres se guardan en mayúscula: en el saludo va «Ana», no «ANA»
  const pila = g.nombre.split(" ")[0]!.toLocaleLowerCase("es-AR");
  return `Hola ${pila.charAt(0).toLocaleUpperCase("es-AR")}${pila.slice(1)}, te escribimos de Patito's Bebé. Tenemos guardado para vos:\n${cosas}${pago}${cuando}\n¡Te esperamos!`;
}
