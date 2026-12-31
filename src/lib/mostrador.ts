"use client";
// Mostrador: la cuenta en curso vive en este navegador (no se pierde si se recarga o se corta
// internet) y recién se guarda en la base al tocar «Cobrado».
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { ConsultaMostrador, Guardado } from "@/lib/supabase/database.types";

export type ItemCuenta = {
  clave: string;               // producto_id, "outlet-…" o "varios-…"
  producto_id: string | null;
  sku: string | null;
  nombre: string;
  precio: number | null;       // de lista; null = sin precio cargado (se completa a mano)
  cantidad: number;
  foto: string | null;
  /** Si viene de un guardado para un cliente: al cobrarlo entero queda pago (y entregado, si se lo lleva). */
  guardado?: { id: number; nombre: string; unidades: number; entregar: boolean };
  /** Es una unidad de outlet: va con su precio y al cobrarla se descuenta de las de outlet. */
  outlet?: { id: number; falla: string; antes: number | null };
};

/** Lo que se escaneó, listo para sumar a la cuenta. La unidad de outlet va en su propio renglón, aparte de las buenas. */
export function itemDeConsulta(p: Extract<ConsultaMostrador, { encontrado: true }>): Omit<ItemCuenta, "cantidad"> {
  const base = { clave: p.id, producto_id: p.id, sku: p.sku, nombre: p.nombre, precio: p.precio, foto: p.ruta_thumb };
  return p.outlet ? { ...base, clave: `outlet-${p.outlet.id}`, precio: p.outlet.precio, outlet: { id: p.outlet.id, falla: p.outlet.falla, antes: p.precio } } : base;
}

export type FormaPago = { id: number; nombre: string; recargo: number; cuotas: number; orden: number; activa: boolean };

/** Monto con el recargo de la forma de pago, al centavo (sin redondear: eso se hace en la caja). */
export function conRecargo(monto: number, recargo: number): number {
  return Math.round(monto * (1 + recargo / 100) * 100) / 100;
}
export const subtotal = (items: ItemCuenta[]) => Math.round(items.reduce((s, i) => s + (i.precio ?? 0) * i.cantidad, 0) * 100) / 100;
export const valorCuota = (total: number, cuotas: number) => Math.round((total / Math.max(cuotas, 1)) * 100) / 100;

/** Los guardados que hay en la cuenta, y si están enteros (no se les sacó nada). */
export function guardadosEnCuenta(items: ItemCuenta[]) {
  const porId = new Map<number, NonNullable<ItemCuenta["guardado"]> & { hay: number }>();
  for (const i of items) {
    if (!i.guardado) continue;
    const g = porId.get(i.guardado.id) ?? { ...i.guardado, hay: 0 };
    g.hay += i.cantidad;
    porId.set(g.id, g);
  }
  return [...porId.values()].map(({ hay, ...g }) => ({ ...g, completo: hay >= g.unidades }));
}

// ------------------------------------------------------------------ la cuenta (localStorage)
const CLAVE = "patitos.mostrador.cuenta";
const oyentes = new Set<() => void>();
let cache: ItemCuenta[] | null = null;
const VACIA: ItemCuenta[] = [];

function leer(): ItemCuenta[] {
  if (cache) return cache;
  try {
    const crudo = JSON.parse(localStorage.getItem(CLAVE) ?? "[]");
    cache = Array.isArray(crudo) ? crudo.filter((i) => i && typeof i.clave === "string" && typeof i.nombre === "string") : [];
  } catch {
    cache = [];
  }
  return cache;
}
function guardar(lista: ItemCuenta[]) {
  cache = lista;
  try { localStorage.setItem(CLAVE, JSON.stringify(lista)); } catch { /* modo privado: solo en memoria */ }
  oyentes.forEach((o) => o());
}
function suscribir(o: () => void) {
  oyentes.add(o);
  const otraPestana = (e: StorageEvent) => { if (e.key === CLAVE) { cache = null; o(); } };
  window.addEventListener("storage", otraPestana);
  return () => { oyentes.delete(o); window.removeEventListener("storage", otraPestana); };
}

export function useCuenta() {
  return useSyncExternalStore(suscribir, leer, () => VACIA);
}

