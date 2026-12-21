"use client";
// De dónde sale la lista de cada proveedor para «Precios y vincular».
import { articuloCoronel, deAPocos, listaCoronel, partesCodigo } from "@/lib/proveedores/coronel";
import { DESCUENTO_DYG, codigoDyg, leerCatalogoDyg, type ArticuloDyg } from "@/lib/proveedores/dyg";
import type { ArticuloCoronel } from "@/lib/proveedores/coronel";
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
  normalizarCodigo: (c) => { const p = partesCodigo(c); return p ? `${p.codtex}${p.codnum}` : null; },
  ejemploCodigo: "AHC257169",
  buscarCodigos: async (codigos) => {
    const r: Record<string, ArticuloCoronel | null | "error"> = {};
    await deAPocos(codigos, 3, async (c) => {
      try { r[c] = await articuloCoronel(c); } catch { r[c] = "error"; }
    });
    return r;
  },
  costoDe: (a) => a.precioLista,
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
      precioLista: FUENTE_DYG.costoDe(a),
      barras: [],
    }));
  },
  ficha: async (codigo) => ultimoDyg.get(codigo) ?? null,
  verFoto: (u) => `/panel/proveedor/foto?url=${encodeURIComponent(u)}`,
  // sus códigos son números cortos, como muchos códigos viejos nuestros: los sin proveedor no se vinculan por código
  cruce: { esCodigo: (c) => /^\d{1,6}$/.test(c), vincularPorCodigo: false },
  porFoto: false,
  precio: "costo",
  // como en la web («054738») o como en la factura («54738»)
  normalizarCodigo: (c) => { const d = /^\s*\d+\s*$/.test(c) ? codigoDyg(c) : ""; return d && d.length <= 6 ? d : null; },
  ejemploCodigo: "54738",
  buscarCodigos: async (codigos) => {
    const r: Record<string, ArticuloCoronel | null | "error"> = {};
    for (let i = 0; i < codigos.length; i += 20) {
      const parte = codigos.slice(i, i + 20);
      try {
        const res = await fetch("/panel/proveedor/dyg", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ codigos: parte }) });
        const j = (await res.json().catch(() => ({}))) as { articulos?: Record<string, ArticuloDyg | null | { error: string }>; error?: string };
        if (!res.ok || !j.articulos) throw new Error(j.error ?? `DyG no respondió (${res.status})`);
        for (const c of parte) {
          const a = j.articulos[c];
          r[c] = a && "error" in a ? "error" : a ?? null;
        }
      } catch (e) {
        if (i === 0 && codigos.length <= 20) throw e;
        for (const c of parte) r[c] = "error";
      }
    }
    return r;
  },
  costoDe: (a) => (a.precioLista === null ? null : Math.round(a.precioLista * (1 - DESCUENTO_DYG) * 100) / 100),
};
