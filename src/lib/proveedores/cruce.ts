// Cruce de nuestros artículos con la lista completa de un proveedor (por ahora Coronel):
//  · Revisar precios: los que ya son del proveedor, por su código o un código de barras.
//  · Vincular: los que no tienen proveedor, de más seguro a menos — código de barras, código del
//    proveedor, nombre idéntico (seguros) o nombre parecido (probables, para que elija una persona).
// Todo en el navegador y sin pedir nada: la lista ya está bajada.

import { limpio } from "@/lib/parecidos";
import { partesCodigo, type EnListaCoronel } from "./coronel";

/** Un artículo nuestro, como lo devuelve articulos_para_proveedor(). */
export type Nuestro = {
  id: string; sku: string; nombre: string; estado: string;
  /** true = ya es de este proveedor; false = no tiene proveedor */
  del_proveedor: boolean;
  marca_id: number | null; precio: number | null; costo: number | null;
  thumb: string | null; huellas: string[]; codigos: string[];
};

export type Indice = {
  lista: EnListaCoronel[];
  porCodigo: Map<string, EnListaCoronel>;
  porBarras: Map<string, EnListaCoronel[]>;
  porNombre: Map<string, EnListaCoronel[]>;
  /** palabra → posiciones en `lista` */
  palabras: Map<string, number[]>;
};

const VACIAS = new Set(["de", "del", "la", "el", "los", "las", "en", "con", "y", "x", "para", "por", "un", "una", "unidad", "u"]);

/** Nombre para comparar: sin mayúsculas, tildes, signos ni espacios de más. */
export const claveNombre = (nombre: string) => limpio(nombre);

/** Palabras que cuentan para el parecido (sin las de relleno). */
export function palabrasDe(nombre: string): string[] {
  return [...new Set(limpio(nombre).split(" ").filter((p) => p.length >= 2 && !VACIAS.has(p)))];
}

export function indexar(lista: EnListaCoronel[]): Indice {
  const ix: Indice = { lista, porCodigo: new Map(), porBarras: new Map(), porNombre: new Map(), palabras: new Map() };
  lista.forEach((a, i) => {
    ix.porCodigo.set(a.codigo, a);
    for (const b of a.barras) ix.porBarras.set(b, [...(ix.porBarras.get(b) ?? []), a]);
    const n = claveNombre(a.nombre);
    if (n) ix.porNombre.set(n, [...(ix.porNombre.get(n) ?? []), a]);
    for (const p of palabrasDe(a.nombre)) {
      const l = ix.palabras.get(p);
      if (l) l.push(i); else ix.palabras.set(p, [i]);
    }
  });
  return ix;
}

export type Por = "codigo" | "barras" | "nombre";

/** El artículo de la lista que es seguro éste (por código, código de barras o, si se pide, nombre idéntico). */
export function enLista(p: Nuestro, ix: Indice, conNombre: boolean, conCodigo = true): { art: EnListaCoronel; por: Por } | null {
  if (conCodigo) {
    for (const c of p.codigos) {
      const a = ix.porCodigo.get(c);
      if (a) return { art: a, por: "codigo" };
    }
  }
  for (const c of p.codigos) {
    const a = ix.porBarras.get(c);
    if (a?.length === 1) return { art: a[0]!, por: "barras" };
  }
  if (conNombre) {
    const a = ix.porNombre.get(claveNombre(p.nombre));
    if (a?.length === 1) return { art: a[0]!, por: "nombre" };
  }
  return null;
}

/** Parecido entre dos nombres (0 a 1): palabras en común sobre el total (coeficiente de Dice). */
export function parecido(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const sb = new Set(b);
  const comunes = a.filter((x) => sb.has(x)).length;
  return (2 * comunes) / (a.length + b.length);
}

/** Los más parecidos por nombre (hasta `cuantos`, con parecido ≥ `minimo`). */
export function parecidos(nombre: string, ix: Indice, cuantos = 3, minimo = 0.5): { art: EnListaCoronel; puntaje: number }[] {
  const mias = palabrasDe(nombre);
  if (!mias.length) return [];
  // candidatos: los que comparten alguna palabra poco común (las muy comunes, como «caja», no sirven para buscar)
  const votos = new Map<number, number>();
  for (const p of mias) {
    const l = ix.palabras.get(p);
    if (!l || l.length > 1500) continue;
    for (const i of l) votos.set(i, (votos.get(i) ?? 0) + 1);
  }
  return [...votos.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, 60)
    .map(([i]) => ({ art: ix.lista[i]!, puntaje: parecido(mias, palabrasDe(ix.lista[i]!.nombre)) }))
    .filter((c) => c.puntaje >= minimo)
    .sort((x, y) => y.puntaje - x.puntaje)
    .slice(0, cuantos);
}

