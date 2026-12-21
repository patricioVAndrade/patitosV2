import { palabrasBusqueda } from "./formato";

/**
 * Filtro de una palabra del buscador del panel. Las que tienen números también se buscan entre los
 * códigos (del proveedor y de barras). Con menos de 4 caracteres el código tiene que ser ese
 * completo: si no, «42» traería todos los que tienen un 42 en el medio.
 */
export function filtroConCodigo(palabra: string): string | null {
  if (!/\d/.test(palabra)) return null;
  const codigo = palabra.length >= 4 ? `%${palabra}%` : `% ${palabra} %`;
  return `busqueda.ilike."%${palabra}%",codigos_texto.ilike."${codigo}"`;
}

interface Consulta { ilike(columna: string, patron: string): unknown; or(filtros: string): unknown }

/** Suma a la consulta de «productos» que estén todas las palabras (en el nombre, el SKU o los códigos). */
export function conBusqueda<Q>(consulta: Q, palabras: string[]): Q {
  let q = consulta as unknown as Consulta;
  for (const p of palabras) {
    const f = filtroConCodigo(p);
    q = (f ? q.or(f) : q.ilike("busqueda", `%${p}%`)) as Consulta;
  }
  return q as unknown as Q;
}

/** Primero los que tienen exactamente el código buscado (el resto queda como estaba). */
export function codigoExactoPrimero<T extends { codigos: { codigo: string }[] }>(filas: T[], texto: string): T[] {
  const palabras = new Set(palabrasBusqueda(texto).filter((p) => /\d/.test(p)));
  if (!palabras.size) return filas;
  const es = (f: T) => f.codigos.some((c) => palabras.has(c.codigo.toLowerCase()));
  return [...filas.filter(es), ...filas.filter((f) => !es(f))];
}

/** Los códigos para mostrar al lado del SKU: los del proveedor y, si se buscó por código de barras, ese. */
export function codigosVisibles(codigos: { codigo: string; tipo: string }[], texto = ""): string[] {
  const palabras = palabrasBusqueda(texto).filter((p) => p.length >= 4 && /\d/.test(p));
  return codigos.filter((c) => c.tipo === "proveedor" || palabras.some((p) => c.codigo.toLowerCase().includes(p))).map((c) => c.codigo);
}
