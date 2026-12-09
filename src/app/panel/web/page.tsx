"use client";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { mensajeError } from "@/lib/errores";
import { env } from "@/lib/env";
import { AVISO_INICIAL, avisoVigente, esNavidad, leerAjustes, type AjustesTemporada, type AvisoWeb, type ModoTemporada } from "@/lib/temporada";

const MODOS: { v: ModoTemporada; t: string; d: string }[] = [
  { v: "auto", t: "Por fechas", d: "Se prende y se apaga sola" },
  { v: "si", t: "Siempre", d: "Prendida ahora" },
  { v: "no", t: "Apagada", d: "Sin decoración" },
];
const EJEMPLOS = [
  "24 y 31 de diciembre abrimos de 9 a 13 h. ¡Felices fiestas!",
  "En diciembre abrimos también los domingos de 17 a 21 h.",
];
// "12-01" ↔ "2026-12-01" para usar el selector de fecha
const conAnio = (mmdd: string) => `${new Date().getFullYear()}-${mmdd}`;
const sinAnio = (fecha: string) => fecha.slice(5);

export default function PaginaWeb() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [temporada, setTemporada] = useState<AjustesTemporada | null>(null);
  const [aviso, setAviso] = useState<AvisoWeb>(AVISO_INICIAL);
  const [guardando, setGuardando] = useState(false);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.from("v_web").select("temporada,aviso").maybeSingle();
    if (error) throw error;
    return leerAjustes(data);
  });
  useEffect(() => { if (datos) { setTemporada(datos.temporada); setAviso(datos.aviso); } }, [datos]);

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!temporada) return <p className="text-suave">Cargando…</p>;
  const n = temporada.navidad;
  const cambiarN = (c: Partial<typeof n>) => setTemporada({ navidad: { ...n, ...c } });
  const prendida = esNavidad(temporada);
  const vigente = avisoVigente(aviso);

  async function guardar() {
    setGuardando(true);
    const { error } = await supabase.rpc("guardar_web", { p_temporada: temporada, p_aviso: aviso });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar("Guardado ✔ La web se actualiza en unos segundos");
  }

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Web: Navidad y aviso</h1>

      <section className="tarjeta space-y-3 p-4">
        <h2 className="font-semibold">🎄 Decoración de Navidad</h2>
        <p className="text-sm text-suave">Guirnalda de luces, gorrito en el logo, portada navideña con el arbolito y la cartita para Papá Noel.</p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Decoración de Navidad">
          {MODOS.map((m) => (
            <button key={m.v} type="button" role="radio" aria-checked={n.modo === m.v} onClick={() => cambiarN({ modo: m.v })}
              className={`rounded-xl border p-2 text-left text-sm ${n.modo === m.v ? "border-coral bg-coral/10" : "border-borde bg-white"}`}>
              <span className="block font-medium">{m.t}</span>
              <span className="block text-xs text-suave">{m.d}</span>
            </button>
          ))}
        </div>
        {n.modo === "auto" && (
          <div className="grid grid-cols-2 gap-3">
            <label><span className="etiqueta-campo">Desde</span>
              <input type="date" className="campo" value={conAnio(n.desde)} onChange={(e) => e.target.value && cambiarN({ desde: sinAnio(e.target.value) })} /></label>
            <label><span className="etiqueta-campo">Hasta</span>
              <input type="date" className="campo" value={conAnio(n.hasta)} onChange={(e) => e.target.value && cambiarN({ hasta: sinAnio(e.target.value) })} /></label>
          </div>
        )}
        <p className={`rounded-xl px-3 py-2 text-sm ${prendida ? "bg-emerald-50 text-emerald-800" : "bg-crema text-suave"}`}>
          {prendida ? "Hoy la web se ve con decoración navideña." : "Hoy la web se ve normal."} {n.modo === "auto" && "Se repite todos los años en esas fechas."}
        </p>
      </section>

      <section className="tarjeta space-y-3 p-4">
        <h2 className="font-semibold">📣 Aviso arriba de la web</h2>
        <p className="text-sm text-suave">Para horarios de fiestas, feriados o lo que quieran avisar. Vacío = no se muestra.</p>
        <label className="block">
          <span className="etiqueta-campo">Texto ({aviso.texto.length}/160)</span>
          <textarea className="campo" rows={2} maxLength={160} value={aviso.texto} onChange={(e) => setAviso({ ...aviso, texto: e.target.value })} placeholder={EJEMPLOS[0]} />
        </label>
        {!aviso.texto && (
          <div className="flex flex-wrap gap-1.5 text-xs">
            {EJEMPLOS.map((e) => <button key={e} type="button" className="rounded-full border border-borde bg-white px-2.5 py-1 text-left" onClick={() => setAviso({ ...aviso, texto: e })}>{e}</button>)}
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <label><span className="etiqueta-campo">Mostrar desde (opcional)</span>
            <input type="date" className="campo" value={aviso.desde ?? ""} onChange={(e) => setAviso({ ...aviso, desde: e.target.value || null })} /></label>
          <label><span className="etiqueta-campo">Hasta (opcional)</span>
            <input type="date" className="campo" value={aviso.hasta ?? ""} onChange={(e) => setAviso({ ...aviso, hasta: e.target.value || null })} /></label>
        </div>
        {aviso.texto.trim() && (
          <div>
            <p className="etiqueta-campo">Así se ve {vigente ? "(se muestra hoy)" : "(hoy no se muestra por las fechas)"}</p>
            <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-white ${prendida ? "bg-[#136b43]" : "bg-[#1f2a44]"}`}>
              <span className="text-[#ffe500]">★</span>{aviso.texto}
            </div>
          </div>
        )}
      </section>

      <div className="flex gap-2">
        <a href={env.sitioUrl} target="_blank" rel="noopener" className="btn-claro flex-1">Ver la web</a>
        <button className="btn-primario flex-1" disabled={guardando} onClick={guardar}>{guardando ? "Guardando…" : "Guardar"}</button>
      </div>
    </div>
  );
}
