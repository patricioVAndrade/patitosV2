"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { copiar } from "@/lib/compartir";
import { urlFoto } from "@/lib/formato";

/**
 * Qué piden en las cartitas para Papá Noel de la web. Lo más importante: lo que NO está en el
 * catálogo, para pedírselo al proveedor cuanto antes.
 */
export default function PaginaCartitas() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [dias, setDias] = useState(60);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("resumen_cartitas", { p_dias: dias });
    if (error) throw error;
    return data;
  }, [dias]);

  async function copiarLista() {
    if (!datos) return;
    const texto = datos.textos.map((t) => `• ${t.texto}${t.veces > 1 ? ` (×${t.veces})` : ""}`).join("\n");
    if (await copiar(texto)) avisar("Lista copiada ✔ Pegala en el WhatsApp del proveedor");
  }

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return <p className="text-suave">Cargando…</p>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Cartitas para Papá Noel</h1>
        <p className="text-sm text-suave">Lo que piden en las cartitas que arman en la web (no se guardan nombres ni edades).</p>
      </div>
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">Últimos
          <select className="campo w-auto py-1" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
            {[7, 15, 30, 60, 365].map((d) => <option key={d} value={d}>{d} días</option>)}
          </select>
        </label>
        <p className="text-sm"><strong>{datos.total.toLocaleString("es-AR")}</strong> cartitas</p>
      </div>
      {datos.total === 0 ? (
        <p className="tarjeta p-6 text-center">Todavía no llegaron cartitas.</p>
      ) : (
        <>
          <section className="tarjeta space-y-3 border-amber-300 bg-amber-50 p-4" data-testid="cartitas-textos">
            <div>
              <h2 className="font-semibold">Lo que piden y no está en la web</h2>
              <p className="text-sm text-suave">Lo escribieron con sus palabras. Ideas para pedirle al proveedor (los más repetidos, primero).</p>
            </div>
            {datos.textos.length ? (
              <>
                <ul className="flex flex-wrap gap-1.5">
                  {datos.textos.map((t) => (
                    <li key={t.texto} className="rounded-full border border-borde bg-white px-3 py-1 text-sm">
                      {t.texto}{t.veces > 1 && <strong className="ml-1 text-coral">×{t.veces}</strong>}
                    </li>
                  ))}
                </ul>
                <button className="btn-claro w-full text-sm" onClick={copiarLista}>Copiar la lista para el proveedor</button>
              </>
            ) : (
              <p className="text-sm">Por ahora todo lo que piden está en la web.</p>
            )}
          </section>
          {datos.articulos.length > 0 && (
            <section className="space-y-2">
              <h2 className="font-semibold">Los más pedidos del local</h2>
              <p className="text-sm text-suave">Conviene tener stock de estos.</p>
              <ol className="tarjeta divide-y divide-borde" data-testid="mas-pedidos">
                {datos.articulos.map((a, i) => (
                  <li key={a.id}>
                    <Link href={`/panel/articulos/${a.id}`} className="flex items-center gap-3 p-2.5 text-sm hover:text-coral">
                      <span className="w-5 shrink-0 text-right text-suave">{i + 1}</span>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={urlFoto(a.ruta_thumb)} alt="" className="size-10 shrink-0 rounded-lg bg-crema object-contain" />
                      <span className="line-clamp-2 min-w-0 flex-1 leading-tight">{a.nombre}</span>
                      <span className="shrink-0 rounded-full bg-crema px-2 py-0.5 font-semibold">{a.veces}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </section>
          )}
        </>
      )}
    </div>
  );
}
