"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { Nota } from "@/componentes/panel/NotasArticulo";
import { useCargar } from "@/componentes/panel/useCargar";
import { normalizar, urlFoto } from "@/lib/formato";
import type { NotaArticulo } from "@/lib/supabase/database.types";

type NotaConArticulo = NotaArticulo & { productos: { sku: string; nombre: string; imagenes: { ruta_thumb: string; orden: number }[] } };

/** Todas mis notas internas, de todos los artículos. Se escriben en la ficha de cada uno. */
export default function PaginaNotas() {
  const [listas, setListas] = useState(false);
  const [q, setQ] = useState("");
  const { datos, error, recargar } = useCargar(async () => {
    const base = supabaseNavegador().from("notas_articulo").select("*,productos(sku,nombre,imagenes(ruta_thumb,orden))");
    const { data, error } = await (listas
      ? base.not("lista_en", "is", null).order("lista_en", { ascending: false }).limit(100)
      : base.is("lista_en", null).order("creado", { ascending: false }));
    if (error) throw error;
    return { listas, notas: data as unknown as NotaConArticulo[] };
  }, [listas]);

  const palabras = normalizar(q).split(/\s+/);
  const notas = datos?.listas === listas
    ? datos.notas.filter((n) => { const donde = normalizar(`${n.texto} ${n.productos.nombre} ${n.productos.sku}`); return palabras.every((p) => donde.includes(p)); })
    : null;
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div>
        <h1 className="text-xl font-semibold">Mis notas</h1>
        <p className="text-sm text-suave">Recordatorios de cada artículo. Solo las ves vos. Se agregan desde la ficha del artículo.</p>
      </div>
      <input type="search" className="campo" placeholder="Buscar por nota o artículo" aria-label="Buscar nota" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex gap-1.5">
        <button type="button" aria-pressed={!listas} onClick={() => setListas(false)} className={`chip py-1.5 ${!listas ? "chip-activo" : ""}`}>Pendientes</button>
        <button type="button" aria-pressed={listas} onClick={() => setListas(true)} className={`chip py-1.5 ${listas ? "chip-activo" : ""}`}>Listas</button>
      </div>
      {error ? <ErrorCarga error={error} reintentar={recargar} /> : !notas ? <p className="text-suave">Cargando…</p> : !notas.length ? (
        <p className="tarjeta p-8 text-center text-suave">{q.trim() ? "No hay notas con esa búsqueda." : listas ? "Todavía no marcaste ninguna como lista." : "No tenés notas pendientes."}</p>
      ) : (
        <ul className="space-y-2" data-testid="lista-notas">
          {notas.map((n) => {
            const foto = [...n.productos.imagenes].sort((a, b) => a.orden - b.orden)[0];
            return (
              <li key={n.id} className="tarjeta space-y-2 p-3">
                <Link href={`/panel/articulos/${n.producto_id}`} className="flex items-center gap-3 hover:underline">
                  <span className="size-12 shrink-0 overflow-hidden rounded-lg bg-crema">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {foto && <img src={urlFoto(foto.ruta_thumb)} alt="" className="size-full object-contain" loading="lazy" />}
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-medium">{n.productos.nombre}</span>
                    <span className="block font-mono text-xs text-suave">{n.productos.sku}</span>
                  </span>
                </Link>
                <Nota nota={n} recargar={recargar} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
