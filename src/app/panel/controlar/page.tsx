"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { ControlarBoleta } from "@/componentes/panel/ControlarBoleta";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useCargar } from "@/componentes/panel/useCargar";
import { fechaDMA, limiteReclamo } from "@/lib/control";
import { mensajeError } from "@/lib/errores";
import { fechaHora } from "@/lib/formato";
import { fechaLocal } from "@/lib/guardados";
import type { ListaControles } from "@/lib/supabase/database.types";

/** Controlar boleta: lo que llega se escanea contra la factura. Se elige qué factura llegó y se cuenta. */
export default function PaginaControlar() {
  return <Suspense><Controlar /></Suspense>;
}

function Controlar() {
  const router = useRouter();
  const params = useSearchParams();
  const id = Number(params.get("id")) || null;
  const factura = Number(params.get("factura")) || null; // desde «Factura cargada»
  if (id) return <ControlarBoleta key={id} id={id} volver={() => router.push("/panel/controlar")} />;
  return <Lista inicial={factura} abrir={(n) => router.push(`/panel/controlar?id=${n}`)} />;
}

function Lista({ inicial, abrir }: { inicial: number | null; abrir: (id: number) => void }) {
  const { avisar } = usePanel();
  const [elegidas, setElegidas] = useState<number[]>(inicial ? [inicial] : []);
  const [abriendo, setAbriendo] = useState(false);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("controles_lista");
    if (error) throw error;
    return data;
  });
  // la que venía elegida puede estar ya controlada
  useEffect(() => { if (datos) setElegidas((l) => l.filter((x) => datos.sin_controlar.some((f) => f.id === x))); }, [datos]);

  async function empezar() {
    setAbriendo(true);
    const { data, error } = await supabaseNavegador().rpc("abrir_control", { p_facturas: elegidas });
    setAbriendo(false);
    if (error) { avisar(mensajeError(error), "error"); return recargar(); }
    abrir(data);
  }
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return <p className="text-suave">Cargando…</p>;
  const proveedor = datos.sin_controlar.find((f) => f.id === elegidas[0])?.proveedor_id ?? null;
  const abiertos = datos.controles.filter((c) => !c.cerrado_en);
  const terminados = datos.controles.filter((c) => c.cerrado_en);
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-xl font-semibold">Controlar boleta</h1>

      {abiertos.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Sin terminar</h2>
          <ul className="space-y-2" data-testid="controles-abiertos">{abiertos.map((c) => <Fila key={c.id} c={c} />)}</ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">¿Qué factura llegó?</h2>
        {datos.sin_controlar.length === 0 ? (
          <p className="tarjeta p-4 text-sm text-suave">No hay facturas para controlar. <Link href="/panel/factura" className="font-medium text-coral underline">Cargá la factura</Link> y acá aparece con sus cantidades.</p>
        ) : (
          <>
            <ul className="tarjeta divide-y divide-borde" data-testid="facturas-sin-controlar">
              {datos.sin_controlar.map((f) => {
                const otra = proveedor !== null && f.proveedor_id !== proveedor;
                return (
                  <li key={f.id}>
                    <label className={`flex items-center gap-3 p-3 ${otra ? "opacity-50" : "cursor-pointer"}`}>
                      <input type="checkbox" className="size-5 shrink-0 accent-coral" checked={elegidas.includes(f.id)} disabled={otra}
                        onChange={(e) => setElegidas((l) => (e.target.checked ? [...l, f.id] : l.filter((x) => x !== f.id)))} />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium">{f.proveedor} · {f.numero ? `n.º ${f.numero}` : "sin número"}</span>
                        <span className="block text-sm text-suave">{f.articulos} artículos, {f.unidades} unidades · cargada el {fechaHora(f.fecha)}</span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
            <p className="text-sm text-suave">Si en el mismo envío llegaron varias del mismo proveedor, marcalas todas: se controlan juntas.</p>
            <button type="button" className="btn-primario w-full py-3" disabled={!elegidas.length || abriendo} onClick={empezar}>
              {abriendo ? "Abriendo…" : elegidas.length > 1 ? `Empezar a controlar las ${elegidas.length}` : "Empezar a controlar"}
            </button>
          </>
        )}
      </section>

      {terminados.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Terminados</h2>
          <ul className="space-y-2" data-testid="controles-terminados">{terminados.map((c) => <Fila key={c.id} c={c} />)}</ul>
        </section>
      )}
    </div>
  );
}

function Fila({ c }: { c: ListaControles["controles"][number] }) {
  const limite = limiteReclamo(c.recibido, fechaLocal());
  const reclamo = c.faltan > 0 || c.fallados > 0;
  return (
    <li>
      <Link href={`/panel/controlar?id=${c.id}`} className={`tarjeta flex items-center gap-3 p-3 hover:border-coral ${c.cerrado_en && reclamo ? "border-amber-300 bg-amber-50" : ""}`}>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">{c.proveedor} · {c.facturas.map((f) => (f ? `n.º ${f}` : "sin número")).join(" y ")}</span>
          <span className="block text-sm text-suave">
            {c.cerrado_en
              ? `Llegó el ${fechaDMA(c.recibido)}${reclamo ? ` · reclamar ${limite.quedan >= 0 ? `antes del ${fechaDMA(limite.fecha)}` : "(pasaron los 10 días)"}` : ""}`
              : `${c.llegaron} de ${c.pedidas} unidades contadas`}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-xs font-semibold">
          {!c.cerrado_en ? <span className="rounded-full bg-sky-100 px-2 py-0.5 text-sky-900">Seguir</span> : (
            <>
              {c.faltan > 0 && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">Faltan {c.faltan}</span>}
              {c.fallados > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">{c.fallados} con falla</span>}
              {!reclamo && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900">Completo</span>}
            </>
          )}
        </span>
      </Link>
    </li>
  );
}
