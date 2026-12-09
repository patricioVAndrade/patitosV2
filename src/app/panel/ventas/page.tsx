"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { mensajeError } from "@/lib/errores";
import { moneda } from "@/lib/formato";
import { hoyArgentina } from "@/lib/temporada";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });

/** Ventas guardadas desde el Mostrador, por día, con el total por forma de pago. */
export default function PaginaVentas() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [dia, setDia] = useState(() => hoyArgentina());
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("ventas_del_dia", { p_dia: dia });
    if (error) throw error;
    return data;
  }, [dia]);

  async function anular(id: number, total: number) {
    if (!confirm(`¿Anular esta venta de ${moneda(total)}?\n\nQueda en la lista tachada y no suma en el total.`)) return;
    const { error } = await supabase.rpc("anular_venta", { p_id: id });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Venta anulada");
    recargar();
  }

  const esHoy = dia === hoyArgentina();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">{esHoy ? "Ventas de hoy" : "Ventas"}</h1>
        <input type="date" className="campo w-auto py-1.5" value={dia} max={hoyArgentina()} onChange={(e) => e.target.value && setDia(e.target.value)} aria-label="Día" />
      </div>
      {error && !datos ? <ErrorCarga error={error} reintentar={recargar} /> : !datos ? <p className="text-suave">Cargando…</p> : (
        <>
          <section className="tarjeta p-4" data-testid="resumen-ventas">
            <p className="text-sm text-suave">{datos.cantidad} {datos.cantidad === 1 ? "venta" : "ventas"}</p>
            <p className="text-3xl font-bold tabular-nums">{moneda(datos.total)}</p>
            {datos.por_forma.length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-borde pt-3 text-sm">
                {datos.por_forma.map((f) => (
                  <li key={f.forma_pago} className="flex justify-between gap-2">
                    <span>{f.forma_pago} <span className="text-suave">({f.cantidad})</span></span>
                    <span className="font-semibold tabular-nums">{moneda(f.total)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-suave">Montos de la venta con el recargo de la tarjeta, antes del redondeo o descuento que se haga en la caja.</p>
          </section>

          {datos.ventas.length === 0 ? (
            <p className="tarjeta p-6 text-center">No hay ventas {esHoy ? "todavía" : "ese día"}.</p>
          ) : (
            <ul className="space-y-2" data-testid="lista-ventas">
              {datos.ventas.map((v) => (
                <li key={v.id} className={`tarjeta p-0 ${v.anulada ? "opacity-60" : ""}`}>
                  <details>
                    <summary className="flex cursor-pointer list-none items-center gap-3 p-3">
                      <span className="w-12 shrink-0 text-sm tabular-nums text-suave">{hora(v.fecha)}</span>
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block truncate">{v.items.map((i) => (i.cantidad > 1 ? `${i.cantidad}× ` : "") + i.nombre).join(", ")}</span>
                        <span className="block text-xs text-suave">{v.forma_pago}{v.quien ? ` · ${v.quien}` : ""}{v.anulada ? " · ANULADA" : ""}</span>
                      </span>
                      <span className={`shrink-0 font-semibold tabular-nums ${v.anulada ? "line-through" : ""}`}>{moneda(v.total)}</span>
                    </summary>
                    <div className="border-t border-borde p-3 text-sm">
                      <ul className="space-y-1">
                        {v.items.map((i, k) => (
                          <li key={k} className="flex justify-between gap-2">
                            <span className="min-w-0">{i.cantidad} × {i.nombre}{i.sku ? <span className="text-suave"> · {i.sku}</span> : null}</span>
                            <span className="shrink-0 tabular-nums">{moneda(i.precio * i.cantidad)}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2 flex justify-between border-t border-borde pt-2 text-suave">
                        <span>De lista {moneda(v.subtotal)}{v.recargo ? ` · +${v.recargo}%` : ""}{v.cuotas > 1 ? ` · ${v.cuotas} cuotas` : ""}</span>
                      </p>
                      {!v.anulada && <button className="btn-claro mt-2 w-full text-red-700" onClick={() => anular(v.id, v.total)}>Anular esta venta</button>}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Link href="/panel/mostrador" className="btn-primario w-full">Ir al mostrador</Link>
    </div>
  );
}
