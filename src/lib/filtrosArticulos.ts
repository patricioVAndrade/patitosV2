// Filtros de la lista de Artículos del panel. Se combinan todos entre sí: el artículo tiene que
// cumplir cada uno; dentro de una misma lista (por ejemplo dos marcas) alcanza con una.
// En la dirección van juntos en «f», separados por coma: ?f=conbarras,sinfoto,marca:3.8,precio:1000-5000
import { moneda } from "./formato";
import type { Disponibilidad, EstadoProducto } from "./supabase/database.types";

/** Datos que un artículo puede tener o no. */
export const DATOS = [
  { v: "foto", t: "Foto", con: "Con foto", sin: "Sin foto" },
  { v: "barras", t: "Código de barras", con: "Con código de barras", sin: "Sin código de barras" },
  { v: "codprov", t: "Código del proveedor", con: "Con código del proveedor", sin: "Sin código del proveedor" },
  { v: "precio", t: "Precio", con: "Con precio", sin: "Sin precio" },
  { v: "costo", t: "Costo", con: "Con costo", sin: "Sin costo" },
  { v: "marca", t: "Marca", con: "Con marca", sin: "Sin marca" },
  { v: "proveedor", t: "Proveedor", con: "Con proveedor", sin: "Sin proveedor" },
  { v: "descripcion", t: "Descripción", con: "Con descripción", sin: "Sin descripción" },
  { v: "colores", t: "Colores / modelos", con: "Con colores / modelos", sin: "Sin colores / modelos" },
  { v: "edad", t: "Edad", con: "Con edad", sin: "Sin edad" },
  { v: "oferta", t: "Oferta", con: "En oferta", sin: "Sin oferta" },
] as const;
export type Dato = (typeof DATOS)[number]["v"];

export const ESTADOS: { v: EstadoProducto; t: string }[] = [
  { v: "publicado", t: "Publicados" }, { v: "borrador", t: "Ocultos" }, { v: "archivado", t: "Archivados" },
];
export const DISPONIBILIDADES: { v: Disponibilidad; t: string }[] = [
  { v: "disponible", t: "Disponible" }, { v: "pocas", t: "Pocas" }, { v: "agotado", t: "Agotado" },
];
export const ORDENES = [
  { v: "", t: "Últimos cambios primero", col: "actualizado", asc: false },
  { v: "viejos", t: "Los que hace más que no se tocan", col: "actualizado", asc: true },
  { v: "nuevos", t: "Últimos cargados primero", col: "creado", asc: false },
  { v: "nombre", t: "Nombre, de la A a la Z", col: "nombre", asc: true },
  { v: "barato", t: "Precio, de menor a mayor", col: "precio", asc: true },
  { v: "caro", t: "Precio, de mayor a menor", col: "precio", asc: false },
] as const;
export type Orden = (typeof ORDENES)[number]["v"];

export const LISTAS = [
  { v: "categoria", t: "Categoría", col: "categoria_id" },
  { v: "marca", t: "Marca", col: "marca_id" },
  { v: "proveedor", t: "Proveedor", col: "proveedor_id" },
] as const;
export type Lista = (typeof LISTAS)[number]["v"];
/** Elegidos de una lista; con `menos`, todos salvo esos. */
export interface Eleccion { ids: number[]; menos: boolean }

export const RANGOS = [
  { v: "creado", t: "Cargado" },
  { v: "actualizado", t: "Último cambio" },
] as const;
export type RangoFecha = (typeof RANGOS)[number]["v"];

export interface Filtros {
  datos: Partial<Record<Dato, "con" | "sin">>;
  estados: EstadoProducto[];
  disponibilidad: Disponibilidad[];
  listas: Partial<Record<Lista, Eleccion>>;
  precio: { desde?: number; hasta?: number };
  /** días «AAAA-MM-DD», hora argentina, los dos incluidos */
  fechas: Partial<Record<RangoFecha, { desde?: string; hasta?: string }>>;
  orden: Orden;
}
export const SIN_FILTROS: Filtros = { datos: {}, estados: [], disponibilidad: [], listas: {}, precio: {}, fechas: {}, orden: "" };

