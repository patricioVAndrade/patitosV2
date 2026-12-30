"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { Nota } from "@/componentes/panel/NotasArticulo";
import { useCargar } from "@/componentes/panel/useCargar";
import { normalizar, urlFoto } from "@/lib/formato";

/** Las notas internas, de todos los artículos. Se escriben en la ficha de cada uno. */
export default function PaginaNotas() {
  const [resueltas, setResueltas] = useState(false);
  const [q, setQ] = useState("");
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("notas_lista", { p_resueltas: resueltas });
    if (error) throw error;
    return { resueltas, notas: data };
  }, [resueltas]);

  const palabras = normalizar(q).split(/\s+/);
  const notas = datos?.resueltas === resueltas
    ? datos.notas.filter((n) => { const donde = normalizar(`${n.texto} ${n.nombre} ${n.sku}`); return palabras.every((p) => donde.includes(p)); })
    : null;
  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div>
        <h1 className="text-xl font-semibold">Notas internas</h1>
        <p className="text-sm text-suave">Las ve todo el personal y las toma cualquiera. Se agregan desde la ficha del artículo.</p>
      </div>
      <input type="search" className="campo" placeholder="Buscar por nota o artículo" aria-label="Buscar nota" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex gap-1.5">
        <button type="button" aria-pressed={!resueltas} onClick={() => setResueltas(false)} className={`chip py-1.5 ${!resueltas ? "chip-activo" : ""}`}>Pendientes</button>
        <button type="button" aria-pressed={resueltas} onClick={() => setResueltas(true)} className={`chip py-1.5 ${resueltas ? "chip-activo" : ""}`}>Resueltas</button>
      </div>
      {error ? <ErrorCarga error={error} reintentar={recargar} /> : !notas ? <p className="text-suave">Cargando…</p> : !notas.length ? (
        <p className="tarjeta p-8 text-center text-suave">{q.trim() ? "No hay notas con esa búsqueda." : resueltas ? "Todavía no se resolvió ninguna." : "No hay notas pendientes."}</p>
      ) : (
        <ul className="space-y-2" data-testid="lista-notas">
          {notas.map((n) => (
              <li key={n.id} className="tarjeta space-y-2 p-3">
                <Link href={`/panel/articulos/${n.producto_id}`} className="flex items-center gap-3 hover:underline">
                  <span className="size-12 shrink-0 overflow-hidden rounded-lg bg-crema">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {n.ruta_thumb && <img src={urlFoto(n.ruta_thumb)} alt="" className="size-full object-contain" loading="lazy" />}
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="block font-medium">{n.nombre}</span>
                    <span className="block font-mono text-xs text-suave">{n.sku}</span>
                  </span>
                </Link>
                <Nota nota={n} recargar={recargar} />
              </li>
          ))}
        </ul>
      )}
    </div>
  );
}
