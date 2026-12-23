"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { FormPersona } from "@/componentes/panel/PersonasFiado";
import { Hoja } from "@/componentes/panel/Hoja";
import { mensajeError } from "@/lib/errores";
import { fechaHora, linkWhatsApp, moneda, montoEscrito } from "@/lib/formato";
import { atrasada, coincide, diasQueDebe, pospuesta, telefonoWhatsApp, textoRecordatorio } from "@/lib/fiados";
import { puede } from "@/lib/permisos";
import type { FormaPago } from "@/lib/mostrador";
import type { MovimientoFiado, PersonaFiado } from "@/lib/supabase/database.types";

type Filtro = "deben" | "avisos" | "todas" | "cero" | "archivadas";
const FILTROS: [Filtro, string][] = [["deben", "Deben"], ["avisos", "Para reclamar"], ["cero", "Sin deuda"], ["todas", "Todas"], ["archivadas", "Archivadas"]];
const fechaCorta = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

function Estado({ p, dias }: { p: PersonaFiado; dias: number }) {
  const n = diasQueDebe(p);
  const [color, texto] = p.saldo < 0 ? ["bg-sky-100 text-sky-900", "A favor"]
    : p.saldo === 0 ? ["bg-crema text-suave", "Sin deuda"]
    : !atrasada(p, dias) ? ["bg-emerald-100 text-emerald-900", n === 0 ? "De hoy" : n === 1 ? "Hace 1 día" : `Hace ${n} días`]
    : pospuesta(p) ? ["bg-amber-100 text-amber-900", `Avisa el ${fechaCorta(p.avisar_desde!)}`]
    : ["bg-red-100 text-red-800", `Debe hace ${n} días`];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${color}`}>{texto}</span>;
}

/** Fiados: quién debe, cuánto y desde cuándo. Cada fiado y cada pago quedan con fecha, hora y quién lo anotó. */
export default function PaginaFiados() {
  return <Suspense><Fiados /></Suspense>;
}

function Fiados() {
  const soloAvisos = useSearchParams().get("ver") === "avisos"; // desde el aviso de Inicio
  const supabase = supabaseNavegador();
  const { avisar, perfil } = usePanel();
  const [q, setQ] = useState("");
  const [filtro, setFiltro] = useState<Filtro>(soloAvisos ? "avisos" : "deben");
  const [abierta, setAbierta] = useState<number | null>(null);
  const [alta, setAlta] = useState(false);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("fiados_lista");
    if (error) throw error;
    return data;
  });

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return <p className="text-suave">Cargando…</p>;
  const { dias, personas } = datos;
  const deben = personas.filter((p) => p.saldo > 0);
  const reclamar = personas.filter((p) => atrasada(p, dias) && !pospuesta(p));
  const buscando = q.trim().length > 0; // al buscar se mira en todas, sin importar el filtro
  const lista = personas.filter((p) => coincide(p, q) && (buscando
    || (filtro === "archivadas" ? p.archivada : !p.archivada && (filtro === "todas"
      || (filtro === "deben" && p.saldo > 0) || (filtro === "cero" && p.saldo <= 0) || (filtro === "avisos" && atrasada(p, dias) && !pospuesta(p))))));
  const elegida = personas.find((p) => p.id === abierta) ?? null;

  async function cambiarDias(n: number) {
    const { error } = await supabase.from("config").update({ valor: { dias: n } }).eq("clave", "fiados");
    if (error) return avisar(mensajeError(error), "error");
    avisar(`Listo: avisa a los ${n} días`);
    recargar();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <div className={`flex items-center justify-between gap-2 ${elegida ? "hidden md:flex" : ""}`}>
        <h1 className="text-xl font-semibold">Fiados</h1>
        <button className="btn-primario" onClick={() => setAlta(true)}>+ Nueva persona</button>
      </div>
      <div className="md:grid md:grid-cols-2 md:items-start md:gap-4">
        <div className={`space-y-3 ${elegida ? "hidden md:block" : ""}`}>
          <section className="tarjeta grid grid-cols-3 gap-2 p-3" aria-label="Resumen" data-testid="resumen-fiados">
            <div><p className="text-lg font-bold tabular-nums sm:text-2xl">{moneda(deben.reduce((s, p) => s + p.saldo, 0))}</p><p className="text-xs text-suave">Por cobrar</p></div>
            <div><p className="text-lg font-bold tabular-nums sm:text-2xl">{deben.length}</p><p className="text-xs text-suave">{deben.length === 1 ? "Persona debe" : "Personas deben"}</p></div>
            <button type="button" className="text-left" onClick={() => { setFiltro("avisos"); setQ(""); }}><span className={`block text-lg font-bold tabular-nums sm:text-2xl ${reclamar.length ? "text-red-700" : ""}`}>{reclamar.length}</span><span className="block text-xs text-suave underline underline-offset-2">Para reclamar</span></button>
          </section>
          <section className="tarjeta p-3" aria-label="Personas">
            <input type="search" className="campo" placeholder="Buscar por nombre, nota o teléfono" aria-label="Buscar persona" value={q} onChange={(e) => setQ(e.target.value)} />
            {!buscando && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {FILTROS.map(([f, t]) => <button key={f} type="button" aria-pressed={filtro === f} onClick={() => setFiltro(f)} className={`chip py-1.5 ${filtro === f ? "chip-activo" : ""}`}>{t}</button>)}
              </div>
            )}
            <ul className="mt-2 divide-y divide-borde" data-testid="lista-fiados">
              {lista.map((p) => (
                <li key={p.id}>
                  <button type="button" aria-current={p.id === abierta} onClick={() => { setAbierta(p.id); window.scrollTo(0, 0); }}
                    className={`flex w-full items-center gap-3 rounded-lg px-1.5 py-2.5 text-left ${p.id === abierta ? "bg-coral/10" : "hover:bg-crema"}`}>
                    <span className="min-w-0 flex-1"><span className="block font-medium">{p.nombre}</span>{p.nota && <span className="block truncate text-sm text-suave">{p.nota}</span>}</span>
                    <span className="shrink-0 text-right"><span className="block font-semibold tabular-nums">{moneda(Math.abs(p.saldo))}</span><Estado p={p} dias={dias} /></span>
                  </button>
                </li>
              ))}
            </ul>
            {!lista.length && (
              <div className="py-6 text-center text-suave">
                <p>{buscando ? "No hay nadie con esa búsqueda." : filtro === "avisos" ? "Nadie para reclamar." : filtro === "deben" ? "Nadie debe nada." : "No hay personas acá."}</p>
                {buscando && <button className="btn-claro mt-2" onClick={() => setAlta(true)}>Dar de alta a «{q.trim()}»</button>}
              </div>
            )}
          </section>
          <p className="flex flex-wrap items-center gap-2 px-1 text-sm text-suave">
            Avisar cuando deben hace
            {puede.administrarUsuarios(perfil.rol)
              ? <select className="campo w-auto py-1" aria-label="Días para avisar" value={dias} onChange={(e) => cambiarDias(Number(e.target.value))}>
                  {[...new Set([7, 15, 30, 45, 60, 90, dias])].sort((a, b) => a - b).map((n) => <option key={n} value={n}>{n} días</option>)}
                </select>
              : <strong>{dias} días</strong>}
          </p>
        </div>
        {elegida
          ? <Cuenta key={elegida.id} p={elegida} dias={dias} personas={personas} recargar={recargar} volver={() => setAbierta(null)} abrir={setAbierta} />
          : <p className="tarjeta hidden p-10 text-center text-suave md:block">Elegí una persona para ver su cuenta.</p>}
      </div>
      {alta && (
        <Hoja titulo="Nueva persona" alCerrar={() => setAlta(false)}>
          <FormPersona personas={personas} nombre={q.trim()} alCancelar={() => setAlta(false)}
            alUsar={(p) => { setAlta(false); setQ(""); setAbierta(p.id); }}
            alGuardar={async (id) => { setAlta(false); setQ(""); avisar("Cuenta creada ✔"); await recargar(); setAbierta(id); }} />
        </Hoja>
      )}
    </div>
  );
}

function Cuenta({ p, dias, personas, recargar, volver, abrir }: {
  p: PersonaFiado; dias: number; personas: PersonaFiado[]; recargar: () => Promise<void>; volver: () => void; abrir: (id: number) => void;
}) {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const [hoja, setHoja] = useState<"fiado" | "pago" | "editar" | null>(null);
  const { datos: movimientos, error, recargar: recargarMov } = useCargar(async () => {
    const { data, error } = await supabase.rpc("fiado_cuenta", { p_persona: p.id });
    if (error) throw error;
    return data;
  }, [p.id]);
  const todo = async () => { await Promise.all([recargar(), recargarMov()]); };
  const wa = telefonoWhatsApp(p.telefono);

  async function anular(m: MovimientoFiado) {
    if (!await confirmar(`¿Anular este ${m.tipo} de ${moneda(m.monto)}?\n\nQueda en la lista tachado y no suma.`)) return;
    const { error } = await supabase.rpc("anular_movimiento_fiado", { p_id: m.id });
    if (error) return avisar(mensajeError(error), "error");
    avisar("Anulado");
    todo();
  }
  async function posponer(n: number) {
    const { error } = await supabase.rpc("posponer_aviso_fiado", { p_persona: p.id, p_dias: n });
    if (error) return avisar(mensajeError(error), "error");
    avisar(n ? `Te vuelvo a avisar en ${n} días` : "Vuelve a aparecer en los avisos");
    recargar();
  }
  async function archivar() {
    if (!p.archivada && !await confirmar(`¿Archivar la cuenta de ${p.nombre}?\n\nDeja de aparecer en la lista. No se borra nada: está en «Archivadas» y vuelve sola si se le anota algo.`)) return;
    const { error } = await supabase.rpc("archivar_persona_fiado", { p_persona: p.id, p_archivar: !p.archivada });
    if (error) return avisar(mensajeError(error), "error");
    avisar(p.archivada ? "Volvió a la lista" : "Archivada");
    recargar();
  }

  return (
    <section className="tarjeta space-y-4 p-4" aria-label={`Cuenta de ${p.nombre}`} data-testid="cuenta-fiado">
      <button type="button" className="btn-claro md:hidden" onClick={volver}>‹ Volver</button>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{p.nombre}</h2>
          <p className="text-sm text-suave">{[p.nota, p.telefono || "Sin teléfono"].filter(Boolean).join(" · ")}</p>
        </div>
        <Estado p={p} dias={dias} />
      </div>
      <div>
        <p className="text-sm text-suave">{p.saldo < 0 ? "Tiene a favor" : "Debe"}</p>
        <p className="text-4xl font-bold tabular-nums" data-testid="saldo">{moneda(Math.abs(p.saldo))}</p>
        {p.desde && <p className="text-sm text-suave">Lo más viejo sin pagar es del {fechaHora(p.desde)}</p>}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <button className="btn-primario py-3" onClick={() => setHoja("fiado")}>Anotar fiado</button>
        <button className="btn-claro py-3" disabled={p.saldo <= 0} onClick={() => setHoja("pago")}>Registrar pago</button>
        {p.saldo > 0 && (wa
          ? <a className="btn-whatsapp col-span-2" href={linkWhatsApp(wa, textoRecordatorio(p))} target="_blank" rel="noopener">Recordar por WhatsApp</a>
          : <button className="btn-claro col-span-2" onClick={() => setHoja("editar")}>Agregar el celular para recordarle por WhatsApp</button>)}
        {atrasada(p, dias) && <button className="btn-claro col-span-2" onClick={() => posponer(pospuesta(p) ? 0 : 7)}>{pospuesta(p) ? "Avisarme desde ahora" : "Avisarme en 7 días"}</button>}
      </div>
      <div>
        <h3 className="mb-1 font-semibold">Movimientos</h3>
        {error ? <ErrorCarga error={error} reintentar={recargarMov} /> : !movimientos ? <p className="text-suave">Cargando…</p> : !movimientos.length ? <p className="text-suave">Todavía no tiene movimientos.</p> : (
          <ul className="divide-y divide-borde" data-testid="movimientos">
            {movimientos.map((m) => (
              <li key={m.id} className={`flex items-start gap-3 py-2.5 ${m.anulado ? "opacity-60" : ""}`}>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{m.tipo === "pago" ? `Pago · ${m.forma_pago}` : "Fiado"}{m.detalle ? `: ${m.detalle}` : ""}</p>
                  <p className="text-xs text-suave">{fechaHora(m.fecha)}{m.quien ? ` · ${m.quien}` : ""}{m.anulado ? " · ANULADO" : ""}
                    {!m.anulado && !m.venta_id && <> · <button type="button" className="underline underline-offset-2" onClick={() => anular(m)}>Anular</button></>}
                    {!m.anulado && m.venta_id && " · de una venta"}</p>
                </div>
                <span className={`shrink-0 font-semibold tabular-nums ${m.anulado ? "line-through" : m.tipo === "pago" ? "text-emerald-800" : ""}`}>{m.tipo === "pago" ? "−" : "+"}{moneda(m.monto)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-borde pt-3 text-sm text-suave">
        <button type="button" className="underline underline-offset-2" onClick={() => setHoja("editar")}>Editar datos</button>
        {p.saldo === 0 && <button type="button" className="underline underline-offset-2" onClick={archivar}>{p.archivada ? "Sacar de archivadas" : "Archivar"}</button>}
      </div>

      {hoja === "editar" && (
        <Hoja titulo="Editar datos" alCerrar={() => setHoja(null)}>
          <FormPersona persona={p} personas={personas} alCancelar={() => setHoja(null)} alUsar={(o) => { setHoja(null); abrir(o.id); }}
            alGuardar={() => { setHoja(null); avisar("Guardado ✔"); recargar(); }} />
        </Hoja>
      )}
      {(hoja === "fiado" || hoja === "pago") && (
        <Hoja titulo={hoja === "pago" ? `Pago de ${p.nombre}` : `Fiado a ${p.nombre}`} alCerrar={() => setHoja(null)}>
          <FormMovimiento tipo={hoja} p={p} alCancelar={() => setHoja(null)} alGuardar={() => { setHoja(null); todo(); }} />
        </Hoja>
      )}
    </section>
  );
}

function FormMovimiento({ tipo, p, alCancelar, alGuardar }: { tipo: "fiado" | "pago"; p: PersonaFiado; alCancelar: () => void; alGuardar: () => void }) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [monto, setMonto] = useState("");
  const [detalle, setDetalle] = useState("");
  const [forma, setForma] = useState("Efectivo");
  const [guardando, setGuardando] = useState(false);
  const { datos: formas } = useCargar(async () => ((await supabase.from("formas_pago").select("*").eq("activa", true).order("orden")).data ?? []) as FormaPago[]);
  const n = montoEscrito(monto);
  const deMas = tipo === "pago" && n > p.saldo;

  async function guardar() {
    setGuardando(true);
    const { error } = tipo === "pago"
      ? await supabase.rpc("pagar_fiado", { p_persona: p.id, p_monto: n, p_forma_pago: forma, p_detalle: detalle })
      : await supabase.rpc("anotar_fiado", { p_persona: p.id, p_monto: n, p_detalle: detalle });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(tipo === "pago" ? `Pago guardado ✔ ${moneda(n)}` : `Fiado anotado ✔ ${moneda(n)}`);
    alGuardar();
  }

  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (n > 0 && !deMas) guardar(); }}>
      <p className="text-sm text-suave">Debe {moneda(p.saldo)}. Se guarda con la fecha y la hora de ahora.</p>
      <label className="block"><span className="etiqueta-campo">Monto $</span>
        <input className="campo text-lg" autoFocus inputMode="decimal" autoComplete="off" value={monto} onChange={(e) => setMonto(e.target.value)} /></label>
      {deMas && <p role="alert" className="text-sm text-red-700">Es más de lo que debe ({moneda(p.saldo)}).</p>}
      {tipo === "pago" && (
        <>
          <button type="button" className="btn-claro w-full" onClick={() => setMonto(String(p.saldo).replace(".", ","))}>Paga todo: {moneda(p.saldo)}</button>
          <label className="block"><span className="etiqueta-campo">Cómo paga</span>
            <select className="campo" value={forma} onChange={(e) => setForma(e.target.value)}>
              {(formas ?? [{ id: 0, nombre: "Efectivo" }]).map((f) => <option key={f.id}>{f.nombre}</option>)}
            </select></label>
        </>
      )}
      <label className="block"><span className="etiqueta-campo">{tipo === "pago" ? "Nota (opcional)" : "Qué se lleva"}</span>
        <input className="campo" autoComplete="off" maxLength={300} value={detalle} onChange={(e) => setDetalle(e.target.value)} /></label>
      <div className="flex gap-2">
        <button type="button" className="btn-claro flex-1" onClick={alCancelar}>Cancelar</button>
        <button className="btn-primario flex-1" disabled={guardando || n <= 0 || deMas}>{guardando ? "Guardando…" : "Guardar"}</button>
      </div>
    </form>
  );
}