// ---------- cambios ----------

/** Pide que tenga o que no tenga un dato (o «cualquiera»). «Sin marca» saca las marcas elegidas: no pueden ir juntas. */
export function conDato(f: Filtros, dato: Dato, valor: "con" | "sin" | undefined): Filtros {
  const datos = { ...f.datos };
  if (valor) datos[dato] = valor; else delete datos[dato];
  const listas = { ...f.listas };
  if (valor === "sin" && (dato === "marca" || dato === "proveedor")) delete listas[dato];
  const precio = valor === "sin" && dato === "precio" ? {} : f.precio;
  return { ...f, datos, listas, precio };
}

export function conLista(f: Filtros, lista: Lista, e: Eleccion): Filtros {
  const listas = { ...f.listas };
  if (e.ids.length) listas[lista] = e; else delete listas[lista];
  const datos = { ...f.datos };
  if (e.ids.length && lista !== "categoria" && datos[lista] === "sin") delete datos[lista];
  return { ...f, listas, datos };
}

export function conPrecio(f: Filtros, precio: Filtros["precio"]): Filtros {
  const datos = { ...f.datos };
  if ((precio.desde !== undefined || precio.hasta !== undefined) && datos.precio === "sin") delete datos.precio;
  return { ...f, precio, datos };
}

// ---------- dirección ----------

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaValido = (t: string | undefined) => (t && DIA.test(t) && !Number.isNaN(Date.parse(t)) ? t : undefined);
const monto = (t: string | undefined) => (t && /^\d+(\.\d+)?$/.test(t) ? Number(t) : undefined);

export function escribirFiltros(f: Filtros): string {
  const p: string[] = [];
  for (const { v } of DATOS) if (f.datos[v]) p.push(`${f.datos[v]}${v}`);
  if (f.estados.length) p.push(`estado:${f.estados.join(".")}`);
  if (f.disponibilidad.length) p.push(`hay:${f.disponibilidad.join(".")}`);
  for (const { v } of LISTAS) { const e = f.listas[v]; if (e?.ids.length) p.push(`${v}:${e.menos ? "!" : ""}${e.ids.join(".")}`); }
  if (f.precio.desde !== undefined || f.precio.hasta !== undefined) p.push(`precio:${f.precio.desde ?? ""}-${f.precio.hasta ?? ""}`);
  for (const { v } of RANGOS) { const r = f.fechas[v]; if (r?.desde || r?.hasta) p.push(`${v}:${r.desde ?? ""}_${r.hasta ?? ""}`); }
  if (f.orden) p.push(`orden:${f.orden}`);
  return p.join(",");
}

/** Lo que no se entiende se ignora. También lee los enlaces de antes («ocultos», «agotados», «ofertas», ?prov=). */
export function leerFiltros(texto: string, proveedor = ""): Filtros {
  let f: Filtros = { ...SIN_FILTROS };
  for (const parte of texto.split(",").filter(Boolean)) {
    const [clave = "", valor = ""] = parte.split(/:(.*)/s);
    if (parte === "ocultos") { f = { ...f, estados: ["borrador", "archivado"] }; continue; }
    if (parte === "agotados") { f = { ...f, disponibilidad: ["agotado"] }; continue; }
    if (parte === "pocas") { f = { ...f, disponibilidad: ["pocas"] }; continue; }
    if (parte === "ofertas") { f = conDato(f, "oferta", "con"); continue; }
    const dato = DATOS.find((d) => parte === `con${d.v}` || parte === `sin${d.v}`);
    if (dato) { f = conDato(f, dato.v, parte.startsWith("con") ? "con" : "sin"); continue; }
    const lista = LISTAS.find((l) => l.v === clave);
    if (lista) {
      const ids = valor.replace(/^!/, "").split(".").filter((x) => /^\d+$/.test(x)).map(Number);
      f = conLista(f, lista.v, { ids: [...new Set(ids)], menos: valor.startsWith("!") });
      continue;
    }
    const rango = RANGOS.find((r) => r.v === clave);
    if (rango) {
      const [a, b] = valor.split("_");
      const desde = diaValido(a), hasta = diaValido(b);
      if (desde || hasta) f = { ...f, fechas: { ...f.fechas, [rango.v]: { desde, hasta } } };
      continue;
    }
    const varios = valor.split(".");
    if (clave === "estado") f = { ...f, estados: ESTADOS.map((e) => e.v).filter((v) => varios.includes(v)) };
    if (clave === "hay") f = { ...f, disponibilidad: DISPONIBILIDADES.map((e) => e.v).filter((v) => varios.includes(v)) };
    if (clave === "precio") { const [a, b] = valor.split("-"); f = conPrecio(f, { desde: monto(a), hasta: monto(b) }); }
    if (clave === "orden") f = { ...f, orden: ORDENES.find((o) => o.v === valor)?.v ?? "" };
  }
  if (/^\d+$/.test(proveedor)) f = conLista(f, "proveedor", { ids: [Number(proveedor)], menos: false });
  return f;
}

