"use client";
import { useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { moneda } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { comprimirFoto, subirFoto, borrarFotos } from "@/lib/imagenes";
import { articuloCoronel, bajarFotoCoronel, buscarCoronel, claveMarca, deAPocos, type ArticuloCoronel } from "@/lib/proveedores/coronel";
import type { Database } from "@/lib/supabase/database.types";

/** Lo que se sabe de cada renglón en la web de Coronel. */
export type EstadoCoronel =
  | { estado: "buscando" }
  | { estado: "ok"; a: ArticuloCoronel; elegido?: boolean }
  | { estado: "no" }
  | { estado: "error"; mensaje: string };

export const esDeCoronel = (proveedor: string | null | undefined) => /coronel/i.test(proveedor ?? "");
export const esDeDyg = (proveedor: string | null | undefined) => /^\s*d\s*(y|&)\s*g\b/i.test(proveedor ?? "");
/** El nombre de la web de donde vino un artículo. */
export const nombreWeb = (a: Pick<ArticuloCoronel, "fuente"> | undefined | null) => (a?.fuente === "dyg" ? "DyG" : "Coronel");

/** Pide a nuestro servidor que busque en la web de DyG (DyG no deja hacerlo desde el navegador). */
async function pedirDyg(cuerpo: { codigos: string[] } | { texto: string }) {
  const r = await fetch("/panel/proveedor/dyg", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) });
  const j = (await r.json().catch(() => ({}))) as { error?: string; articulos?: unknown };
  if (!r.ok || j.error) throw new Error(j.error ?? `La web de DyG no respondió (${r.status})`);
  return j.articulos;
}

/** Busca cada código en DyG, de a 4 por pedido (cada pedido entra y busca en su web). */
export async function buscarTodosDyg(codigos: string[], alLlegar: (codigo: string, e: EstadoCoronel) => void) {
  const tandas: string[][] = [];
  for (let i = 0; i < codigos.length; i += 4) tandas.push(codigos.slice(i, i + 4));
  await deAPocos(tandas, 2, async (tanda) => {
    try {
      const r = (await pedirDyg({ codigos: tanda })) as Record<string, ArticuloCoronel | null | { error: string }>;
      for (const c of tanda) {
        const x = r[c];
        if (x && "error" in x) alLlegar(c, { estado: "error", mensaje: x.error });
        else alLlegar(c, x ? { estado: "ok", a: x } : { estado: "no" });
      }
    } catch (e) {
      for (const c of tanda) alLlegar(c, { estado: "error", mensaje: mensajeError(e) });
    }
  });
}
export const buscarDyg = async (nombre: string) => ((await pedirDyg({ texto: nombre.replace(/^\*+\s*/, "").split(" ").slice(0, 4).join(" ") })) as ArticuloCoronel[]).slice(0, 6);

/** Busca cada código en Coronel, de a 4 a la vez, avisando a medida que llegan. */
export async function buscarTodos(codigos: string[], alLlegar: (codigo: string, e: EstadoCoronel) => void) {
  await deAPocos(codigos, 4, async (codigo) => {
    try {
      const a = await articuloCoronel(codigo);
      alLlegar(codigo, a ? { estado: "ok", a } : { estado: "no" });
    } catch (e) {
      alLlegar(codigo, { estado: "error", mensaje: mensajeError(e) });
    }
  });
}

