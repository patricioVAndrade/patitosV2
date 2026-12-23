"use client";
// Personas que sacan fiado: el formulario (avisa si ya tiene cuenta) y el buscador para elegir una.
// Los usan la pantalla Fiados y Cobrar.
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useCargar } from "@/componentes/panel/useCargar";
import { mensajeError } from "@/lib/errores";
import { moneda } from "@/lib/formato";
import { coincide, personasParecidas } from "@/lib/fiados";
import type { PersonaFiado } from "@/lib/supabase/database.types";

export function FormPersona({ personas, persona, nombre: inicial = "", alGuardar, alUsar, alCancelar }: {
  personas: PersonaFiado[];
  persona?: PersonaFiado;               // si viene, se editan sus datos
  nombre?: string;
  alGuardar: (id: number, nombre: string) => void;
  alUsar: (p: PersonaFiado) => void;    // «es esta»: la que ya tenía cuenta
  alCancelar: () => void;
}) {
  const { avisar } = usePanel();
  const [nombre, setNombre] = useState(persona?.nombre ?? inicial);
  const [telefono, setTelefono] = useState(persona?.telefono ?? "");
  const [nota, setNota] = useState(persona?.nota ?? "");
  const [esOtra, setEsOtra] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const cambio = !persona || nombre !== persona.nombre || telefono !== (persona.telefono ?? "");
  const parecidas = cambio ? personasParecidas(nombre, telefono, personas, persona?.id) : [];
  const casiIgual = parecidas.some((p) => p.casiIgual);

  async function guardar() {
    setGuardando(true);
    const { data, error } = await supabaseNavegador().rpc("guardar_persona_fiado", {
      p: { id: persona?.id ?? null, nombre, telefono, nota, confirmada: esOtra || (!!persona && !cambio) },
    });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    alGuardar(data, nombre.trim());
  }

  return (
    <form className="space-y-3" data-testid="form-persona" onSubmit={(e) => { e.preventDefault(); guardar(); }}>
      <label className="block"><span className="etiqueta-campo">Nombre y apellido</span>
        <input className="campo" autoFocus autoComplete="off" maxLength={80} value={nombre} onChange={(e) => { setNombre(e.target.value); setEsOtra(false); }} /></label>
      {parecidas.length > 0 && (
        <div role="alert" className={`space-y-2 rounded-xl p-3 text-sm ${casiIgual && !esOtra ? "bg-red-50 text-red-900" : "bg-amber-50 text-amber-900"}`}>
          <p className="font-semibold">{casiIgual ? "Esta persona parece que ya tiene cuenta" : "¿Será alguna de estas?"}</p>
          {parecidas.slice(0, 4).map(({ persona: p, motivo }) => (
            <div key={p.id} className="flex items-center gap-2">
              <span className="min-w-0 flex-1">{p.nombre}{p.nota ? ` (${p.nota})` : ""}<span className="block text-xs">{motivo} · debe {moneda(p.saldo)}</span></span>
              <button type="button" className="btn-claro shrink-0 px-3 py-1.5" onClick={() => alUsar(p)}>Es esta</button>
            </div>
          ))}
          {casiIgual && (
            <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-5 accent-coral" checked={esOtra} onChange={(e) => setEsOtra(e.target.checked)} /> Es otra persona distinta</label>
          )}
        </div>
      )}
      <label className="block"><span className="etiqueta-campo">Teléfono (para el recordatorio)</span>
        <input className="campo" type="tel" autoComplete="off" maxLength={30} placeholder="Ej.: 3582 400000" value={telefono} onChange={(e) => { setTelefono(e.target.value); setEsOtra(false); }} /></label>
      <label className="block"><span className="etiqueta-campo">Nota para reconocerla</span>
        <input className="campo" autoComplete="off" maxLength={200} placeholder="Ej.: mamá de Tomi" value={nota} onChange={(e) => setNota(e.target.value)} /></label>
      <div className="flex gap-2">
        <button type="button" className="btn-claro flex-1" onClick={alCancelar}>Cancelar</button>
        <button className="btn-primario flex-1" disabled={guardando || nombre.trim().length < 2 || (casiIgual && !esOtra)}>{guardando ? "Guardando…" : persona ? "Guardar" : "Dar de alta"}</button>
      </div>
    </form>
  );
}

/** Para Cobrar: buscar a quién se le anota, o darla de alta ahí mismo. */
export function ElegirPersona({ elegida, elegir }: { elegida: { id: number; nombre: string } | null; elegir: (p: { id: number; nombre: string } | null) => void }) {
  const [q, setQ] = useState("");
  const [nueva, setNueva] = useState(false);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("fiados_lista");
    if (error) throw error;
    return data.personas;
  });

  if (elegida) {
    const p = datos?.find((x) => x.id === elegida.id);
    return (
      <div className="flex items-center gap-2 rounded-xl bg-amber-50 p-3" data-testid="fiado-a">
        <span className="min-w-0 flex-1"><span className="block text-sm text-suave">Se le anota a</span><strong>{elegida.nombre}</strong>
          {p && p.saldo > 0 && <span className="block text-sm">Ya debe {moneda(p.saldo)}</span>}</span>
        <button type="button" className="btn-claro px-3 py-1.5 text-sm" onClick={() => elegir(null)}>Cambiar</button>
      </div>
    );
  }
  if (error) return <p className="text-sm text-red-700">{mensajeError(error)} <button type="button" className="underline" onClick={recargar}>Reintentar</button></p>;
  if (!datos) return <p className="text-sm text-suave">Cargando personas…</p>;
  if (nueva) {
    return (
      <div className="rounded-xl border border-borde bg-white p-3">
        <FormPersona personas={datos} nombre={q} alCancelar={() => setNueva(false)} alUsar={(p) => elegir({ id: p.id, nombre: p.nombre })}
          alGuardar={(id, nombre) => { recargar(); setNueva(false); elegir({ id, nombre }); }} />
      </div>
    );
  }
  const lista = datos.filter((p) => coincide(p, q) && (q.trim() || !p.archivada));
  return (
    <div className="space-y-2 rounded-xl border border-borde bg-white p-3" data-testid="elegir-persona">
      <label className="block"><span className="etiqueta-campo">¿A quién se le anota?</span>
        <input className="campo" type="search" autoComplete="off" placeholder="Buscar por nombre, nota o teléfono" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <ul className="max-h-52 divide-y divide-borde overflow-y-auto">
        {lista.slice(0, 30).map((p) => (
          <li key={p.id}><button type="button" className="flex w-full items-center justify-between gap-2 py-2.5 text-left" onClick={() => elegir({ id: p.id, nombre: p.nombre })}>
            <span className="min-w-0">{p.nombre}{p.nota && <span className="block text-xs text-suave">{p.nota}</span>}</span>
            <span className="shrink-0 text-sm tabular-nums text-suave">{p.saldo > 0 ? `debe ${moneda(p.saldo)}` : "sin deuda"}</span>
          </button></li>
        ))}
        {!lista.length && <li className="py-2 text-sm text-suave">{q ? "No hay nadie con ese nombre." : "Todavía no hay personas cargadas."}</li>}
      </ul>
      <button type="button" className="btn-claro w-full" onClick={() => setNueva(true)}>+ {q.trim() && !lista.length ? `Dar de alta a «${q.trim()}»` : "Nueva persona"}</button>
    </div>
  );
}
