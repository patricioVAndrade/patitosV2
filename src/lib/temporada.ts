// Temporadas de la web (por ahora, Navidad) y el aviso de arriba (horarios de fiestas, etc.).
// Se editan desde el panel (Más → Web: Navidad y aviso). Las fechas se miran en hora argentina.
import type { Json } from "./supabase/database.types";

export type ModoTemporada = "auto" | "si" | "no";
export type AjustesTemporada = { navidad: { modo: ModoTemporada; desde: string; hasta: string } };
export type AvisoWeb = { texto: string; desde: string | null; hasta: string | null };

export const TEMPORADA_INICIAL: AjustesTemporada = { navidad: { modo: "auto", desde: "12-01", hasta: "12-26" } };
export const AVISO_INICIAL: AvisoWeb = { texto: "", desde: null, hasta: null };

/** "2026-12-08" en Argentina */
export function hoyArgentina(ahora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(ahora);
}

/** ¿Hoy (MM-DD) está entre desde y hasta? Sirve también si cruza el año (12-20 → 01-06). */
export function enRango(mmdd: string, desde: string, hasta: string): boolean {
  return desde <= hasta ? mmdd >= desde && mmdd <= hasta : mmdd >= desde || mmdd <= hasta;
}

export function esNavidad(t: AjustesTemporada | null | undefined, hoy = hoyArgentina()): boolean {
  const n = t?.navidad ?? TEMPORADA_INICIAL.navidad;
  if (n.modo === "si") return true;
  if (n.modo === "no") return false;
  return enRango(hoy.slice(5), n.desde, n.hasta);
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
    temporada: (fila?.temporada as AjustesTemporada | null) ?? TEMPORADA_INICIAL,
    aviso: (fila?.aviso as AvisoWeb | null) ?? AVISO_INICIAL,
  };
}
