// Coronel Mayorista: datos de sus artículos (nombre, código de barras de cada modelo, foto y
// precio de lista) desde el servicio que usa su propia página.
//
// Se consulta DESDE EL NAVEGADOR (el panel): el servicio está en una dirección IP y los Workers de
// Cloudflare no pueden pedirle a una IP. Las fotos sí las baja nuestro servidor
// (/panel/proveedor/foto), porque el navegador puede mostrarlas pero no procesarlas.
//
// No pide usuario ni contraseña: alcanza con el número de cliente (el que figura en las facturas).
// Pedidos de a uno, sólo de nuestros artículos: nunca se recorre todo su catálogo.

import { limpio, marcaParecida } from "@/lib/parecidos";

export const CORONEL = {
  nombre: "Coronel",
  api: "https://190.123.89.13:8090",
  cliente: "4871",
  hostFotos: "imgcoronel.dyndns.org",
};

/** Un renglón tal como lo devuelve Coronel (sólo lo que usamos). */
export type RenglonCoronel = {
  art_codtex: string; art_codnum: string;
  adi_codigo?: string | null; adi_descri?: string | null;
  art_descri: string; art_codbarra?: string | null;
  art_fabdescri?: string | null; art_rubdescri?: string | null; art_tipodescri?: string | null;
  fotoArticulo?: string | null;
  precio?: number | string | null; precioInicial?: number | string | null;
};

export type ModeloCoronel = { codigo: string; nombre: string; barras: string | null; foto: string | null };

/** Un artículo de Coronel con sus modelos juntos (Bella, Cenicienta… del mismo código). */
export type ArticuloCoronel = {
  codigo: string;              // como lo guardamos nosotros: «JAC284427»
  nombre: string;
  marca: string | null;
  rubro: string | null;
  /** precio de lista, SIN el descuento de la oferta (las ofertas vencen y el costo quedaría bajo) */
  precioLista: number | null;
  barras: string[];            // uno por modelo, sin repetir
  fotos: string[];             // URL de cada foto, sin repetir
  modelos: ModeloCoronel[];
  /** de qué web vino: en DyG el precio de lista no tiene el descuento de la factura, así que no se usa como costo */
  fuente?: "dyg";
};

const numero = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/** La URL de la foto viene con «\» en el medio («…/10-08-2026\\JAC-284427.JPG»). */
export function urlFotoCoronel(u: string | null | undefined): string | null {
  if (!u || /sinfoto/i.test(u)) return null;
  const limpia = u.replace(/\\/g, "/").trim();
  try {
    const url = new URL(limpia);
    return url.protocol === "https:" && url.hostname === CORONEL.hostFotos ? url.toString() : null;
  } catch {
    return null;
  }
}

/** «JAC284427» / «JAC 284427» → { codtex: "JAC", codnum: "284427" } (null si no tiene esa forma). */
export function partesCodigo(codigo: string): { codtex: string; codnum: string } | null {
  const m = codigo.toUpperCase().replace(/\s+/g, "").match(/^([A-Z]{2,5})(\d{3,8})$/);
  return m ? { codtex: m[1]!, codnum: m[2]! } : null;
}

/** Junta los renglones del mismo código (uno por modelo) en un artículo. */
export function agruparCoronel(renglones: RenglonCoronel[]): ArticuloCoronel[] {
  const porCodigo = new Map<string, ArticuloCoronel>();
  for (const r of renglones) {
    const codigo = `${r.art_codtex}${r.art_codnum}`.toUpperCase().replace(/\s+/g, "");
    let a = porCodigo.get(codigo);
    if (!a) {
      a = {
        codigo, nombre: r.art_descri.replace(/\s+/g, " ").trim(),
        marca: r.art_fabdescri?.trim() || null, rubro: r.art_rubdescri?.trim() || null,
        precioLista: numero(r.precioInicial) ?? numero(r.precio),
        barras: [], fotos: [], modelos: [],
      };
      porCodigo.set(codigo, a);
    }
    const barras = (r.art_codbarra ?? "").replace(/\D/g, "");
    const foto = urlFotoCoronel(r.fotoArticulo);
    if (barras.length >= 8 && barras.length <= 14 && !a.barras.includes(barras)) a.barras.push(barras);
    if (foto && !a.fotos.includes(foto)) a.fotos.push(foto);
    const nombreModelo = (r.adi_descri ?? "").trim();
    if (nombreModelo) a.modelos.push({ codigo: (r.adi_codigo ?? "").trim(), nombre: nombreModelo, barras: barras || null, foto });
  }
  return [...porCodigo.values()];
}

