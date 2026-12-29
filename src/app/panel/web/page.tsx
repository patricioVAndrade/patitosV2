"use client";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { mensajeError } from "@/lib/errores";
import { env } from "@/lib/env";
import { AVISO_INICIAL, avisoVigente, leerAjustes, temporadaDeHoy, type AjustesTemporada, type AvisoWeb, type FechasTemporada, type ModoTemporada, type NombreTemporada } from "@/lib/temporada";

const MODOS: { v: ModoTemporada; t: string; d: string }[] = [
  { v: "auto", t: "Por fechas", d: "Se prende y se apaga sola" },
  { v: "si", t: "Siempre", d: "Prendida ahora" },
  { v: "no", t: "Apagada", d: "Sin decoración" },
];
const TEMPORADAS: { v: NombreTemporada; t: string; d: string }[] = [
  { v: "reyes", t: "👑 Decoración de Reyes", d: "Los tres Reyes en camello en la portada, coronita en el logo, luces y la cartita para los Reyes Magos." },
  { v: "navidad", t: "🎄 Decoración de Navidad", d: "Guirnalda de luces, gorrito en el logo, portada con Papá Noel y la cartita para él." },
];
const HOY_SE_VE = { reyes: "Hoy la web se ve con la decoración de Reyes.", navidad: "Hoy la web se ve con decoración navideña." };
const EJEMPLOS = [
  "24 y 31 de diciembre abrimos de 9 a 13 h. ¡Felices fiestas!",
  "5 de enero: abrimos hasta más tarde para ayudar a los Reyes Magos.",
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
  const hoyVa = temporadaDeHoy(temporada);
  const cambiar = (cual: NombreTemporada, c: Partial<FechasTemporada>) => {
    const nueva = { ...temporada, [cual]: { ...temporada[cual], ...c } };
    // solo una puede estar en "Siempre": la otra vuelve a ir por fechas
    const otra: NombreTemporada = cual === "reyes" ? "navidad" : "reyes";
    if (c.modo === "si" && nueva[otra].modo === "si") nueva[otra] = { ...nueva[otra], modo: "auto" };
    setTemporada(nueva);
  };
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
      <h1 className="text-xl font-semibold">Temporadas y aviso</h1>

      <p className={`rounded-xl px-3 py-2 text-sm ${hoyVa ? "bg-emerald-50 text-emerald-800" : "bg-crema text-suave"}`} data-testid="hoy-se-ve">
        {hoyVa ? HOY_SE_VE[hoyVa] : "Hoy la web se ve normal."}
      </p>

      {TEMPORADAS.map(({ v, t, d }) => {
        const n = temporada[v];
        return (
          <section key={v} className="tarjeta space-y-3 p-4" data-testid={`temporada-${v}`}>
            <h2 className="font-semibold">{t}</h2>
            <p className="text-sm text-suave">{d}</p>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={t}>
              {MODOS.map((m) => (
                <button key={m.v} type="button" role="radio" aria-checked={n.modo === m.v} onClick={() => cambiar(v, { modo: m.v })}
                  className={`rounded-xl border p-2 text-left text-sm ${n.modo === m.v ? "border-coral bg-coral/10" : "border-borde bg-white"}`}>
                  <span className="block font-medium">{m.t}</span>
                  <span className="block text-xs text-suave">{m.d}</span>
                </button>
              ))}
            </div>
            {n.modo === "auto" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label><span className="etiqueta-campo">Desde</span>
                    <input type="date" className="campo" value={conAnio(n.desde)} onChange={(e) => e.target.value && cambiar(v, { desde: sinAnio(e.target.value) })} /></label>
                  <label><span className="etiqueta-campo">Hasta</span>
                    <input type="date" className="campo" value={conAnio(n.hasta)} onChange={(e) => e.target.value && cambiar(v, { hasta: sinAnio(e.target.value) })} /></label>
                </div>
                <p className="text-sm text-suave">Se repite todos los años en esas fechas (el año no importa).</p>
              </>
            )}
          </section>
        );
      })}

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
            <div className={`flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-white ${hoyVa === "navidad" ? "bg-[#136b43]" : hoyVa === "reyes" ? "bg-[#4b2a8c]" : "bg-[#1f2a44]"}`}>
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