export type CambioCosto = { p: Nuestro; art: EnListaCoronel; costo: number };
export type Seguro = { p: Nuestro; art: EnListaCoronel; por: Por };
export type Probable = { p: Nuestro; candidatos: { art: EnListaCoronel; puntaje: number }[] };

export type Cruce = {
  /** de este proveedor, encontrados: el costo cambió */
  cambios: CambioCosto[];
  /** de este proveedor, encontrados, mismo costo */
  iguales: number;
  /** de este proveedor, encontrados (cambie o no el costo): para completarles los códigos de barras */
  encontrados: { p: Nuestro; art: EnListaCoronel }[];
  /** de este proveedor con su código, pero no está en la lista (lo sacó u ocultó): no se actualiza */
  noEncontrados: Nuestro[];
  /** para vincular: seguros (código de barras, código o nombre idéntico) */
  seguros: Seguro[];
  /** para vincular: con nombre parecido, para que elija una persona */
  probables: Probable[];
  /** sin proveedor y sin nada parecido en la lista */
  sinCoincidencia: number;
  /** esos mismos artículos (para buscarlos por foto) */
  sinParecido: Nuestro[];
};

/** ¿El costo cambió? (diferencias de centavos no cuentan) */
export const cambioCosto = (costo: number | null, nuevo: number) => costo === null || Math.abs(Number(costo) - nuevo) >= 1;

/** Cómo son los códigos de cada proveedor. */
export type OpcionesCruce = {
  /** ¿es un código de este proveedor? (los que lo tienen y no están en la lista van a «no encontrados») */
  esCodigo: (codigo: string) => boolean;
  /** ¿un artículo sin proveedor se puede vincular por su código? (no si el formato se confunde con códigos viejos nuestros) */
  vincularPorCodigo: boolean;
};
const CORONEL: OpcionesCruce = { esCodigo: (c) => !!partesCodigo(c), vincularPorCodigo: true };

export function cruzar(nuestros: Nuestro[], ix: Indice, opciones: OpcionesCruce = CORONEL): Cruce {
  const c: Cruce = { cambios: [], iguales: 0, encontrados: [], noEncontrados: [], seguros: [], probables: [], sinCoincidencia: 0, sinParecido: [] };
  // los de la lista que ya son de un artículo nuestro (por código o por un cruce seguro) no se ofrecen para otro
  const usados = new Set(nuestros.flatMap((p) => (p.del_proveedor || opciones.vincularPorCodigo ? p.codigos.filter((x) => ix.porCodigo.has(x)) : [])));
  const aBuscar: Nuestro[] = [];
  for (const p of nuestros) {
    if (p.del_proveedor) {
      const e = enLista(p, ix, false);
      if (e) {
        c.encontrados.push({ p, art: e.art });
        if (e.art.precioLista && cambioCosto(p.costo, e.art.precioLista)) c.cambios.push({ p, art: e.art, costo: e.art.precioLista });
        else c.iguales++;
        // encontrado por código de barras: le falta el código del proveedor (se lo suma «Vincular»)
        if (e.por !== "codigo") c.seguros.push({ p, art: e.art, por: e.por });
        continue;
      }
      if (p.codigos.some(opciones.esCodigo)) { c.noEncontrados.push(p); continue; }
      // es del proveedor pero sin su código: se busca como los que no tienen proveedor
    }
    const e = enLista(p, ix, true, opciones.vincularPorCodigo);
    if (e) { c.seguros.push({ p, art: e.art, por: e.por }); continue; }
    aBuscar.push(p);
  }
  for (const s of c.seguros) usados.add(s.art.codigo);
  for (const p of aBuscar) {
    const candidatos = parecidos(p.nombre, ix, 6).filter((x) => !usados.has(x.art.codigo)).slice(0, 3);
    if (candidatos.length) c.probables.push({ p, candidatos });
    else { c.sinCoincidencia++; c.sinParecido.push(p); }
  }
  c.probables.sort((a, b) => b.candidatos[0]!.puntaje - a.candidatos[0]!.puntaje);
  return c;
}

/** Códigos de barras de la lista que al artículo le faltan (los de cada modelo). */
export const barrasQueFaltan = (p: Nuestro, art: EnListaCoronel) => art.barras.filter((b) => !p.codigos.includes(b));