/** Un artículo de Coronel que se parece a una foto (o que tiene ese código de barras). score: 0 a 1. */
export type ParecidoCoronel = { codigo: string; nombre: string; score: number; precioLista: number | null; foto: string | null };

type ResultadoVision = { codtex?: string; codnum?: string; descripcion?: string; precio?: number | string; foto?: string; score?: number };
const aParecido = (x: ResultadoVision, score?: number): ParecidoCoronel | null => {
  const codigo = `${x.codtex ?? ""}${x.codnum ?? ""}`.toUpperCase().replace(/\s+/g, "");
  if (!partesCodigo(codigo)) return null;
  return {
    codigo, nombre: (x.descripcion ?? "").replace(/\s+/g, " ").trim(),
    score: Math.round((score ?? Number(x.score ?? 0)) * 1000) / 1000,
    precioLista: numero(x.precio), foto: x.foto ? urlFotoCoronel(x.foto) ?? x.foto : null,
  };
};

/**
 * Buscar por foto en Coronel (lo mismo que su «Escaneá tu producto»): devuelve los más parecidos de su
 * catálogo. Reconoce fotos sacadas con el celular. Con buena foto, el correcto suele dar 0,9 o más;
 * entre 0,75 y 0,9 suele ser el correcto o una variante (color, tamaño); menos no alcanza para decidir.
 * No es un servicio documentado: si deja de andar, se tira un error y el resto sigue igual.
 */
export async function buscarPorFotoCoronel(imagen: Blob, opciones: { top?: number; umbral?: number; signal?: AbortSignal } = {}): Promise<ParecidoCoronel[]> {
  const fd = new FormData();
  fd.append("imagen", imagen, "foto.jpg");
  const q = new URLSearchParams({ top: String(opciones.top ?? 5), umbral: String(opciones.umbral ?? 30), ctacli: CORONEL.cliente });
  const r = await fetch(`${CORONEL.api}/buscar-imagen?${q}`, { method: "POST", body: fd, signal: opciones.signal, cache: "no-store" });
  if (!r.ok) throw new Error(`Coronel respondió ${r.status}`);
  const j = (await r.json()) as { ok?: boolean; resultados?: ResultadoVision[] };
  return (j.resultados ?? []).map((x) => aParecido(x)).filter((x): x is ParecidoCoronel => !!x);
}

/** El artículo de Coronel con ese código de barras (lista vacía si Coronel no lo tiene). */
export async function buscarPorBarrasCoronel(codigo: string, opciones?: { signal?: AbortSignal }): Promise<ParecidoCoronel[]> {
  const q = new URLSearchParams({ codigo: codigo.replace(/\D/g, ""), ctacli: CORONEL.cliente });
  const r = await fetch(`${CORONEL.api}/buscar-codigo-barras?${q}`, { signal: opciones?.signal, cache: "no-store" });
  if (!r.ok) throw new Error(`Coronel respondió ${r.status}`);
  const j = (await r.json()) as { resultados?: ResultadoVision[] };
  return (j.resultados ?? []).map((x) => aParecido(x, 1)).filter((x): x is ParecidoCoronel => !!x);
}

async function pedir(ruta: string, opciones?: { signal?: AbortSignal }): Promise<RenglonCoronel[]> {
  const r = await fetch(`${CORONEL.api}${ruta}`, { signal: opciones?.signal, cache: "no-store" });
  if (!r.ok) throw new Error(`Coronel respondió ${r.status}`);
  const j = (await r.json()) as { articulos?: RenglonCoronel[] };
  return Array.isArray(j.articulos) ? j.articulos : [];
}