// ---------- lo que está puesto, para mostrarlo ----------

export type Nombres = Record<Lista, { id: number; nombre: string }[]>;
const fechaCorta = (d: string) => d.split("-").reverse().join("/");
function entre(desde: string | undefined, hasta: string | undefined): string {
  if (desde && hasta) return desde === hasta ? `el ${desde}` : `del ${desde} al ${hasta}`;
  return desde ? `desde el ${desde}` : `hasta el ${hasta}`;
}

/** Un cartelito por filtro puesto, con los filtros que quedan al sacarlo. El orden no es un filtro: no cuenta. */
export function filtrosPuestos(f: Filtros, nombres: Nombres): { clave: string; texto: string; sin: Filtros }[] {
  const r: { clave: string; texto: string; sin: Filtros }[] = [];
  for (const d of DATOS) {
    const v = f.datos[d.v];
    if (v) r.push({ clave: d.v, texto: d[v], sin: conDato(f, d.v, undefined) });
  }
  if (f.estados.length) r.push({ clave: "estado", texto: ESTADOS.filter((e) => f.estados.includes(e.v)).map((e) => e.t).join(" o "), sin: { ...f, estados: [] } });
  if (f.disponibilidad.length) r.push({ clave: "hay", texto: DISPONIBILIDADES.filter((e) => f.disponibilidad.includes(e.v)).map((e) => e.t).join(" o "), sin: { ...f, disponibilidad: [] } });
  for (const l of LISTAS) {
    const e = f.listas[l.v];
    if (!e?.ids.length) continue;
    const n = e.ids.map((id) => nombres[l.v].find((x) => x.id === id)?.nombre ?? `n.º ${id}`);
    const cuales = n.length > 3 ? `${n.slice(0, 2).join(", ")} y ${n.length - 2} más` : n.join(", ");
    r.push({ clave: `lista-${l.v}`, texto: `${l.t}${e.menos ? " menos" : ""}: ${cuales}`, sin: conLista(f, l.v, { ids: [], menos: false }) });
  }
  const { desde, hasta } = f.precio;
  if (desde !== undefined || hasta !== undefined) {
    const texto = desde !== undefined && hasta !== undefined ? `De ${moneda(desde)} a ${moneda(hasta)}` : desde !== undefined ? `Desde ${moneda(desde)}` : `Hasta ${moneda(hasta)}`;
    r.push({ clave: "rango-precio", texto, sin: { ...f, precio: {} } });
  }
  for (const { v, t } of RANGOS) {
    const x = f.fechas[v];
    if (!x?.desde && !x?.hasta) continue;
    r.push({ clave: v, texto: `${t} ${entre(x.desde && fechaCorta(x.desde), x.hasta && fechaCorta(x.hasta))}`, sin: { ...f, fechas: { ...f.fechas, [v]: undefined } } });
  }
  return r;
}

// ---------- consulta ----------

