"use client";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { Hoja } from "@/componentes/panel/Hoja";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useCargar } from "@/componentes/panel/useCargar";
import { fechaDMA } from "@/lib/control";
import { mensajeError } from "@/lib/errores";
import { normalizar } from "@/lib/formato";
import { fechaLocal } from "@/lib/guardados";
import { momento, type Temporada } from "@/lib/prediccion";
import type { BalanceTemporada } from "@/lib/supabase/database.types";

type Regla = { id: number; clave: string; categoria_id: number | null; palabra: string | null };
const DIA = 86_400_000;
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const corta = (f: string) => fechaDMA(f).slice(0, 5);

/** Cuándo se pide y cuándo se vende cada temporada, qué artículos entran y cómo anduvo la última. */
export function Temporadas() {
  const hoy = fechaLocal();
  const [abierta, setAbierta] = useState<Temporada | null>(null);
  const { datos: d, error, recargar } = useCargar(async () => {
    const s = supabaseNavegador();
    const [t, r, c] = await Promise.all([
      s.from("temporadas").select("*,predicciones(count)").gte("hasta", fechaLocal(-400)).order("desde"), s.from("temporada_reglas").select("*").order("id"),
      s.from("categorias").select("id,nombre").order("nombre"),
    ]);
    const e = t.error ?? r.error ?? c.error;
    if (e) throw e;
    const temporadas = t.data as unknown as (Temporada & { predicciones: { count: number }[] })[];
    return { temporadas, reglas: r.data as Regla[], categorias: c.data as { id: number; nombre: string }[], conPrediccion: new Set(temporadas.filter((x) => x.predicciones[0]?.count).map((x) => x.id)) };
  });
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!d) return <p className="text-suave">Cargando…</p>;
  const vigentes = d.temporadas.filter((t) => t.hasta >= hoy);
  const pasadas = d.temporadas.filter((t) => t.hasta < hoy).reverse();
  return (
    <div className="space-y-3">
      <Calendario temporadas={vigentes} hoy={hoy} />
      <button type="button" className="btn-claro" onClick={() => setAbierta({ id: 0, clave: "", nombre: "", desde: fechaLocal(60), hasta: fechaLocal(80), pedir_desde: hoy, pedir_hasta: fechaLocal(45), impulso: 1.5, nota: null })}>+ Agregar una temporada o fecha</button>
      <ul className="grid gap-3 md:grid-cols-2 md:items-start">
        {vigentes.map((t) => {
          const m = momento(t, hoy);
          const mias = d.reglas.filter((r) => r.clave === t.clave);
          return (
            <li key={t.id} className="tarjeta p-3">
              <div className="flex items-start justify-between gap-2"><h2 className="font-semibold">{t.nombre}</h2><button type="button" className="shrink-0 text-sm text-coral-oscuro underline underline-offset-2" onClick={() => setAbierta(t)}>Cambiar</button></div>
              <p className="text-sm">{m.texto}</p>
              <p className="mt-1 text-sm text-suave">Pedir del {corta(t.pedir_desde)} al {corta(t.pedir_hasta)} · Se vende del {corta(t.desde)} al {corta(t.hasta)}</p>
              <p className="mt-1.5 flex flex-wrap gap-1 text-xs">{mias.map((r) => <span key={r.id} className={`rounded-full px-2 py-0.5 ${r.categoria_id ? "bg-tema-1/60 font-medium" : "bg-crema"}`}>{r.palabra ?? d.categorias.find((c) => c.id === r.categoria_id)?.nombre}</span>)}</p>
              {t.nota && <p className="mt-1.5 text-sm">{t.nota}</p>}
              {d.conPrediccion.has(t.id) && t.desde <= hoy && <Balance t={t} />}
            </li>
          );
        })}
      </ul>
      {pasadas.length > 0 && (
        <section className="tarjeta p-3">
          <h2 className="font-semibold">Las que ya pasaron</h2>
          <ul className="divide-y divide-borde">{pasadas.map((t) => <li key={t.id} className="py-2"><p className="text-sm font-medium">{t.nombre} <span className="font-normal text-suave">· del {corta(t.desde)} al {corta(t.hasta)}</span></p>{d.conPrediccion.has(t.id) ? <Balance t={t} /> : <p className="text-sm text-suave">No se calculó antes, así que no hay con qué comparar.</p>}</li>)}</ul>
        </section>
      )}
      {abierta && <Editar key={abierta.id} t={abierta} repetir={abierta.id > 0 && !d.temporadas.some((x) => x.clave === abierta.clave && x.desde > abierta.desde)} reglas={d.reglas.filter((r) => r.clave === abierta.clave)} categorias={d.categorias} alCerrar={() => setAbierta(null)} recargar={recargar} />}
    </div>
  );
}

