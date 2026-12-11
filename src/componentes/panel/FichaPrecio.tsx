"use client";
// Piezas compartidas de Consultar precio y Cobrar.
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { moneda, palabrasBusqueda, urlFoto } from "@/lib/formato";
import { conRecargo, valorCuota, type FormaPago } from "@/lib/mostrador";
import type { ConsultaMostrador } from "@/lib/supabase/database.types";

export type Encontrado = Extract<ConsultaMostrador, { encontrado: true }>;

/** Para los artículos cargados que no tienen código de barras: se buscan por nombre. */
export function BuscarPorNombre({ alElegir }: { alElegir: (sku: string) => void }) {
  const supabase = supabaseNavegador();
  const [texto, setTexto] = useState("");
  const [opciones, setOpciones] = useState<{ id: string; sku: string; nombre: string; precio: number | null }[]>([]);
  useEffect(() => {
    const palabras = palabrasBusqueda(texto).filter((p) => p.length > 1);
    if (!palabras.length) { setOpciones([]); return; }
    let vigente = true;
    const t = setTimeout(async () => {
      let q = supabase.from("productos").select("id,sku,nombre,precio").neq("estado", "archivado").order("nombre").limit(8);
      for (const p of palabras) q = q.ilike("busqueda", `%${p}%`);
      const { data } = await q;
      if (vigente) setOpciones(data ?? []);
    }, 250);
    return () => { vigente = false; clearTimeout(t); };
  }, [texto, supabase]);
  return (
    <div>
      <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="…o buscá por nombre (si no tiene código)" aria-label="Buscar por nombre" className="campo" />
      {opciones.length > 0 && (
        <ul className="mt-1 divide-y divide-borde overflow-hidden rounded-xl border border-borde bg-white" data-testid="por-nombre">
          {opciones.map((o) => (
            <li key={o.id}>
              <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-crema"
                onClick={() => { alElegir(o.sku); setTexto(""); setOpciones([]); }}>
                <span className="min-w-0 flex-1 leading-tight">{o.nombre} <span className="text-suave">· {o.sku}</span></span>
                <span className="shrink-0 font-semibold tabular-nums">{o.precio === null ? "Sin precio" : moneda(o.precio)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {texto.trim().length > 2 && opciones.length === 0 && <p className="mt-1 text-xs text-suave">No hay artículos con ese nombre.</p>}
    </div>
  );
}

/** El artículo escaneado, con el precio en grande y lo que sale con tarjeta. */
export function FichaPrecio({ p, formas, alCobrar, grande = false }: { p: Encontrado; formas: FormaPago[]; alCobrar?: () => void; grande?: boolean }) {
  const conRecargos = formas.filter((f) => f.recargo !== 0);
  return (
    <article className="tarjeta overflow-hidden" data-testid="ficha-precio">
      <div className="flex gap-3 p-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urlFoto(grande ? p.ruta_full ?? p.ruta_thumb : p.ruta_thumb)} alt="" className={`shrink-0 rounded-xl bg-crema object-contain ${grande ? "size-28 sm:size-44" : "size-24 sm:size-32"}`} />
        <div className="min-w-0 flex-1">
          <p className={`font-semibold leading-tight ${grande ? "text-xl" : "text-lg"}`}>{p.nombre}</p>
          <p className="text-sm text-suave">{p.marca ? `${p.marca} · ` : ""}{p.sku}</p>
          <p className="mt-1 flex flex-wrap gap-1 text-xs">
            {p.stock == null && p.disponibilidad === "agotado" && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">Figura agotado</span>}
            {p.stock == null && p.disponibilidad === "pocas" && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">Quedan pocas</span>}
            {p.stock != null
              ? <span data-testid="stock-ficha" className={`rounded-full px-2 py-0.5 ${p.stock === 0 ? "bg-red-100 text-red-800" : "bg-emerald-100 text-emerald-900"}`}>{p.stock === 0 ? "Sin unidades en el local" : `${p.stock} en el local`}</span>
              : <span className="rounded-full bg-crema px-2 py-0.5 text-suave">Stock sin contar</span>}
            {p.estado !== "publicado" && <span className="rounded-full bg-crema px-2 py-0.5">No está en la web</span>}
          </p>
        </div>
      </div>
      <div className="border-t border-borde bg-crema/60 px-3 py-3">
        {p.precio === null ? (
          <p className="text-lg font-semibold text-red-700">Sin precio cargado</p>
        ) : (
          <>
            <p className="text-sm text-suave">Precio de lista (efectivo, transferencia, débito)</p>
            <p className="flex items-baseline gap-3">
              <span className={`font-bold tabular-nums ${grande ? "text-6xl sm:text-7xl" : "text-5xl"}`} data-testid="precio">{moneda(p.precio)}</span>
              {p.en_oferta && p.precio_anterior && <span className="text-lg text-suave line-through">{moneda(p.precio_anterior)}</span>}
            </p>
            {conRecargos.length > 0 && (
              <ul className={`mt-3 max-w-md divide-y divide-borde ${grande ? "text-lg" : "text-sm"}`} data-testid="cuotas">
                {conRecargos.map((f) => {
                  const m = conRecargo(p.precio!, f.recargo);
                  return (
                    <li key={f.id} className="flex items-center justify-between gap-3 py-1.5">
                      <span className="leading-tight">
                        <span className="block text-suave">{f.nombre}</span>
                        {f.cuotas > 1 && <span className="block text-[0.8em] tabular-nums text-suave">{f.cuotas} cuotas de {moneda(valorCuota(m, f.cuotas))}</span>}
                      </span>
                      <span className="whitespace-nowrap font-semibold tabular-nums">{moneda(m)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 p-3">
        <Link href={`/panel/articulos/${p.id}`} className="btn-claro">Ver / editar</Link>
        {alCobrar && <button type="button" className="btn-primario" onClick={alCobrar}>Sumar a la cuenta</button>}
      </div>
    </article>
  );
}

