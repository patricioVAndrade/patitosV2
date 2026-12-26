"use client";
import { useAlturaRecordada, useRecordado } from "@/componentes/panel/recordar";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { mensajeError } from "@/lib/errores";
import { moneda } from "@/lib/formato";
import { giftLinda } from "@/lib/giftcards/codigo";
import { hoyArgentina } from "@/lib/temporada";
import { descargarExcel, FORMATO_PESOS } from "@/lib/excel";
import { FacturaVenta, useArca } from "@/componentes/panel/FacturaVenta";
import { nombreComprobante, numeroComprobante } from "@/lib/arca/comun";
import type { Comprobante, VentaDelDia, VentasPeriodo } from "@/lib/supabase/database.types";

const ZONA = "America/Argentina/Buenos_Aires";
const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
/** Cómo se pagó: «Gift card + Efectivo», «Fiado a Ana»… */
const comoPago = (v: VentaDelDia) => {
  const resto = v.persona ? `Fiado a ${v.persona}` : v.forma_pago;
  return v.gift_card && resto !== "Gift card" ? `Gift card + ${resto}` : resto;
};
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: ZONA });
const fechaLarga = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: ZONA });
/** "2026-12-10" → "10/12/2026" */
const diaLindo = (d: string) => d.split("-").reverse().join("/");

/** Suma días a una fecha "AAAA-MM-DD". */
function mover(d: string, dias: number): string {
  const f = new Date(`${d}T12:00:00Z`);
  f.setUTCDate(f.getUTCDate() + dias);
  return f.toISOString().slice(0, 10);
}

function atajos(hoy: string) {
  const f = new Date(`${hoy}T12:00:00Z`);
  const diaSemana = (f.getUTCDay() + 6) % 7; // lunes = 0
  const primeroMes = `${hoy.slice(0, 8)}01`;
  const finMesPasado = mover(primeroMes, -1);
  return [
    { texto: "Hoy", desde: hoy, hasta: hoy },
    { texto: "Ayer", desde: mover(hoy, -1), hasta: mover(hoy, -1) },
    { texto: "Esta semana", desde: mover(hoy, -diaSemana), hasta: hoy },
    { texto: "Este mes", desde: primeroMes, hasta: hoy },
    { texto: "Mes pasado", desde: `${finMesPasado.slice(0, 8)}01`, hasta: finMesPasado },
  ];
}

/** De qué se compone lo que entró en la caja (un fiado entra cuando se paga; una gift card, cuando se vende). */
function renglonesCaja(d: VentasPeriodo): [string, number][] {
  return [
    ["Ventas cobradas", d.caja.ventas],
    ...d.pagos_fiados.map((f): [string, number] => [`Pagos de fiados · ${f.forma_pago} (${f.cantidad})`, f.total]),
    ...d.gift_vendidas.map((f): [string, number] => [`Gift cards vendidas · ${f.forma_pago} (${f.cantidad})`, f.total]),
    ...(d.caja.vueltos ? [["Devuelto de gift cards", -d.caja.vueltos] as [string, number]] : []),
  ];
}