/** Los próximos 13 meses: cuándo pedir y cuándo se vende cada una. */
function Calendario({ temporadas, hoy }: { temporadas: Temporada[]; hoy: string }) {
  const inicio = `${hoy.slice(0, 7)}-01`;
  const meses = Array.from({ length: 13 }, (_, i) => new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 1 + i, 1)));
  const total = Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) + 12, 1) - Date.parse(inicio);
  const x = (f: string, mas = 0) => Math.min(100, Math.max(0, ((Date.parse(f) + mas * DIA - Date.parse(inicio)) / total) * 100));
  const filas = temporadas.filter((t) => x(t.pedir_desde) < 100);
  return (
    <section className="tarjeta p-3" aria-label="Calendario de temporadas">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1"><h2 className="font-semibold">Cuándo pedir y cuándo se vende</h2>
        <span className="flex items-center gap-1.5 text-sm"><i className="h-2.5 w-5 rounded bg-sky-600" /> Pedir</span><span className="flex items-center gap-1.5 text-sm"><i className="h-2.5 w-5 rounded bg-coral-oscuro" /> Se vende</span></div>
      <div className="overflow-x-auto"><div className="min-w-[40rem]">
        <div className="relative ml-52 h-5 text-xs text-suave">{meses.map((m, i) => <span key={i} className="absolute" style={{ left: `${x(m.toISOString().slice(0, 10))}%` }}>{MESES[m.getUTCMonth()]}</span>)}</div>
        <div className="relative">
          <div className="absolute inset-y-0 left-52 right-0">{meses.map((m, i) => <i key={i} className="absolute inset-y-0 w-px bg-borde" style={{ left: `${x(m.toISOString().slice(0, 10))}%` }} />)}<i className="absolute inset-y-0 z-10 w-0.5 bg-tinta" style={{ left: `${x(hoy)}%` }} title="Hoy" /></div>
          {filas.map((t) => (
            <div key={t.id} className="flex h-9 items-center">
              <span className="w-52 shrink-0 truncate pr-2 text-sm">{t.nombre}</span>
              <div className="relative h-full flex-1">
                {x(t.pedir_hasta, 1) > 0 && <i title={`Pedir del ${corta(t.pedir_desde)} al ${corta(t.pedir_hasta)}`} className="absolute top-1.5 h-2.5 rounded bg-sky-600" style={{ left: `${x(t.pedir_desde)}%`, width: `${x(t.pedir_hasta, 1) - x(t.pedir_desde)}%` }} />}
                <i title={`Se vende del ${corta(t.desde)} al ${corta(t.hasta)}`} className="absolute bottom-1.5 h-2.5 rounded bg-coral-oscuro" style={{ left: `${x(t.desde)}%`, width: `${x(t.hasta, 1) - x(t.desde)}%` }} />
              </div>
            </div>
          ))}
        </div>
        <p className="ml-52 mt-1 text-xs text-suave">La línea negra es hoy.</p>
      </div></div>
    </section>
  );
}