/** El artículo exacto por su código (null si Coronel no lo tiene o lo ocultó). */
export async function articuloCoronel(codigo: string, opciones?: { signal?: AbortSignal }): Promise<ArticuloCoronel | null> {
  const p = partesCodigo(codigo);
  if (!p) return null;
  const filas = await pedir(`/artic2/${encodeURIComponent(p.codtex)}/${encodeURIComponent(p.codnum)}/${CORONEL.cliente}/0/2`, opciones);
  return agruparCoronel(filas)[0] ?? null;
}

/** Búsqueda por nombre (como el buscador de su página): los parecidos, hasta `cantidad`. */
export async function buscarCoronel(texto: string, cantidad = 12, opciones?: { signal?: AbortSignal }): Promise<ArticuloCoronel[]> {
  const q = texto.replace(/\s+-\s+\d+.*$/, "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (q.length < 3) return [];
  const params = new URLSearchParams({
    T: "", R: "", PMIN: "0", PMAX: "100000000", PAGE: "1", CANT: String(Math.min(50, cantidad * 3)), ORD: "ASC",
    TIPOCLIENTE: "2", CliCod: CORONEL.cliente, BanderaVen: "0", cli_categoria: "2", L: "", F: "", Q: q,
  });
  const filas = await pedir(`/articulos2?${params}`, opciones);
  return agruparCoronel(filas).slice(0, cantidad);
}

/** Un renglón de la lista de precios completa (uno por modelo). */
export type RenglonLista = {
  art_codtex: string; art_codnum: string; art_descri: string;
  art_codbarra?: string | null; art_preclista?: number | string | null;
};

/** Un artículo de la lista completa: sin fotos ni modelos (esos vienen con articuloCoronel). */
export type EnListaCoronel = { codigo: string; nombre: string; precioLista: number | null; barras: string[] };

/** Junta los renglones de la lista (uno por modelo) en un artículo con todos sus códigos de barras. */
export function agruparLista(renglones: RenglonLista[]): EnListaCoronel[] {
  const porCodigo = new Map<string, EnListaCoronel>();
  for (const r of renglones) {
    const codigo = `${r.art_codtex ?? ""}${r.art_codnum ?? ""}`.toUpperCase().replace(/\s+/g, "");
    if (!codigo) continue;
    let a = porCodigo.get(codigo);
    if (!a) {
      a = { codigo, nombre: (r.art_descri ?? "").replace(/\s+/g, " ").trim(), precioLista: numero(r.art_preclista), barras: [] };
      porCodigo.set(codigo, a);
    }
    // sin código de barras, Coronel repite su código («AHC243677»): sólo valen los números
    const barras = (r.art_codbarra ?? "").trim();
    if (/^\d{8,14}$/.test(barras) && !a.barras.includes(barras)) a.barras.push(barras);
  }
  return [...porCodigo.values()];
}

/**
 * La lista de precios completa de Coronel (la de «Lista de Precios» de su panel de clientes), de una vez:
 * unos 18.000 artículos, menos de un segundo. Precio de lista, sin el descuento de las ofertas.
 */
export async function listaCoronel(opciones?: { signal?: AbortSignal }): Promise<EnListaCoronel[]> {
  const CANT = 30000;
  const renglones: RenglonLista[] = [];
  for (let pagina = 1; pagina <= 5; pagina++) {
    const params = new URLSearchParams({
      T: "", PMIN: "0", PMAX: "1000000000", PAGE: String(pagina), CANT: String(CANT), ORD: "ASC",
      TIPOCLIENTE: "2", CliCod: CORONEL.cliente, BanderaVen: "0", cli_categoria: "2",
    });
    const r = await fetch(`${CORONEL.api}/listaDePrecio?${params}`, { signal: opciones?.signal, cache: "no-store" });
    if (!r.ok) throw new Error(`Coronel respondió ${r.status}`);
    const j = (await r.json()) as { total?: number; articulos?: RenglonLista[] };
    const filas = Array.isArray(j.articulos) ? j.articulos : [];
    renglones.push(...filas);
    if (filas.length < CANT || renglones.length >= (j.total ?? 0)) break;
  }
  if (renglones.length < 100) throw new Error("Coronel devolvió una lista vacía o incompleta. Probá de nuevo más tarde.");
  return agruparLista(renglones);
}

/** Baja una foto de Coronel a través de nuestro servidor (para poder comprimirla y marcarla). */
export async function bajarFotoCoronel(url: string): Promise<Blob> {
  const r = await fetch(`/panel/proveedor/foto?url=${encodeURIComponent(url)}`);
  if (!r.ok) throw new Error((await r.text().catch(() => "")) || `No se pudo bajar la foto (${r.status})`);
  return await r.blob();
}

/** Hace varias cosas de a `n` a la vez (para no saturar al proveedor). */
export async function deAPocos<T, R>(lista: T[], n: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(lista.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) { const k = i++; out[k] = await fn(lista[k]!, k); }
  }));
  return out;
}

