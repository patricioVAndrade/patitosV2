"use client";
// Mostrador: la cuenta en curso vive en este navegador (no se pierde si se recarga o se corta
// internet) y recién se guarda en la base al tocar «Cobrado».
import { useEffect, useRef, useSyncExternalStore } from "react";

export type ItemCuenta = {
  clave: string;               // producto_id o "varios-…"
  producto_id: string | null;
  sku: string | null;
  nombre: string;
  precio: number | null;       // de lista; null = sin precio cargado (se completa a mano)
  cantidad: number;
  foto: string | null;
};

export type FormaPago = { id: number; nombre: string; recargo: number; cuotas: number; orden: number; activa: boolean };

/** Monto con el recargo de la forma de pago, al centavo (sin redondear: eso se hace en la caja). */
export function conRecargo(monto: number, recargo: number): number {
  return Math.round(monto * (1 + recargo / 100) * 100) / 100;
}
export const subtotal = (items: ItemCuenta[]) => Math.round(items.reduce((s, i) => s + (i.precio ?? 0) * i.cantidad, 0) * 100) / 100;
export const valorCuota = (total: number, cuotas: number) => Math.round((total / Math.max(cuotas, 1)) * 100) / 100;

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
};

// ------------------------------------------------------------------ lector de códigos
/**
 * Los lectores USB / inalámbricos «escriben» el código muy rápido y terminan con Enter, como un
 * teclado. Esto los escucha en toda la pantalla (salvo cuando alguien está escribiendo en un
 * campo), así no hace falta tocar nada antes de escanear.
 */
export function useLectorTeclado(alLeer: (codigo: string) => void) {
  const callback = useRef(alLeer);
  useEffect(() => { callback.current = alLeer; });
  useEffect(() => {
    let buffer = "";
    let ultimo = 0;
    const alTeclear = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName))) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const ahora = performance.now();
      if (ahora - ultimo > 120) buffer = ""; // tipeo humano lento: se descarta
      ultimo = ahora;
      if (e.key === "Enter") {
        if (buffer.length >= 4) { e.preventDefault(); callback.current(buffer); }
        buffer = "";
      } else if (e.key.length === 1) {
        buffer += e.key;
      }
    };
    window.addEventListener("keydown", alTeclear);
    return () => window.removeEventListener("keydown", alTeclear);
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