/** Lo que se esperaba contra lo que se vendió: con esa diferencia se corrige sola la próxima. */
function Balance({ t }: { t: Temporada }) {
  const [abierto, setAbierto] = useState(false);
  return <details className="mt-2 text-sm" onToggle={(e) => setAbierto((e.target as HTMLDetailsElement).open)}><summary className="cursor-pointer font-medium text-coral-oscuro">{t.hasta < fechaLocal() ? "Cómo anduvo" : "Cómo viene"}</summary>{abierto && <Datos id={t.id} />}</details>;
}
function Datos({ id }: { id: number }) {
  const { datos: b, error, recargar } = useCargar(async (): Promise<BalanceTemporada> => {
    const { data, error } = await supabaseNavegador().rpc("temporada_balance", { p_temporada: id });
    if (error) throw error;
    return data;
  }, [id]);
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!b) return <p className="text-suave">Cargando…</p>;
  return (
    <div className="mt-1 space-y-2" data-testid="balance">
      <p>Se esperaba vender <strong>{b.esperado}</strong> y se vendieron <strong>{b.vendido}</strong>.</p>
      <Tabla titulo="Categoría" filas={b.categorias.map((c) => ({ ...c, nombre: c.categoria }))} />
      <Tabla titulo="Donde más se erró" filas={b.corridos.filter((c) => c.esperado !== c.vendido)} />
      <p className="text-suave">Con esta diferencia se corrige sola la próxima vez.</p>
    </div>
  );
}
const Tabla = ({ titulo, filas }: { titulo: string; filas: { nombre: string; esperado: number; vendido: number }[] }) => (
  <table className="w-full tabular-nums"><thead><tr className="text-left text-xs text-suave"><th className="font-medium">{titulo}</th><th className="w-20 text-right font-medium">Esperado</th><th className="w-20 text-right font-medium">Vendido</th></tr></thead>
    <tbody>{filas.map((c) => <tr key={c.nombre} className="border-t border-borde"><td className="py-1 pr-2">{c.nombre}</td><td className="text-right">{c.esperado}</td><td className="text-right font-semibold">{c.vendido}</td></tr>)}</tbody></table>
);

