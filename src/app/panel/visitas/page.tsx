"use client";
// Visitas a la web: cuánta gente hay ahora, qué mira, y el resumen de los últimos días.
// Se actualiza solo cada 20 segundos. Los datos son anónimos (ver ContadorVisitas).
import { useCallback, useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { env } from "@/lib/env";
import { mensajeError } from "@/lib/errores";
import type { PaginaVista, VisitasPanel } from "@/lib/supabase/database.types";

const DIAS = [{ v: 7, t: "7 días" }, { v: 30, t: "30 días" }];

function Lista({ titulo, filas, vacio }: { titulo: string; filas: PaginaVista[]; vacio: string }) {
  const max = Math.max(1, ...filas.map((f) => f.n));
  return (
    <section className="tarjeta space-y-2 p-3">
      <h2 className="font-semibold">{titulo}</h2>
      {filas.length === 0 ? <p className="text-sm text-suave">{vacio}</p> : (
        <ul className="space-y-1.5">
          {filas.map((f) => (
            <li key={f.ruta || f.nombre} className="text-sm">
              <div className="flex items-baseline justify-between gap-2">
                {f.ruta
                  ? <a href={`${env.sitioUrl}${f.ruta}`} target="_blank" rel="noreferrer" className="min-w-0 truncate hover:underline">{f.nombre}</a>
                  : <span className="min-w-0 truncate">{f.nombre}</span>}
                <span className="shrink-0 tabular-nums text-suave">{f.n}</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded-full bg-crema"><div className="h-1.5 rounded-full bg-coral/70" style={{ width: `${(f.n / max) * 100}%` }} /></div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function PaginaVisitas() {
  const [dias, setDias] = useState(7);
  const [datos, setDatos] = useState<VisitasPanel | null>(null);
  const [error, setError] = useState("");
  const [hora, setHora] = useState("");

  const cargar = useCallback(async () => {
    const { data, error } = await supabaseNavegador().rpc("visitas_panel", { p_dias: dias });
    if (error) return setError(mensajeError(error));
    setError("");
    setDatos(data as VisitasPanel);
    setHora(new Date().toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
  }, [dias]);

  useEffect(() => {
    void cargar();
    const i = setInterval(() => { if (document.visibilityState === "visible") void cargar(); }, 20_000);
    return () => clearInterval(i);
  }, [cargar]);

  const maxDia = Math.max(1, ...(datos?.dias ?? []).map((d) => d.visitantes));
  const nombreDia = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es-AR", { weekday: "short", day: "numeric" });

  return (
    <div className="space-y-4" data-testid="visitas">
      <div>
        <h1 className="text-xl font-semibold">Visitas a la web</h1>
        <p className="text-sm text-suave">Quién está ahora en la página y qué mira. Es anónimo: no se guarda nada de las personas. Se actualiza solo{hora ? ` (${hora})` : ""}.</p>
      </div>
      {error && <p className="text-sm text-red-700">{error}</p>}
      {!datos ? <p className="text-sm text-suave">Cargando…</p> : (
        <>
          <section className="tarjeta flex items-center gap-4 border-coral bg-coral/5 p-4">
            <span className="relative flex size-3 shrink-0">
              {datos.ahora > 0 && <span className="absolute inline-flex size-full animate-ping rounded-full bg-green-500 opacity-60" />}
              <span className={`relative inline-flex size-3 rounded-full ${datos.ahora > 0 ? "bg-green-500" : "bg-borde"}`} />
            </span>
            <div>
              <p className="text-3xl font-bold tabular-nums" data-testid="visitas-ahora">{datos.ahora}</p>
              <p className="text-sm text-suave">{datos.ahora === 1 ? "persona en la web ahora" : "personas en la web ahora"}</p>
            </div>
          </section>

          <Lista titulo="Qué están mirando ahora" filas={datos.ahora_paginas} vacio="Nadie en este momento." />

          <section className="grid grid-cols-3 gap-2 text-center">
            <div className="tarjeta p-3"><p className="text-2xl font-bold tabular-nums">{datos.hoy.visitantes}</p><p className="text-xs text-suave">visitantes hoy</p></div>
            <div className="tarjeta p-3"><p className="text-2xl font-bold tabular-nums">{datos.hoy.paginas}</p><p className="text-xs text-suave">páginas vistas hoy</p></div>
            <div className="tarjeta p-3"><p className="text-2xl font-bold tabular-nums">{datos.hoy.visitantes ? Math.round((datos.hoy.celular / datos.hoy.visitantes) * 100) : 0}%</p><p className="text-xs text-suave">desde el celular</p></div>
          </section>

          <div className="flex gap-2" role="tablist">
            {DIAS.map((d) => (
              <button key={d.v} role="tab" aria-selected={dias === d.v} onClick={() => setDias(d.v)} className={dias === d.v ? "chip chip-activo" : "chip"}>Últimos {d.t}</button>
            ))}
          </div>

          <section className="tarjeta space-y-2 p-3">
            <h2 className="font-semibold">Visitantes por día</h2>
            <div className="flex h-32 items-end gap-1">
              {datos.dias.map((d) => (
                <div key={d.dia} className="flex h-full flex-1 flex-col items-center justify-end gap-1" title={`${d.visitantes} visitantes · ${d.paginas} páginas`}>
                  <span className="text-[10px] tabular-nums text-suave">{d.visitantes || ""}</span>
                  <div className="w-full rounded-t bg-coral/70" style={{ height: `${(d.visitantes / maxDia) * 90}%`, minHeight: d.visitantes ? 3 : 0 }} />
                </div>
              ))}
            </div>
            {dias <= 7 && (
              <div className="flex gap-1">{datos.dias.map((d) => <span key={d.dia} className="flex-1 text-center text-[10px] text-suave">{nombreDia(d.dia)}</span>)}</div>
            )}
          </section>

          <Lista titulo="Artículos más vistos" filas={datos.mas_vistos} vacio="Todavía no hay visitas a artículos." />
          <Lista titulo="Otras páginas y búsquedas" filas={datos.paginas} vacio="Todavía no hay visitas." />
          <Lista titulo="De dónde llegan" filas={datos.origenes.map((o) => ({ ruta: "", nombre: o.origen === "directo" ? "Directo o sin origen" : o.origen, n: o.n }))} vacio="Todavía no hay datos." />
        </>
      )}
    </div>
  );
}
