"use client";
import { useEffect, useRef, useState } from "react";
import { useCargar } from "@/componentes/panel/useCargar";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { moneda, montoEscrito } from "@/lib/formato";
import { hoyArgentina } from "@/lib/temporada";
import type { PagoMP } from "@/lib/mercadoPago";

type Respuesta = { pagos?: PagoMP[]; incompleto?: boolean; sinConectar?: boolean; error?: string };
const ZONA = "America/Argentina/Buenos_Aires";
const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: ZONA });
const dia = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: ZONA });
const haceDias = (n: number) => hoyArgentina(new Date(Date.now() - n * 24 * 3600_000));
const PERIODOS = [["Hoy", 0, 0], ["Ayer", 1, 1], ["7 días", 6, 0], ["30 días", 29, 0]] as const;
const ESTADO = {
  acreditado: ["Acreditado", "bg-emerald-100 text-emerald-900"], pendiente: ["Pendiente", "bg-amber-100 text-amber-900"],
  rechazado: ["Rechazado", "bg-red-100 text-red-800"], devuelto: ["Devuelto", "bg-red-100 text-red-800"],
} as const;

/** Lo que va entrando a Mercado Pago (transferencias, QR, posnet y links). Solo se mira: se actualiza solo cada 30 segundos. */
export default function PaginaMercadoPago() {
  const [periodo, setPeriodo] = useState(0);
  const [monto, setMonto] = useState("");
  const [actualizado, setActualizado] = useState<Date | null>(null);
  const [nuevos, setNuevos] = useState<Set<string>>(new Set());
  const vistos = useRef<{ periodo: number; ids: Set<string> } | null>(null);
  const [, desde, hasta] = PERIODOS[periodo]!;

  const { datos, error, cargando, recargar } = useCargar(async () => {
    const r = await fetch(`/panel/mercado-pago/pagos?desde=${haceDias(desde)}&hasta=${haceDias(hasta)}`, { cache: "no-store" });
    const d = (await r.json().catch(() => ({ error: "No se pudo consultar Mercado Pago." }))) as Respuesta;
    if (d.error) throw new Error(d.error);
    const ids = new Set((d.pagos ?? []).filter((p) => p.estado === "acreditado").map((p) => p.id));
    // se marcan los que aparecieron con la pantalla abierta
    const antes = vistos.current?.periodo === periodo ? vistos.current.ids : null;
    setNuevos((n) => (antes ? new Set([...n, ...[...ids].filter((id) => !antes.has(id))]) : new Set()));
    vistos.current = { periodo, ids };
    setActualizado(new Date());
    return d;
  }, [periodo]);

  useEffect(() => {
    if (hasta !== 0 || datos?.sinConectar) return; // un día que ya pasó no cambia
    const i = setInterval(() => { if (document.visibilityState === "visible") void recargar(); }, 30_000);
    const alVolver = () => { if (document.visibilityState === "visible") void recargar(); };
    document.addEventListener("visibilitychange", alVolver);
    return () => { clearInterval(i); document.removeEventListener("visibilitychange", alVolver); };
  }, [recargar, hasta, datos?.sinConectar]);

  const buscado = montoEscrito(monto);
  const pagos = (datos?.pagos ?? []).filter((p) => !buscado || Math.floor(p.monto) === Math.floor(buscado));
  const acreditados = (datos?.pagos ?? []).filter((p) => p.estado === "acreditado");

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <h1 className="text-xl font-semibold">Pagos de Mercado Pago</h1>
      {datos?.sinConectar ? (
        <section className="tarjeta space-y-2 p-5" data-testid="mp-sin-conectar">
          <h2 className="font-semibold">Falta conectar la cuenta</h2>
          <p className="text-suave">Cuando se cargue la clave de Mercado Pago en Cloudflare, acá van a aparecer las transferencias y los cobros a medida que entran.</p>
        </section>
      ) : (
        <>
          <section className="tarjeta space-y-3 p-3">
            <div className="flex flex-wrap gap-1.5">
              {PERIODOS.map(([t], i) => <button key={t} type="button" aria-pressed={periodo === i} onClick={() => setPeriodo(i)} className={`chip py-1.5 ${periodo === i ? "chip-activo" : ""}`}>{t}</button>)}
            </div>
            <div className="flex items-end justify-between gap-2">
              <div data-testid="mp-total">
                <p className="text-3xl font-bold tabular-nums">{datos ? moneda(acreditados.reduce((s, p) => s + p.monto, 0)) : "—"}</p>
                <p className="text-sm text-suave">{datos ? `${acreditados.length} ${acreditados.length === 1 ? "pago acreditado" : "pagos acreditados"}` : "Consultando…"}</p>
              </div>
              <button className="btn-claro" disabled={cargando} onClick={recargar}>{cargando ? "Buscando…" : "Actualizar"}</button>
            </div>
            <input className="campo" inputMode="decimal" autoComplete="off" placeholder="Buscar por monto. Ej.: 12.500" aria-label="Buscar por monto" value={monto} onChange={(e) => setMonto(e.target.value)} />
          </section>
          {error ? <ErrorCarga error={error} reintentar={recargar} /> : null}
          {datos && (
            <>
              {pagos.length === 0 ? (
                <p className="tarjeta p-6 text-center">{buscado ? `No aparece ningún pago de ${moneda(buscado)}. Una transferencia puede tardar unos minutos.` : "No entró ningún pago en esas fechas."}</p>
              ) : (
                <ul className="tarjeta divide-y divide-borde p-0" data-testid="mp-lista">
                  {pagos.map((p) => (
                    <li key={p.id} className={`flex items-center gap-3 px-3 py-2.5 ${nuevos.has(p.id) ? "bg-emerald-50" : ""}`}>
                      <span className="w-12 shrink-0 text-sm tabular-nums text-suave">{periodo > 1 && <>{dia(p.fecha)}<br /></>}{hora(p.fecha)}</span>
                      <span className="min-w-0 flex-1 text-sm">
                        <span className="block font-medium">{p.medio}{nuevos.has(p.id) && <span className="ml-1.5 rounded-full bg-emerald-700 px-2 py-0.5 text-xs text-white">Nuevo</span>}</span>
                        <span className="block truncate text-xs text-suave">{[p.quien, p.detalle, `op. ${p.id}`].filter(Boolean).join(" · ")}</span>
                      </span>
                      <span className="shrink-0 text-right"><span className={`block font-semibold tabular-nums ${p.estado === "acreditado" || p.estado === "pendiente" ? "" : "line-through"}`}>{moneda(p.monto)}</span>
                        <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${ESTADO[p.estado][1]}`}>{ESTADO[p.estado][0]}</span></span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="px-1 text-xs text-suave">
                {datos.incompleto && "Hay más pagos de los que entran en la lista: elegí menos días. "}
                {hasta === 0 && "Se actualiza solo cada 30 segundos. "}{actualizado && `Última consulta: ${hora(actualizado.toISOString())}. `}
                De las transferencias, Mercado Pago informa el monto y la hora, pero no siempre quién la mandó.
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