const masUnAnio = (f: string) => { const d = new Date(`${f}T12:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + 1); return d.toISOString().slice(0, 10); };

/** `repetir`: solo en la última de cada una, para crear la del año siguiente. */
function Editar({ t, repetir, reglas, categorias, alCerrar, recargar }: { t: Temporada; repetir: boolean; reglas: Regla[]; categorias: { id: number; nombre: string }[]; alCerrar: () => void; recargar: () => Promise<void> }) {
  const { avisar } = usePanel();
  const [f, setF] = useState(t);
  const [palabra, setPalabra] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const s = supabaseNavegador();
  async function guardar() {
    if (f.hasta < f.desde || f.pedir_hasta < f.pedir_desde || f.pedir_desde > f.desde) return avisar("Revisá las fechas: hay que pedir antes de vender, y cada «hasta» va después de su «desde»", "error");
    const datos = { nombre: f.nombre.trim(), desde: f.desde, hasta: f.hasta, pedir_desde: f.pedir_desde, pedir_hasta: f.pedir_hasta, impulso: f.impulso, nota: f.nota?.trim() || null };
    if (datos.nombre.length < 3) return avisar("Ponele un nombre", "error");
    // la clave es la misma todos los años: «Día de la Madre 2027» → «dia-de-la-madre»
    const clave = t.clave || normalizar(datos.nombre).replace(/\b20\d\d\b/g, "").replace(/ñ/g, "ni").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
    setOcupado(true);
    const { error } = t.id ? await s.from("temporadas").update(datos).eq("id", t.id) : await s.from("temporadas").insert({ ...datos, clave });
    setOcupado(false);
    if (error) return avisar(error.code === "23505" ? "Ya hay una con ese nombre y esa fecha" : mensajeError(error), "error");
    avisar(t.id ? "Guardado ✔" : "Agregada ✔ Ahora tocá «Cambiar» y elegí qué artículos entran");
    alCerrar(); recargar();
  }
  async function anioSiguiente() {
    const nombre = /20\d\d/.test(t.nombre) ? t.nombre.replace(/20\d\d/, (a) => String(Number(a) + 1)) : t.nombre;
    const { error } = await s.from("temporadas").insert({ clave: t.clave, nombre, desde: masUnAnio(t.desde), hasta: masUnAnio(t.hasta), pedir_desde: masUnAnio(t.pedir_desde), pedir_hasta: masUnAnio(t.pedir_hasta), impulso: t.impulso });
    if (error) return avisar(mensajeError(error), "error");
    avisar(`Creada ${nombre} ✔ Revisá las fechas`);
    alCerrar(); recargar();
  }
  async function regla(r: { categoria_id?: number; palabra?: string }) {
    const { error } = await s.from("temporada_reglas").insert({ clave: t.clave, categoria_id: r.categoria_id ?? null, palabra: r.palabra ?? null });
    if (error) return avisar(error.code === "23505" ? "Ya estaba" : mensajeError(error), "error");
    setPalabra(""); recargar();
  }
  async function quitar(id: number) {
    const { error } = await s.from("temporada_reglas").delete().eq("id", id);
    if (error) return avisar(mensajeError(error), "error");
    recargar();
  }
  const fecha = (k: "desde" | "hasta" | "pedir_desde" | "pedir_hasta", texto: string) => <label className="block"><span className="etiqueta-campo">{texto}</span><input type="date" className="campo" value={f[k]} onChange={(e) => e.target.value && setF({ ...f, [k]: e.target.value })} /></label>;
  return (
    <Hoja titulo={t.nombre || "Agregar una temporada"} alCerrar={alCerrar}>
      <div className="space-y-3">
        <label className="block"><span className="etiqueta-campo">Nombre</span><input className="campo" maxLength={60} value={f.nombre} placeholder="Ej.: Día de la Madre 2027" onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3">{fecha("pedir_desde", "Pedir desde")}{fecha("pedir_hasta", "Pedir hasta")}{fecha("desde", "Se vende desde")}{fecha("hasta", "Se vende hasta")}</div>
        <label className="block"><span className="etiqueta-campo">Cuánto más se vende que un día común</span>
          <select className="campo" value={f.impulso} onChange={(e) => setF({ ...f, impulso: Number(e.target.value) })}>{[...new Set([1, 1.25, 1.5, 2, 2.5, 3, 4, f.impulso])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n === 1 ? "Igual" : `×${n.toLocaleString("es-AR")}`}</option>)}</select>
          <span className="mt-1 block text-xs text-suave">Vale hasta tener las ventas de un año. Después manda lo que se vendió de verdad.</span></label>
        <label className="block"><span className="etiqueta-campo">Nota (opcional)</span><input className="campo" maxLength={300} value={f.nota ?? ""} onChange={(e) => setF({ ...f, nota: e.target.value })} /></label>
        {t.id > 0 && <div className="space-y-2 rounded-xl bg-crema p-3">
          <p className="text-sm font-medium">Qué artículos entran</p>
          <ul className="flex flex-wrap gap-1.5">{reglas.map((r) => { const n = r.palabra ?? categorias.find((c) => c.id === r.categoria_id)?.nombre ?? ""; return <li key={r.id} className="chip bg-white">{r.categoria_id ? <strong>{n}</strong> : n}<button type="button" aria-label={`Quitar ${n}`} className="ml-1 text-suave hover:text-red-600" onClick={() => quitar(r.id)}>×</button></li>; })}</ul>
          <select aria-label="Sumar una categoría" className="campo" value="" onChange={(e) => e.target.value && regla({ categoria_id: Number(e.target.value) })}><option value="">+ Sumar una categoría…</option>{categorias.filter((c) => !reglas.some((r) => r.categoria_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const p = normalizar(palabra).trim(); if (p.length >= 3) regla({ palabra: p }); }}><input className="campo min-w-0 flex-1" placeholder="…o una palabra del nombre" aria-label="Sumar una palabra" maxLength={40} value={palabra} onChange={(e) => setPalabra(e.target.value)} /><button className="btn-claro" disabled={palabra.trim().length < 3}>Sumar</button></form>
        </div>}
        <button type="button" className="btn-primario w-full py-3" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar"}</button>
        {repetir && <button type="button" className="btn-claro w-full" onClick={anioSiguiente}>Crear la del año siguiente</button>}
      </div>
    </Hoja>
  );
}
