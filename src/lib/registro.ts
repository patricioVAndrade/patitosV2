// Registro de eventos (tabla «registro», ver supabase/migrations/20261225000003_registro.sql).
// Se manda sin esperar respuesta: si falla, no molesta a nadie.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";

export type Nivel = "error" | "aviso" | "info";
export type Origen = "panel" | "tienda" | "servidor" | "automatico";
export type Evento = { nivel: Nivel; origen: Origen; evento: string; mensaje: string; detalle?: unknown; pantalla?: string };

/** La versión publicada (el commit), para saber con qué versión pasó. */
export const VERSION = process.env.NEXT_PUBLIC_VERSION ?? "local";

/** «Celular · Android · Chrome 131 · 412px» */
export function dispositivo(): string {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent;
  const so = /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "otro";
  const nav = ua.match(/(Edg|OPR|SamsungBrowser|Chrome|Firefox|Version)\/(\d+)/);
  const nombre = nav ? ({ Edg: "Edge", OPR: "Opera", SamsungBrowser: "Samsung", Version: "Safari" } as Record<string, string>)[nav[1]!] ?? nav[1] : "navegador";
  const tipo = /Mobi|Android|iPhone/.test(ua) ? "Celular" : "PC";
  return `${tipo} · ${so} · ${nombre}${nav ? ` ${nav[2]}` : ""} · ${typeof window !== "undefined" ? window.innerWidth : "?"}px`;
}

/** Un error (o lo que sea) como datos que se puedan guardar. */
const deError = (e: Error) => ({ nombre: e.name, mensaje: e.message, pila: e.stack?.split("\n").slice(0, 12).join("\n") });
export function comoDetalle(e: unknown): unknown {
  if (e instanceof Error) return deError(e);
  if (e && typeof e === "object") {
    try { return JSON.parse(JSON.stringify(e, (_k, v: unknown) => (v instanceof Error ? deError(v) : v))); } catch { return String(e); }
  }
  return e;
}

// No repetir el mismo en seguida, y no más de 30 por minuto por pestaña (por si algo entra en un bucle).
const recientes = new Map<string, number>();
let enElMinuto: number[] = [];

export function registrar(supabase: SupabaseClient<Database>, e: Evento) {
  try {
    const ahora = Date.now();
    const clave = `${e.nivel}|${e.evento}|${e.mensaje}`;
    if ((recientes.get(clave) ?? 0) > ahora - 5000) return;
    recientes.set(clave, ahora);
    enElMinuto = enElMinuto.filter((t) => t > ahora - 60_000);
    if (enElMinuto.length >= 30) return;
    enElMinuto.push(ahora);
    const pantalla = e.pantalla ?? (typeof location !== "undefined" ? location.pathname + location.search : undefined);
    const p = { ...e, detalle: e.detalle === undefined ? undefined : comoDetalle(e.detalle), pantalla, dispositivo: dispositivo(), version: VERSION };
    void supabase.rpc("registrar_evento", { p: p as Json }).then(() => {}, () => {});
  } catch { /* nunca rompe nada */ }
}

/** Errores de programa que no agarró nadie (en el panel o la tienda). Devuelve cómo dejar de escuchar. */
export function escucharErrores(supabase: SupabaseClient<Database>, origen: Origen): () => void {
  const ruido = /ResizeObserver loop|Script error\.?$|chrome-extension:|moz-extension:|safari-extension:|Load failed$|NetworkError when attempting|Failed to fetch$/i;
  const alError = (ev: ErrorEvent) => {
    const mensaje = ev.message || String(ev.error);
    if (ruido.test(mensaje) || (ev.filename && !ev.filename.startsWith(location.origin))) return;
    registrar(supabase, { nivel: "error", origen, evento: "error_programa", mensaje, detalle: { ...(comoDetalle(ev.error) as object), archivo: ev.filename, linea: ev.lineno, columna: ev.colno } });
  };
  const alRechazo = (ev: PromiseRejectionEvent) => {
    const mensaje = ev.reason instanceof Error ? ev.reason.message : String(ev.reason);
    if (ruido.test(mensaje)) return;
    registrar(supabase, { nivel: "error", origen, evento: "error_programa", mensaje, detalle: comoDetalle(ev.reason) });
  };
  window.addEventListener("error", alError);
  window.addEventListener("unhandledrejection", alRechazo);
  return () => { window.removeEventListener("error", alError); window.removeEventListener("unhandledrejection", alRechazo); };
}
