"use client";
// De dónde sale la lista de cada proveedor para «Precios y vincular».
import { articuloCoronel, deAPocos, listaCoronel, partesCodigo } from "@/lib/proveedores/coronel";
import { DESCUENTO_DYG, leerCatalogoDyg, type ArticuloDyg } from "@/lib/proveedores/dyg";
import { esDeCoronel } from "./CoronelFactura";
import type { Fuente } from "./PaginaProveedor";

export const FUENTE_CORONEL: Fuente = {
  nombre: "Coronel",
  esProveedor: esDeCoronel,
  explicacion: "Se trae la lista de precios completa de Coronel (la de su panel de clientes, con el precio de lista sin el descuento de las ofertas) y se compara con tus artículos.",
  traerLista: () => listaCoronel(),
  ficha: (codigo) => articuloCoronel(codigo),
  verFoto: (u) => u,
  cruce: { esCodigo: (c) => !!partesCodigo(c), vincularPorCodigo: true },
  porFoto: true,
  precio: "lista",
};

/**
 * Búsquedas que juntas traen todo el catálogo de DyG (busca en la descripción: casi todo tiene una A o una E).
 * Cada una tarda casi un minuto y pesa varios MB: la pasa nuestro servidor tal cual y se lee acá.
 */
const LETRAS_DYG = ["A", "E", "O", "I", "U"];

/** El catálogo completo de la web de DyG (con foto y precio de la web). */
export async function catalogoDyg(avance: (mensaje: string) => void): Promise<ArticuloDyg[]> {
  const porCodigo = new Map<string, ArticuloDyg>();
  let hechas = 0;
  const mensaje = () => `Trayendo el catálogo de DyG (tarda 2 o 3 minutos): ${hechas} de ${LETRAS_DYG.length}${porCodigo.size ? ` · ${porCodigo.size.toLocaleString("es-AR")} artículos` : ""}…`;
  avance(mensaje());
  await deAPocos(LETRAS_DYG, 2, async (letra) => {
    const r = await fetch("/panel/proveedor/dyg/catalogo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto: letra }) });
    if (!r.ok) {
      const j = (await r.json().catch(() => ({}))) as { error?: string };
      throw new Error(j.error ?? `DyG no respondió (${r.status})`);
    }
    const html = new TextDecoder("iso-8859-1").decode(await r.arrayBuffer());
    const error = html.match(/<!--error-catalogo-dyg:([\s\S]*?)-->/)?.[1];
    if (error) throw new Error(`DyG no respondió: ${error}`);
    if (!html.includes("<!--fin-catalogo-dyg-->")) throw new Error("Se cortó la conexión con DyG. Probá de nuevo.");
    for (const a of leerCatalogoDyg(html)) if (!porCodigo.has(a.codigo)) porCodigo.set(a.codigo, a);
    hechas++;
    avance(mensaje());
  });
  if (porCodigo.size < 500) throw new Error("DyG devolvió un catálogo vacío o incompleto. Probá de nuevo más tarde.");
  return [...porCodigo.values()];
}

/** Lo último que se trajo de DyG: de ahí salen las fichas (foto y nombre), sin volver a pedir. */
let ultimoDyg = new Map<string, ArticuloDyg>();

export const FUENTE_DYG: Fuente = {
  nombre: "DyG",
  esProveedor: (n) => /^\s*dyg\s*$/i.test(n),
  explicacion: `Se trae el catálogo completo de la web de DyG (tarda 2 o 3 minutos) y se compara con tus artículos. Como costo se toma el precio de la web menos el ${Math.round(DESCUENTO_DYG * 100)}% de descuento de la factura. DyG no tiene códigos de barras.`,
  traerLista: async (avance) => {
    const catalogo = await catalogoDyg(avance);
    ultimoDyg = new Map(catalogo.map((a) => [a.codigo, a]));
    return catalogo.map((a) => ({
      codigo: a.codigo,
      nombre: a.nombre,
      precioLista: a.precioLista === null ? null : Math.round(a.precioLista * (1 - DESCUENTO_DYG) * 100) / 100,
      barras: [],
    }));
  },
  ficha: async (codigo) => ultimoDyg.get(codigo) ?? null,
  verFoto: (u) => `/panel/proveedor/foto?url=${encodeURIComponent(u)}`,
  // sus códigos son números cortos, como muchos códigos viejos nuestros: los sin proveedor no se vinculan por código
  cruce: { esCodigo: (c) => /^\d{1,6}$/.test(c), vincularPorCodigo: false },
  porFoto: false,
  precio: "costo",
};