/** Ventas guardadas desde «Cobrar»: un día o un período, con descarga en Excel. */
export default function PaginaVentas() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const hoy = hoyArgentina();
  // las fechas elegidas se recuerdan en el día (al otro día vuelve a «hoy»)
  const [desde, setDesde] = useRecordado(`ventas.desde.${hoy}`, hoy);
  const [hasta, setHasta] = useRecordado(`ventas.hasta.${hoy}`, hoy);
  const [descargando, setDescargando] = useState(false);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("ventas_periodo", { p_desde: desde, p_hasta: hasta });
    if (error) throw error;
    return data;
  }, [desde, hasta]);
  // las facturas de esas ventas, aparte: si fallan, las ventas se ven igual
  const arca = useArca();
  const { datos: comprobantes, recargar: recargarFacturas } = useCargar(async (): Promise<Comprobante[]> => {
    const ids = datos?.ventas.map((v) => v.id) ?? [];
    if (!ids.length) return [];
    const { data, error } = await supabase.from("comprobantes").select("*").gte("venta_id", Math.min(...ids)).lte("venta_id", Math.max(...ids)).order("id");
    if (error) throw error;
    return data;
  }, [datos]);
  const facturasDe = (id: number) => comprobantes?.filter((c) => c.venta_id === id) ?? [];
  const resumenFacturas = (id: number) => {
    const cs = facturasDe(id).filter((c) => c.estado !== "rechazada" && !c.anulada && c.tipo === 11);
    return cs.map((c) => `${c.estado === "emitida" ? "Factura C" : "Factura sin terminar"}${c.ambiente === "prueba" ? " (prueba)" : ""}`).join(" · ");
  };

  async function anular(id: number, total: number) {
    if (!await confirmar(`¿Anular esta venta de ${moneda(total)}?\n\nQueda en la lista tachada y no suma en el total. Si fue fiado, sale de la cuenta; si usó una gift card, vuelve a valer.`)) return;
    const { error } = await supabase.rpc("anular_venta", { p_id: id });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Venta anulada");
    recargar();
  }

  async function excel(d: VentasPeriodo) {
    setDescargando(true);
    try {
      const nombre = d.desde === d.hasta ? `ventas ${d.desde}` : `ventas ${d.desde} a ${d.hasta}`;
      await descargarExcel(nombre, [
        {
          nombre: "Resumen",
          columnas: [{ titulo: "Dato", ancho: 28 }, { titulo: "Valor", ancho: 18 }],
          filas: [
            ["Desde", diaLindo(d.desde)], ["Hasta", diaLindo(d.hasta)],
            ["Ventas", d.cantidad], ["Artículos vendidos (unidades)", d.unidades], ["Total vendido", d.total], ["Entró en la caja", d.caja.total],
            [null, null], ["Por forma de pago", null],
            ...d.por_forma.map((f) => [`${f.forma_pago} (${f.cantidad})`, f.total] as (string | number)[]),
            [null, null], ["Lo que entró en la caja", null],
            ...renglonesCaja(d).map(([t, m]) => [t, m] as (string | number)[]),
          ],
        },
        {
          nombre: "Artículos vendidos",
          columnas: [{ titulo: "Artículo", ancho: 48 }, { titulo: "SKU", ancho: 12 }, { titulo: "Cantidad", ancho: 10 }, { titulo: "Total de lista", ancho: 16, formato: FORMATO_PESOS }],
          filas: d.articulos.map((a) => [a.nombre, a.sku || null, a.cantidad, a.total]),
        },
        {
          nombre: "Ventas",
          columnas: [{ titulo: "Fecha", ancho: 12 }, { titulo: "Hora", ancho: 8 }, { titulo: "Forma de pago", ancho: 20 }, { titulo: "Cuotas", ancho: 8 },
            { titulo: "Recargo %", ancho: 10 }, { titulo: "De lista", ancho: 14, formato: FORMATO_PESOS }, { titulo: "Total", ancho: 14, formato: FORMATO_PESOS },
            { titulo: "Cobró", ancho: 18 }, { titulo: "Estado", ancho: 10 }, { titulo: "Fiado a", ancho: 20 }, { titulo: "Gift card", ancho: 14 }, { titulo: "Pagó la gift card", ancho: 16, formato: FORMATO_PESOS },
            { titulo: "Devuelto", ancho: 12, formato: FORMATO_PESOS }, { titulo: "Factura", ancho: 34 }, { titulo: "Artículos", ancho: 60 }],
          filas: d.ventas.map((v) => [fechaLarga(v.fecha), hora(v.fecha), v.forma_pago, v.cuotas, v.recargo, v.subtotal, v.total, v.quien ?? null,
            v.anulada ? "ANULADA" : "OK", v.persona, v.gift_card && giftLinda(v.gift_card), v.gift_monto || null, v.gift_vuelto || null,
            facturasDe(v.id).filter((c) => c.estado === "emitida" && c.ambiente === "real").map((c) => `${nombreComprobante(c.tipo)} ${numeroComprobante(c.punto_venta, c.numero!)}`).join(", ") || null, v.items.map((i) => `${i.cantidad} × ${i.nombre}`).join(", ")]),
        },
        {
          nombre: "Detalle",
          columnas: [{ titulo: "Fecha", ancho: 12 }, { titulo: "Hora", ancho: 8 }, { titulo: "Venta n.º", ancho: 10 }, { titulo: "Artículo", ancho: 48 }, { titulo: "SKU", ancho: 12 },
            { titulo: "Cantidad", ancho: 10 }, { titulo: "Precio de lista", ancho: 16, formato: FORMATO_PESOS }, { titulo: "Subtotal", ancho: 14, formato: FORMATO_PESOS },
            { titulo: "Forma de pago", ancho: 20 }, { titulo: "Estado", ancho: 10 }],
          filas: d.ventas.flatMap((v) => v.items.map((i) => [fechaLarga(v.fecha), hora(v.fecha), v.id, i.nombre, i.sku ?? null, i.cantidad, i.precio, i.precio * i.cantidad,
            v.forma_pago, v.anulada ? "ANULADA" : "OK"])),
        },
      ]);
    } catch (e) {
      avisar(`No se pudo armar el Excel: ${mensajeError(e)}`, "error");
    } finally {
      setDescargando(false);
    }
  }

  const unDia = desde === hasta;
  const titulo = unDia ? (desde === hoy ? "Ventas de hoy" : `Ventas del ${diaLindo(desde)}`) : `Ventas del ${diaLindo(desde)} al ${diaLindo(hasta)}`;

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Ventas</h1>

      <section className="tarjeta space-y-3 p-3" aria-label="Período">
        <div className="flex flex-wrap gap-1.5">
          {atajos(hoy).map((a) => (
            <button key={a.texto} type="button" onClick={() => { setDesde(a.desde); setHasta(a.hasta); }}
              className={`rounded-full border px-3 py-1 text-sm ${desde === a.desde && hasta === a.hasta ? "border-coral bg-coral text-white" : "border-borde bg-white"}`}>
              {a.texto}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label><span className="etiqueta-campo">Desde</span>
            <input type="date" className="campo" value={desde} max={hoy} onChange={(e) => { const v = e.target.value; if (!v) return; setDesde(v); if (v > hasta) setHasta(v); }} /></label>
          <label><span className="etiqueta-campo">Hasta</span>
            <input type="date" className="campo" value={hasta} min={desde} max={hoy} onChange={(e) => { const v = e.target.value; if (v) setHasta(v); }} /></label>
        </div>
      </section>

      {error && !datos ? <ErrorCarga error={error} reintentar={recargar} /> : !datos ? <p className="text-suave">Cargando…</p> : (
        <>
          <section className="tarjeta p-4" data-testid="resumen-ventas">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-sm font-medium">{titulo}</p>
                <p className="text-3xl font-bold tabular-nums">{moneda(datos.total)}</p>
                <p className="text-sm text-suave">{datos.cantidad} {datos.cantidad === 1 ? "venta" : "ventas"} · {datos.unidades} {datos.unidades === 1 ? "artículo" : "artículos"}</p>
              </div>
              <button className="btn-claro" disabled={descargando || datos.ventas.length === 0} onClick={() => excel(datos)}>
                {descargando ? "Armando…" : "⬇ Descargar Excel"}
              </button>
            </div>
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
            {(datos.caja.total !== datos.total || datos.pagos_fiados.length > 0) && (
              <div className="mt-3 border-t border-borde pt-3 text-sm" data-testid="caja">
                <p className="flex justify-between gap-2 font-semibold"><span>Entró en la caja</span><span className="tabular-nums">{moneda(datos.caja.total)}</span></p>
                <ul className="mt-1 space-y-1 text-suave">
                  {renglonesCaja(datos).map(([t, m]) => <li key={t} className="flex justify-between gap-2"><span>{t}</span><span className="tabular-nums">{m < 0 ? "−" : ""}{moneda(Math.abs(m))}</span></li>)}
                </ul>
                <p className="mt-1 text-xs text-suave">Sin lo fiado, que entra cuando lo pagan. Las gift cards entran cuando se venden.</p>
              </div>
            )}
            {!unDia && datos.por_dia.length > 1 && (
              <details className="mt-3 border-t border-borde pt-3 text-sm">
                <summary className="cursor-pointer font-medium">Por día</summary>
                <ul className="mt-2 space-y-1">
                  {datos.por_dia.map((d) => (
                    <li key={d.dia} className="flex justify-between gap-2">
                      <button type="button" className="underline-offset-2 hover:underline" onClick={() => { setDesde(d.dia); setHasta(d.dia); }}>{diaLindo(d.dia)} <span className="text-suave">({d.cantidad})</span></button>
                      <span className="tabular-nums">{moneda(d.total)}</span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            <p className="mt-3 text-xs text-suave">Montos de la venta con el recargo de la tarjeta, antes del redondeo o descuento que se haga en la caja.</p>
          </section>

          {datos.articulos.length > 0 && (
            <details className="tarjeta p-0" data-testid="articulos-vendidos">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 p-4">
                <span className="font-semibold">Artículos vendidos</span>
                <span className="text-sm text-suave">{datos.articulos.length} distintos</span>
              </summary>
              <ul className="divide-y divide-borde border-t border-borde text-sm">
                {datos.articulos.map((a, k) => (
                  <li key={k} className="flex items-center justify-between gap-2 px-4 py-2">
                    <span className="min-w-0"><strong className="tabular-nums">{a.cantidad} ×</strong> {a.nombre}{a.sku ? <span className="text-suave"> · {a.sku}</span> : null}</span>
                    <span className="shrink-0 tabular-nums">{moneda(a.total)}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}

          {datos.ventas.length === 0 ? (
            <p className="tarjeta p-6 text-center">No hay ventas {desde === hoy && unDia ? "todavía" : unDia ? "ese día" : "en esas fechas"}.</p>
          ) : (
            <ul className="space-y-2" data-testid="lista-ventas">
              {datos.ventas.map((v) => (
                <li key={v.id} className={`tarjeta p-0 ${v.anulada ? "opacity-60" : ""}`}>
                  <details>
                    <summary className="flex cursor-pointer list-none items-center gap-3 p-3">
                      <span className="w-12 shrink-0 text-sm tabular-nums text-suave">{unDia ? hora(v.fecha) : <>{fechaCorta(v.fecha)}<br />{hora(v.fecha)}</>}</span>
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block truncate">{v.items.map((i) => (i.cantidad > 1 ? `${i.cantidad}× ` : "") + i.nombre).join(", ")}</span>
                        <span className="block text-xs text-suave">{comoPago(v)}{v.quien ? ` · ${v.quien}` : ""}{v.anulada ? " · ANULADA" : ""}{resumenFacturas(v.id) && ` · ${resumenFacturas(v.id)}`}</span>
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
                      {v.gift_card && <p className="text-suave">Gift card {giftLinda(v.gift_card)}: pagó {moneda(v.gift_monto)}{v.gift_vuelto ? ` y se devolvió ${moneda(v.gift_vuelto)}` : ""}</p>}
                      <FacturaVenta venta={v} arca={arca} comprobantes={facturasDe(v.id)} alCambiar={recargarFacturas} />
                      {!v.anulada && <button className="btn-claro mt-2 w-full text-red-700" onClick={() => anular(v.id, v.total)}>Anular esta venta</button>}
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Link href="/panel/cobrar" className="btn-primario w-full">Ir a Cobrar</Link>
    </div>
  );
}
