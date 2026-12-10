// Textos que dicen lo mismo escritos distinto: "Sabigus" y "Sebigus", "pileta inflable"
// y "pelopincho inflable". Sin dependencias: distancia de edición y palabras en común.
import { normalizar } from "./formato";

/** Minúsculas, sin tildes, sin signos ni espacios dobles. */
export function limpio(t: string): string {
  return normalizar(t).replace(/[^a-z0-9ñ ]/g, " ").replace(/\s+/g, " ").trim();
}

/** Cantidad de letras a cambiar, sacar o poner para pasar de a a b. */
export function distancia(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let antes = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      fila[j] = Math.min(antes[j]! + 1, fila[j - 1]! + 1, antes[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    antes = fila;
  }
  return antes[b.length]!;
}

/** ¿Dos nombres cortos (marcas) son probablemente el mismo? */
export function marcaParecida(a: string, b: string): boolean {
  const x = limpio(a).replace(/ /g, "");
  const y = limpio(b).replace(/ /g, "");
  if (!x || !y) return false;
  if (x === y) return true;
  const corto = Math.min(x.length, y.length);
  if (corto >= 4 && (x.startsWith(y) || y.startsWith(x))) return true;
  return corto >= 4 && distancia(x, y) <= (corto >= 8 ? 2 : 1);
}

const VACIAS = new Set(["de", "del", "la", "el", "los", "las", "con", "y", "para", "un", "una", "que", "en", "por", "x", "a", "mi", "me", "quiero", "unos", "unas"]);

/** Palabras que importan, con plural simple sacado ("pelotas" → "pelota"). */
/** Formas cortas que la gente usa para lo mismo. */
const SINONIMOS: Record<string, string> = { bici: "bicicleta", compu: "computadora", play: "playstation", celu: "celular", tele: "televisor", auto: "auto", autito: "auto", muneca: "muneco" };

function palabras(t: string): string[] {
  return limpio(t).split(" ")
    .filter((p) => p.length > 1 && !VACIAS.has(p))
    .map((p) => (p.length > 4 && p.endsWith("es") ? p.slice(0, -2) : p.length > 3 && p.endsWith("s") ? p.slice(0, -1) : p))
    .map((p) => SINONIMOS[p] ?? p);
}

/** ¿Dos palabras son la misma con algún error de tipeo? */
function mismaPalabra(a: string, b: string): boolean {
  if (a === b) return true;
  const corto = Math.min(a.length, b.length);
  return corto >= 4 && distancia(a, b) <= (corto >= 7 ? 2 : 1);
}

/** Parecido entre dos pedidos escritos a mano, de 0 a 1 (palabras en común). */
export function parecido(a: string, b: string): number {
  const pa = palabras(a);
  const pb = palabras(b);
  if (!pa.length || !pb.length) return limpio(a) === limpio(b) ? 1 : 0;
  const comunes = pa.filter((x) => pb.some((y) => mismaPalabra(x, y))).length;
  return comunes / Math.max(pa.length, pb.length);
}

/**
 * Agrupa textos parecidos (ej. lo que piden en las cartitas). Cada grupo toma como nombre
 * el texto más repetido. Devuelve los grupos ordenados del más pedido al menos.
 */
export function agruparParecidos<T>(items: T[], texto: (x: T) => string, umbral = 0.6): { nombre: string; items: T[] }[] {
  const grupos: { nombre: string; base: string; items: T[] }[] = [];
  for (const it of items) {
    const t = texto(it);
    const g = grupos.find((x) => parecido(x.base, t) >= umbral);
    if (g) g.items.push(it);
    else grupos.push({ nombre: t, base: t, items: [it] });
  }
  return grupos
    .map((g) => {
      const cuenta = new Map<string, number>();
      for (const it of g.items) { const k = limpio(texto(it)); cuenta.set(k, (cuenta.get(k) ?? 0) + 1); }
      const masRepetido = [...cuenta.entries()].sort((a, b) => b[1] - a[1])[0]![0];
      const nombre = texto(g.items.find((it) => limpio(texto(it)) === masRepetido)!);
      return { nombre, items: g.items };
    })
    .sort((a, b) => b.items.length - a.items.length || a.nombre.localeCompare(b.nombre));
}
