"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { copiar } from "@/lib/compartir";
import { urlFoto } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { agruparParecidos } from "@/lib/parecidos";
import { descargarExcel, FORMATO_PESOS } from "@/lib/excel";
import { diasDesde, leerAjustes, temporadaDeHoy } from "@/lib/temporada";
import type { DetalleCartitas } from "@/lib/supabase/database.types";

const STOCK = { disponible: "Hay", pocas: "Quedan pocas", agotado: "Agotado" } as const;

/** Agrupa lo que escribieron parecido («pelota de futbol», «pelotas de fútbol»), sumando las veces. */
function agruparTextos(textos: { texto: string; veces: number }[]) {
  return agruparParecidos(textos, (t) => t.texto)
    .map((g) => ({ nombre: g.nombre, veces: g.items.reduce((n, t) => n + t.veces, 0), variantes: g.items.map((t) => t.texto) }))
    .sort((a, b) => b.veces - a.veces || a.nombre.localeCompare(b.nombre));
}

/**
 * Qué piden en las cartitas de la web (Papá Noel y Reyes Magos). Lo más importante: lo que NO está en el
 * catálogo, para pedírselo al proveedor cuanto antes.
 */
export default function PaginaCartitas() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [dias, setDias] = useState(60);
  const [deReyes, setDeReyes] = useState<number | null>(null); // en Reyes: días desde que empezó
  const [descargando, setDescargando] = useState(false);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("resumen_cartitas", { p_dias: dias });
    if (error) throw error;
    return data;
  }, [dias]);

  // En Reyes se arranca mostrando solo las de Reyes; las de Navidad siguen eligiendo más días
  useEffect(() => {
    void supabase.from("v_web").select("temporada,aviso").maybeSingle().then(({ data }) => {
      const { temporada } = leerAjustes(data);
      if (temporadaDeHoy(temporada) !== "reyes") return;
      const n = diasDesde(temporada.reyes.desde);
      if (n > 60) return; // prendida a mano fuera de fecha
      setDeReyes(n);
      setDias(n);
    });
  }, [supabase]);

  async function excel() {
    setDescargando(true);
    try {
      const { data, error } = await supabase.rpc("cartitas_detalle", { p_dias: dias });
      if (error) throw error;
      const d = data as DetalleCartitas;
      const grupos = agruparTextos(d.textos);
      await descargarExcel(`${dias === deReyes ? "cartitas reyes" : "cartitas"} ultimos ${dias} dias`, [
        {
          nombre: "No están en el local",
          columnas: [{ titulo: "Lo que piden (agrupado)", ancho: 40 }, { titulo: "Veces", ancho: 8 }, { titulo: "Cómo lo escribieron", ancho: 70 }, { titulo: "Notas", ancho: 30 }],
          filas: grupos.map((g) => [g.nombre, g.veces, g.variantes.length > 1 ? g.variantes.join(" · ") : null, null]),
        },
        {
          nombre: "En el local",
          columnas: [{ titulo: "Artículo", ancho: 48 }, { titulo: "SKU", ancho: 12 }, { titulo: "Veces pedido", ancho: 12 }, { titulo: "Cómo está en la web", ancho: 18 },
            { titulo: "Precio", ancho: 12, formato: FORMATO_PESOS }, { titulo: "Marca", ancho: 18 }, { titulo: "Categoría", ancho: 18 }, { titulo: "Stock en el local", ancho: 16 }, { titulo: "Pedir cantidad", ancho: 14 }],
          filas: d.articulos.map((a) => [a.nombre, a.sku, a.veces, a.estado === "publicado" ? STOCK[a.disponibilidad] : "No está en la web", a.precio, a.marca, a.categoria, null, null]),
        },
      ]);
    } catch (e) {
      avisar(`No se pudo armar el Excel: ${mensajeError(e)}`, "error");
    } finally {
      setDescargando(false);
    }
  }

  async function copiarLista() {
    if (!datos) return;
    const texto = agruparTextos(datos.textos).map((t) => `• ${t.nombre}${t.veces > 1 ? ` (×${t.veces})` : ""}`).join("\n");
    if (await copiar(texto)) avisar("Lista copiada ✔ Pegala en el WhatsApp del proveedor");
  }

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return <p className="text-suave">Cargando…</p>;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Cartitas de los chicos</h1>
        <p className="text-sm text-suave">Lo que piden a Papá Noel y a los Reyes en las cartitas que arman en la web (no se guardan nombres ni edades).</p>
      </div>
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">Últimos
          <select className="campo w-auto py-1" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
            {[...new Set([...(deReyes ? [deReyes] : []), 7, 15, 30, 60, 365])].map((d) => <option key={d} value={d}>{d} {d === 1 ? "día" : "días"}{d === deReyes ? " (Reyes)" : ""}</option>)}
          </select>
        </label>
        <p className="text-sm"><strong>{datos.total.toLocaleString("es-AR")}</strong> cartitas</p>
      </div>
      {datos.total > 0 && (
        <button className="btn-claro w-full" disabled={descargando} onClick={excel}>
          {descargando ? "Armando el Excel…" : "⬇ Descargar Excel para editar"}
        </button>
      )}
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
                  {agruparTextos(datos.textos).map((t) => (
                    <li key={t.nombre} className="rounded-full border border-borde bg-white px-3 py-1 text-sm" title={t.variantes.length > 1 ? `Lo escribieron: ${t.variantes.join(" · ")}` : undefined}>
                      {t.nombre}{t.veces > 1 && <strong className="ml-1 text-coral">×{t.veces}</strong>}
                      {t.variantes.length > 1 && <span className="ml-1 text-xs text-suave">({t.variantes.length} formas)</span>}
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