/** Debajo de cada renglón: la foto y los datos de Coronel, o que no se encontró (con búsqueda por nombre). */
export function InfoCoronel({ e, nombre, elegir, proveedor = "Coronel" }: { e: EstadoCoronel | undefined; nombre: string; elegir: (a: ArticuloCoronel) => void; proveedor?: string }) {
  const dyg = esDeDyg(proveedor);
  const [buscando, setBuscando] = useState(false);
  const [opciones, setOpciones] = useState<ArticuloCoronel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!e) return null;

  async function porNombre() {
    setBuscando(true); setError(null);
    try { setOpciones(dyg ? await buscarDyg(nombre) : await buscarCoronel(nombre, 6)); } catch (x) { setError(mensajeError(x)); } finally { setBuscando(false); }
  }

  if (e.estado === "buscando") return <p className="text-xs text-suave" data-testid="coronel-info">Buscando en {proveedor}…</p>;
  if (e.estado === "ok") {
    const a = e.a;
    return (
      <div className="flex items-center gap-2 rounded-lg bg-emerald-50 p-1.5 text-xs text-emerald-900" data-testid="coronel-info">
        {a.fotos[0] ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={a.fotos[0]} alt="" className="size-12 shrink-0 rounded-md bg-white object-contain" loading="lazy" />
        ) : <span className="grid size-12 shrink-0 place-items-center rounded-md bg-white text-[10px] text-suave">sin foto</span>}
        <span className="min-w-0 flex-1">
          <span className="block font-medium">✔ {proveedor}{e.elegido ? ` (elegido: ${a.codigo})` : ""}{claveMarca(a.marca) ? ` · ${a.marca}` : ""} · lista {a.precioLista ? moneda(a.precioLista) : "sin precio"}</span>
          <span className="block">
            {a.barras.length ? `${a.barras.length} ${a.barras.length === 1 ? "código de barras" : "códigos de barras"}` : "sin código de barras"}
            {a.modelos.length > 0 && ` · modelos: ${a.modelos.map((m) => m.nombre).join(", ")}`}
            {a.fotos.length > 1 && ` · ${a.fotos.length} fotos`}
          </span>
        </span>
      </div>
    );
  }
  return (
    <div className="space-y-1.5 rounded-lg bg-amber-50 p-1.5 text-xs text-amber-900" data-testid="coronel-info">
      <p>
        {e.estado === "no" ? `No se encontró en ${proveedor} por el código (puede estar oculto o sin stock).` : `No se pudo consultar ${proveedor}: ${e.mensaje}`}{" "}
        {!opciones && <button type="button" className="font-medium underline" disabled={buscando} onClick={porNombre}>{buscando ? "Buscando…" : "Buscar por nombre"}</button>}
      </p>
      {error && <p className="text-red-700">{error}</p>}
      {opciones && (opciones.length === 0 ? <p>No hay nada parecido en {proveedor}.</p> : (
        <ul className="space-y-1" data-testid="coronel-opciones">
          {opciones.map((o) => (
            <li key={o.codigo}>
              <button type="button" onClick={() => elegir(o)} className="flex w-full items-center gap-2 rounded-md bg-white p-1 text-left text-tinta hover:ring-1 hover:ring-coral">
                {o.fotos[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={o.fotos[0]} alt="" className="size-10 shrink-0 rounded object-contain" loading="lazy" />
                ) : <span className="size-10 shrink-0 rounded bg-crema" />}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 leading-tight">{o.nombre}</span>
                  <span className="text-suave">{o.codigo} · lista {o.precioLista ? moneda(o.precioLista) : "—"}</span>
                </span>
                <span className="shrink-0 font-medium text-coral">Es este</span>
              </button>
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}

/**
 * Trae las fotos de Coronel a los artículos que no tienen ninguna: las baja nuestro servidor, se
 * comprimen y se marcan como cualquier foto, y quedan en el orden de Coronel (hasta 4).
 */
export async function traerFotos(
  supabase: SupabaseClient<Database>,
  pedidos: { producto_id: string; fotos: string[] }[],
  progreso: (hechas: number, total: number) => void,
): Promise<{ fotos: number; fallidas: number; motivo: string | null }> {
  let fotos = 0, fallidas = 0, hechas = 0;
  let motivo: string | null = null;
  const total = pedidos.length;
  for (const p of pedidos) {
    const subidas: { ruta_thumb: string; ruta_full: string; ancho: number; alto: number }[] = [];
    const huellas: { ruta_thumb: string; huella: string }[] = [];
    for (const url of p.fotos.slice(0, 4)) {
      try {
        const comprimida = await comprimirFoto(await bajarFotoCoronel(url));
        URL.revokeObjectURL(comprimida.previa);
        const s = await subirFoto(supabase, comprimida);
        subidas.push(s);
        huellas.push({ ruta_thumb: s.ruta_thumb, huella: comprimida.huella });
      } catch (e) {
        fallidas++;
        motivo ??= mensajeError(e);
      }
    }
    if (subidas.length) {
      const { error } = await supabase.from("imagenes").insert(subidas.map((s, orden) => ({ producto_id: p.producto_id, ...s, orden })));
      if (error) { await borrarFotos(supabase, subidas.flatMap((s) => [s.ruta_thumb, s.ruta_full])); fallidas += subidas.length; }
      else {
        fotos += subidas.length;
        await supabase.rpc("guardar_huellas", { p_datos: huellas });
      }
    }
    progreso(++hechas, total);
  }
  return { fotos, fallidas, motivo };
}