/** Nombres que el proveedor pone como fabricante pero no son una marca (además de los que dicen «Coronel»). */
const NO_ES_MARCA = new Set(["varios", "varias", "sinmarca", "sm", "generico", "generica", "importado", "importados", "otros", "otras", "nn"]);

/**
 * Clave para comparar marcas: sin mayúsculas, tildes, espacios ni signos («Di Toys» = «DITOYS»).
 * null si no hay marca o es un nombre genérico («VARIOS», «SIN MARCA»).
 */
export function claveMarca(nombre: string | null | undefined): string | null {
  const c = limpio(nombre ?? "").replace(/ /g, "");
  // los que importa el mismo Coronel vienen como «CORONEL IMPORTACION» o «ALBERTO H. CORONEL»: sin marca
  return c.length >= 2 && !NO_ES_MARCA.has(c) && !c.includes("coronel") ? c : null;
}

/** ¿Aparece `palabras` como palabras enteras dentro de `texto`? («juegos yuyu» contiene «yuyu») */
const contiene = (texto: string, palabras: string) => !!palabras && ` ${limpio(texto)} `.includes(` ${limpio(palabras)} `);

/** Qué marca le corresponde según el «fabricante» que da Coronel. */
export type MarcaFabricante =
  | { tipo: "marca"; id: number }
  | { tipo: "sin" }
  /** no la conocemos: se le pregunta a la persona (y se recuerda lo que elija) */
  | { tipo: "preguntar"; clave: string; nombre: string; sugerida: number | "crear" | "" };

/**
 * La web de Coronel no tiene marca, tiene «fabricante»: a veces es la marca (BESTWAY), a veces el
 * importador («SBG») o el mismo Coronel. Se decide, en orden:
 *  1. lo que ya eligió la persona para ese fabricante (recordadas: clave → marca o null = sin marca);
 *  2. una marca nuestra que se escribe igual, o que está dentro del nombre del fabricante («JUEGOS YUYU» → YUYU);
 *  3. si no, se pregunta: se sugiere crearla sólo si el fabricante aparece en el nombre del artículo
 *     («PILETA… BESTWAY - 51061»), una nuestra parecida, o sin marca.
 * (La marca que figura en el nombre del artículo gana siempre: eso lo resuelve la carga de la factura.)
 */
export function marcaDeFabricante(
  fabricante: string | null | undefined, nombreArticulo: string,
  marcas: { id: number; nombre: string }[], recordadas: Map<string, number | null>,
): MarcaFabricante {
  const clave = claveMarca(fabricante);
  if (!clave || !fabricante) return { tipo: "sin" };
  if (recordadas.has(clave)) {
    const id = recordadas.get(clave);
    return id ? { tipo: "marca", id } : { tipo: "sin" };
  }
  const igual = marcas.find((m) => claveMarca(m.nombre) === clave);
  if (igual) return { tipo: "marca", id: igual.id };
  const dentro = marcas.filter((m) => limpio(m.nombre).replace(/ /g, "").length >= 3 && contiene(fabricante, m.nombre))
    .sort((a, b) => b.nombre.length - a.nombre.length)[0];
  if (dentro) return { tipo: "marca", id: dentro.id };
  const parecida = marcas.find((m) => marcaParecida(m.nombre, fabricante));
  return { tipo: "preguntar", clave, nombre: nombreMarca(fabricante), sugerida: parecida?.id ?? (contiene(nombreArticulo, fabricante) ? "crear" : "") };
}

/** El nombre con que se crearía la marca: como lo escribe el proveedor, en mayúsculas y sin espacios de más. */
export const nombreMarca = (nombre: string) => nombre.trim().replace(/\s+/g, " ").toUpperCase();