export const cuenta = {
  /** Suma un artículo; si ya estaba, le suma uno a la cantidad. */
  sumar(item: Omit<ItemCuenta, "cantidad">) {
    const lista = leer();
    const ya = lista.find((i) => i.clave === item.clave);
    guardar(ya ? lista.map((i) => (i === ya ? { ...i, cantidad: Math.min(999, i.cantidad + 1) } : i)) : [...lista, { ...item, cantidad: 1 }]);
  },
  cantidad(clave: string, cantidad: number) {
    if (cantidad < 1) return cuenta.quitar(clave);
    guardar(leer().map((i) => (i.clave === clave ? { ...i, cantidad: Math.min(999, cantidad) } : i)));
  },
  precio(clave: string, precio: number | null) {
    guardar(leer().map((i) => (i.clave === clave ? { ...i, precio } : i)));
  },
  quitar(clave: string) { guardar(leer().filter((i) => i.clave !== clave)); },
  vaciar() { guardar([]); },
  /** Pasa a la cuenta lo guardado para un cliente, con el precio que se le dijo. */
  sumarGuardado(g: Guardado, entregar: boolean) {
    const guardado = { id: g.id, nombre: g.nombre, unidades: g.items.reduce((s, i) => s + i.cantidad, 0), entregar };
    guardar([...leer().filter((i) => i.guardado?.id !== g.id), ...g.items.map((i) => ({
      clave: `guardado-${g.id}-${i.id}`, producto_id: i.producto_id, sku: i.sku, nombre: i.nombre, precio: i.precio, cantidad: i.cantidad, foto: i.ruta_thumb, guardado,
      ...(i.outlet_id ? { outlet: { id: i.outlet_id, falla: "", antes: null } } : {}),
    }))]);
  },
};

// ------------------------------------------------------------------ lector de códigos
/**
 * Los lectores USB / inalámbricos «escriben» el código muy rápido y terminan con Enter, como un
 * teclado. Esto los escucha en toda la pantalla, así no hace falta tocar nada antes de escanear.
 * Si el cursor quedó en otro campo (ej. «buscar por nombre»), se nota que fue el lector por la
 * velocidad: el campo vuelve a como estaba y se lee igual. El campo propio del código
 * (data-lector="propio") se maneja solo con su formulario.
 */
const esCampo = (t: HTMLElement | null): t is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
  t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;

export function useLectorTeclado(alLeer: (codigo: string) => void) {
  const callback = useRef(alLeer);
  useEffect(() => { callback.current = alLeer; });
  useEffect(() => {
    let buffer = "";
    let inicio = 0;
    let ultimo = 0;
    let antes = ""; // lo que tenía el campo cuando empezó a escribir el lector
    const alTeclear = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.dataset?.lector === "propio") return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const enCampo = !!t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));
      const ahora = performance.now();
      if (ahora - ultimo > (enCampo ? 60 : 120)) { buffer = ""; inicio = ahora; } // tipeo humano: se descarta
      ultimo = ahora;
      if (e.key === "Enter") {
        // en un campo, sólo si fue rápido de verdad (un lector tarda pocos ms por tecla)
        const rapido = buffer.length > 1 && (ahora - inicio) / (buffer.length) < 35;
        if (buffer.length >= 4 && (!enCampo || (buffer.length >= 6 && rapido))) {
          e.preventDefault();
          if (esCampo(t) && t.value !== antes) {
            // por el setter del navegador, para que React se entere del cambio
            Object.getOwnPropertyDescriptor(Object.getPrototypeOf(t), "value")?.set?.call(t, antes);
            t.dispatchEvent(new Event(t instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
          }
          callback.current(buffer);
        }
        buffer = "";
      } else if (e.key.length === 1) {
        if (!buffer) { inicio = ahora; antes = esCampo(t) ? t.value : ""; }
        buffer += e.key;
      }
    };
    window.addEventListener("keydown", alTeclear, true);
    return () => window.removeEventListener("keydown", alTeclear, true);
  }, []);
}

// ------------------------------------------------------------------ sonidos
let audio: AudioContext | null = null;
/** Pitido corto al leer (agudo = encontrado, dos graves = no está cargado) y vibración. */
export function pitido(bien: boolean) {
  try {
    audio ??= new AudioContext();
    const tonos = bien ? [[1320, 0, 0.09]] : [[330, 0, 0.14], [262, 0.18, 0.2]];
    for (const [frecuencia, inicio, duracion] of tonos) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = frecuencia!;
      o.type = "square";
      g.gain.setValueAtTime(0.06, audio.currentTime + inicio!);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + inicio! + duracion!);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + inicio!);
      o.stop(audio.currentTime + inicio! + duracion!);
    }
  } catch { /* sin sonido */ }
  try { navigator.vibrate?.(bien ? 40 : [80, 60, 80]); } catch { /* sin vibración */ }
}
