"use client";
import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { puede } from "@/lib/permisos";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useRecordado } from "@/componentes/panel/recordar";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { fechaHora, palabrasBusqueda } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import { descargarExcel } from "@/lib/excel";
import type { FilaRegistro } from "@/lib/supabase/database.types";

const POR_PAGINA = 100;
const NIVELES = [
  { v: "", t: "Todos" },
  { v: "error", t: "Errores" },
  { v: "aviso", t: "Avisos" },
  { v: "info", t: "Información" },
] as const;
const ORIGENES: Record<FilaRegistro["origen"], string> = { panel: "Panel", tienda: "Tienda", servidor: "Servidor", automatico: "Automático" };
const COLOR: Record<FilaRegistro["nivel"], string> = {
  error: "bg-red-100 text-red-800", aviso: "bg-amber-100 text-amber-800", info: "bg-slate-100 text-slate-700",
};
const NOMBRE_NIVEL: Record<FilaRegistro["nivel"], string> = { error: "Error", aviso: "Aviso", info: "Info" };

/** El registro de eventos: errores, avisos y lo que pasa solo (los cambios en los datos están en el Historial). */
export default function PaginaRegistro() {
  const { perfil, avisar } = usePanel();
  const router = useRouter();
  const habilitado = puede.verHistorial(perfil.rol);
  useEffect(() => { if (!habilitado) router.replace("/panel"); }, [habilitado, router]);

  const [nivel, setNivel] = useRecordado<string>("registro.nivel", "");
  const [origen, setOrigen] = useRecordado<string>("registro.origen", "");
  const [texto, setTexto] = useRecordado("registro.texto", "");
  const [desde, setDesde] = useRecordado("registro.desde", "");
  const [hasta, setHasta] = useRecordado("registro.hasta", "");
  const [cuantos, setCuantos] = useState(POR_PAGINA);
  const [abierto, setAbierto] = useState<number | null>(null);
  const [bajando, setBajando] = useState(false);
  const [buscar, setBuscar] = useState(texto);
  useEffect(() => { const t = setTimeout(() => setBuscar(texto), 350); return () => clearTimeout(t); }, [texto]);

  function consulta(limite: number) {
    let q = supabaseNavegador().from("registro").select("*", { count: "exact" }).order("fecha", { ascending: false }).limit(limite);
    if (nivel) q = q.eq("nivel", nivel as FilaRegistro["nivel"]);
    if (origen) q = q.eq("origen", origen as FilaRegistro["origen"]);
    if (desde) q = q.gte("fecha", `${desde}T00:00:00-03:00`);
    if (hasta) q = q.lte("fecha", `${hasta}T23:59:59.999-03:00`);
    for (const p of palabrasBusqueda(buscar)) q = q.or(`mensaje.ilike.%${p}%,evento.ilike.%${p}%,usuario.ilike.%${p}%,pantalla.ilike.%${p}%`);
    return q;
  }

  const { datos, error, recargar } = useCargar(async () => {
    if (!habilitado) return null;
    const { data, count, error: e } = await consulta(cuantos);
    if (e) throw e;
    return { filas: (data ?? []) as FilaRegistro[], total: count ?? 0 };
  }, [habilitado, nivel, origen, buscar, desde, hasta, cuantos]);

  async function excel() {
    setBajando(true);
    try {
      const { data, error: e } = await consulta(5000);
      if (e) throw e;
      const filas = (data ?? []) as FilaRegistro[];
      await descargarExcel(`registro ${new Date().toISOString().slice(0, 10)}`, [{
        nombre: "Registro",
        columnas: [
          { titulo: "Fecha y hora", ancho: 18 }, { titulo: "Nivel", ancho: 8 }, { titulo: "Origen", ancho: 11 }, { titulo: "Tipo", ancho: 16 },
          { titulo: "Qué pasó", ancho: 70 }, { titulo: "Pantalla", ancho: 28 }, { titulo: "Quién", ancho: 18 },
          { titulo: "Dispositivo", ancho: 30 }, { titulo: "Versión", ancho: 9 }, { titulo: "Detalle", ancho: 80 },
        ],
        filas: filas.map((f) => [
          fechaHora(f.fecha), NOMBRE_NIVEL[f.nivel], ORIGENES[f.origen], f.evento, f.mensaje, f.pantalla, f.usuario,
          f.dispositivo, f.version, f.detalle === null ? null : JSON.stringify(f.detalle).slice(0, 30000),
        ]),
      }]);
    } catch (e) {
      avisar(`No se pudo bajar el Excel: ${mensajeError(e)}`, "error");
    } finally {
      setBajando(false);
    }
  }

  if (!habilitado) return null;
  return (
    <div className="space-y-3">
      <div>
        <h1 className="text-xl font-semibold">Registro de eventos</h1>
        <p className="text-sm text-suave">
          Errores, avisos y lo que pasa solo (copias de seguridad, revisiones automáticas, lo que se confirma en el panel).
          Los cambios en los datos (quién cambió qué) están en el <Link href="/panel/historial" className="underline underline-offset-2">Historial</Link>.
        </p>
      </div>

      <div className="tarjeta space-y-2 p-3">
        <div className="-mx-1 flex gap-1 overflow-x-auto pb-1" role="tablist" aria-label="Nivel">
          {NIVELES.map((n) => (
            <button key={n.v} role="tab" aria-selected={nivel === n.v} className={nivel === n.v ? "chip chip-activo" : "chip"} onClick={() => { setNivel(n.v); setCuantos(POR_PAGINA); }}>{n.t}</button>
          ))}
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <label className="text-xs sm:col-span-2">
            <span className="etiqueta-campo">Buscar</span>
            <input type="search" className="campo" placeholder="Texto, pantalla, persona…" value={texto} onChange={(e) => { setTexto(e.target.value); setCuantos(POR_PAGINA); }} />
          </label>
          <label className="text-xs">
            <span className="etiqueta-campo">Origen</span>
            <select className="campo" value={origen} onChange={(e) => { setOrigen(e.target.value); setCuantos(POR_PAGINA); }}>
              <option value="">Todos</option>
              {Object.entries(ORIGENES).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <label><span className="etiqueta-campo">Desde</span><input type="date" className="campo px-1" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
            <label><span className="etiqueta-campo">Hasta</span><input type="date" className="campo px-1" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-suave">{datos ? `${datos.total.toLocaleString("es-AR")} eventos` : "Cargando…"}</span>
          <span className="flex-1" />
          <button className="btn-claro px-3 py-1.5 text-sm" onClick={recargar}>Actualizar</button>
          <button className="btn-claro px-3 py-1.5 text-sm" disabled={bajando || !datos?.total} onClick={excel}>{bajando ? "Armando…" : "Bajar Excel"}</button>
        </div>
      </div>

      {!!error && <p className="text-sm text-red-700">{mensajeError(error)}</p>}
      {datos && (
        <div className="overflow-x-auto rounded-xl border border-borde bg-white">
          <table className="w-full min-w-[720px] text-left text-sm" data-testid="registro">
            <thead className="bg-crema text-xs text-suave">
              <tr>
                <th className="px-2 py-2 font-medium">Fecha y hora</th>
                <th className="px-2 py-2 font-medium">Nivel</th>
                <th className="px-2 py-2 font-medium">Origen</th>
                <th className="px-2 py-2 font-medium">Qué pasó</th>
                <th className="px-2 py-2 font-medium">Dónde</th>
                <th className="px-2 py-2 font-medium">Quién</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {datos.filas.map((f) => (
                <Fragment key={f.id}>
                  <tr className="cursor-pointer align-top hover:bg-crema/60" onClick={() => setAbierto(abierto === f.id ? null : f.id)} aria-expanded={abierto === f.id}>
                    <td className="whitespace-nowrap px-2 py-2 text-xs tabular-nums">{fechaHora(f.fecha)}</td>
                    <td className="px-2 py-2"><span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR[f.nivel]}`}>{NOMBRE_NIVEL[f.nivel]}</span></td>
                    <td className="px-2 py-2 text-xs">{ORIGENES[f.origen]}<span className="block text-suave">{f.evento}</span></td>
                    <td className="px-2 py-2"><span className="line-clamp-3">{f.mensaje}</span></td>
                    <td className="max-w-[12rem] truncate px-2 py-2 text-xs text-suave">{f.pantalla ?? "—"}</td>
                    <td className="px-2 py-2 text-xs">{f.usuario ?? <span className="text-suave">—</span>}</td>
                  </tr>
                  {abierto === f.id && (
                    <tr className="bg-crema/40">
                      <td colSpan={6} className="space-y-1 px-3 py-2 text-xs">
                        <p className="whitespace-pre-wrap break-words text-sm">{f.mensaje}</p>
                        <p><span className="text-suave">Dispositivo:</span> {f.dispositivo ?? "—"} · <span className="text-suave">Versión:</span> {f.version ?? "—"} · <span className="text-suave">N.º</span> {f.id}</p>
                        {f.pantalla && <p className="break-all"><span className="text-suave">Pantalla:</span> {f.pantalla}</p>}
                        {f.detalle !== null && (
                          <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-white p-2 font-mono text-[11px]">{JSON.stringify(f.detalle, null, 2)}</pre>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {datos.filas.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-suave">No hay eventos con estos filtros.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {datos && datos.filas.length < datos.total && (
        <button className="btn-claro w-full" onClick={() => setCuantos((c) => c + POR_PAGINA)}>Ver más ({(datos.total - datos.filas.length).toLocaleString("es-AR")} más)</button>
      )}
    </div>
  );
}
