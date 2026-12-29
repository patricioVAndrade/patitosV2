// Temporadas de la web (Navidad y Reyes) y el aviso de arriba (horarios de fiestas, etc.).
// Se editan desde el panel (Más → Temporadas y aviso). Las fechas se miran en hora argentina.
import type { Json } from "./supabase/database.types";

export type ModoTemporada = "auto" | "si" | "no";
export type NombreTemporada = "navidad" | "reyes";
export type FechasTemporada = { modo: ModoTemporada; desde: string; hasta: string };
export type AjustesTemporada = Record<NombreTemporada, FechasTemporada>;
export type AvisoWeb = { texto: string; desde: string | null; hasta: string | null };

export const TEMPORADA_INICIAL: AjustesTemporada = {
  navidad: { modo: "auto", desde: "12-01", hasta: "12-26" },
  reyes: { modo: "auto", desde: "12-27", hasta: "01-06" },
};
export const AVISO_INICIAL: AvisoWeb = { texto: "", desde: null, hasta: null };

/** "2026-12-08" en Argentina */
export function hoyArgentina(ahora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(ahora);
}

/** ¿Hoy (MM-DD) está entre desde y hasta? Sirve también si cruza el año (12-20 → 01-06). */
export function enRango(mmdd: string, desde: string, hasta: string): boolean {
  return desde <= hasta ? mmdd >= desde && mmdd <= hasta : mmdd >= desde || mmdd <= hasta;
}

/**
 * Qué temporada se ve hoy (una sola). Lo puesto en "Siempre" gana a lo que va por fechas;
 * si las fechas se pisan, Reyes gana a Navidad.
 */
export function temporadaDeHoy(t: Partial<AjustesTemporada> | null | undefined, hoy = hoyArgentina()): NombreTemporada | null {
  const a = { ...TEMPORADA_INICIAL, ...t };
  const orden: NombreTemporada[] = ["reyes", "navidad"];
  return orden.find((n) => a[n].modo === "si")
    ?? orden.find((n) => a[n].modo === "auto" && enRango(hoy.slice(5), a[n].desde, a[n].hasta))
    ?? null;
}

/** Días desde que empezó la temporada (MM-DD), contando hoy. Para ver solo las cartitas de esta. */
export function diasDesde(desde: string, hoy = hoyArgentina()): number {
  const anio = Number(hoy.slice(0, 4)) - (hoy.slice(5) < desde ? 1 : 0);
  return Math.round((Date.parse(hoy) - Date.parse(`${anio}-${desde}`)) / 86_400_000) + 1;
}

/** Texto del aviso si hoy corresponde mostrarlo; si no, null. */
export function avisoVigente(a: AvisoWeb | null | undefined, hoy = hoyArgentina()): string | null {
  const texto = a?.texto?.trim();
  if (!texto) return null;
  if (a!.desde && hoy < a!.desde) return null;
  if (a!.hasta && hoy > a!.hasta) return null;
  return texto;
}

export function leerAjustes(fila: { temporada: Json | null; aviso: Json | null } | null) {
  return {
    temporada: { ...TEMPORADA_INICIAL, ...(fila?.temporada as Partial<AjustesTemporada> | null) } as AjustesTemporada,
    aviso: (fila?.aviso as AvisoWeb | null) ?? AVISO_INICIAL,
  };
}