interface Consulta {
  eq(c: string, v: unknown): Consulta; gt(c: string, v: unknown): Consulta; gte(c: string, v: unknown): Consulta;
  lt(c: string, v: unknown): Consulta; lte(c: string, v: unknown): Consulta; neq(c: string, v: unknown): Consulta;
  is(c: string, v: null): Consulta; not(c: string, op: string, v: unknown): Consulta; in(c: string, v: unknown[]): Consulta;
  or(f: string): Consulta; filter(c: string, op: string, v: unknown): Consulta;
}

/** Lo que hay que sumar al `select` de productos: tablas que solo se usan para filtrar (no traen datos; el costo no viaja). */
export function columnasDeFiltros(f: Filtros): string {
  return (f.datos.codprov ? ",f_codprov:codigos()" : "") + (f.datos.costo ? ",f_costo:productos_privado()" : "");
}

/** El día siguiente, para que «hasta» incluya el día entero. */
function diaSiguiente(dia: string): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/**
 * Suma los filtros a una consulta de «productos» (el select tiene que llevar `columnasDeFiltros`).
 * Con algún filtro puesto y sin elegir estado, los archivados quedan afuera, igual que en los números
 * del Inicio. Sin filtros se ven, para que buscar por nombre encuentre también lo archivado.
 */
export function conFiltros<Q>(consulta: Q, f: Filtros): Q {
  let q = consulta as unknown as Consulta;
  const d = f.datos;
  if (f.estados.length) q = q.in("estado", f.estados);
  else if (escribirFiltros({ ...f, orden: "" })) q = q.neq("estado", "archivado");
  if (f.disponibilidad.length) q = q.in("disponibilidad", f.disponibilidad);

  // campos calculados en la base (sin_foto / sin_barras)
  if (d.foto) q = q.filter("sin_foto", "is", d.foto === "sin");
  if (d.barras) q = q.filter("sin_barras", "is", d.barras === "sin");
  for (const [dato, columna] of [["precio", "precio"], ["marca", "marca_id"], ["proveedor", "proveedor_id"]] as const) {
    if (d[dato]) q = d[dato] === "sin" ? q.is(columna, null) : q.not(columna, "is", null);
  }
  for (const [dato, columna] of [["descripcion", "descripcion"], ["colores", "variantes"]] as const) {
    if (d[dato] === "sin") q = q.or(`${columna}.is.null,${columna}.eq.""`);
    if (d[dato] === "con") q = q.neq(columna, ""); // los vacíos (null) tampoco pasan
  }
  if (d.edad === "sin") q = q.is("edad_desde_meses", null).is("edad_hasta_meses", null);
  if (d.edad === "con") q = q.or("edad_desde_meses.not.is.null,edad_hasta_meses.not.is.null");
  if (d.oferta) q = q.eq("en_oferta", d.oferta === "con");
  if (d.codprov) {
    q = q.eq("f_codprov.tipo", "proveedor");
    q = d.codprov === "sin" ? q.is("f_codprov", null) : q.not("f_codprov", "is", null);
  }
  if (d.costo) {
    q = q.gt("f_costo.costo", 0); // un costo en 0 es como no tenerlo
    q = d.costo === "sin" ? q.is("f_costo", null) : q.not("f_costo", "is", null);
  }

  for (const { v, col } of LISTAS) {
    const e = f.listas[v];
    if (!e?.ids.length) continue;
    // «menos estas» incluye a los que no tienen ninguna
    q = e.menos ? q.or(`${col}.is.null,${col}.not.in.(${e.ids.join(",")})`) : q.in(col, e.ids);
  }
  if (f.precio.desde !== undefined) q = q.gte("precio", f.precio.desde);
  if (f.precio.hasta !== undefined) q = q.lte("precio", f.precio.hasta);
  for (const { v } of RANGOS) {
    const x = f.fechas[v];
    if (x?.desde) q = q.gte(v, `${x.desde}T00:00:00-03:00`);
    if (x?.hasta) q = q.lt(v, `${diaSiguiente(x.hasta)}T00:00:00-03:00`);
  }
  return q as unknown as Q;
}

/** Hoy, o hace `dias` días, en Argentina: «AAAA-MM-DD». */
export function diaArgentino(dias = 0, ahora = new Date()): string {
  return new Date(ahora.getTime() - dias * 86_400_000).toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}
