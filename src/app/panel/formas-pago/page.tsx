"use client";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { mensajeError } from "@/lib/errores";
import { moneda } from "@/lib/formato";
import { conRecargo, valorCuota, type FormaPago } from "@/lib/mostrador";
import { puede } from "@/lib/permisos";

/** Formas de pago de «Cobrar» y «Consultar precio»: el recargo (%) sobre el precio de lista y las cuotas. */
export default function PaginaFormasPago() {
  const supabase = supabaseNavegador();
  const { avisar, perfil } = usePanel();
  const admin = puede.administrarUsuarios(perfil.rol);
  const [cambios, setCambios] = useState<Record<number, Partial<FormaPago>>>({});
  const [nueva, setNueva] = useState({ nombre: "", recargo: "0", cuotas: "1" });
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.from("formas_pago").select("*").order("orden");
    if (error) throw error;
    setCambios({});
    return data as FormaPago[];
  });

  async function guardar(f: FormaPago) {
    const c = cambios[f.id];
    if (!c) return;
    const { error } = await supabase.from("formas_pago").update(c).eq("id", f.id);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`${c.nombre ?? f.nombre}: guardado ✔`);
    recargar();
  }
  async function agregar() {
    const { error } = await supabase.from("formas_pago").insert({
      nombre: nueva.nombre.trim(), recargo: Number(nueva.recargo.replace(",", ".")) || 0, cuotas: Math.max(1, Number(nueva.cuotas) || 1),
      orden: (datos?.length ?? 0) + 1,
    });
    if (error) return avisar(mensajeError(error), "error");
    setNueva({ nombre: "", recargo: "0", cuotas: "1" });
    recargar();
  }

  if (error && !datos) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return <p className="text-suave">Cargando…</p>;
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Formas de pago</h1>
        <p className="text-sm text-suave">El precio cargado es el de lista. Acá se pone cuánto se le suma con cada forma de pago; Cobrar y Consultar precio lo calculan solos.
          {!admin && " Solo el administrador puede cambiarlas."}</p>
      </div>
      <ul className="space-y-2" data-testid="formas-pago">
        {datos.map((f) => {
          const v = { ...f, ...cambios[f.id] };
          const cambiar = (c: Partial<FormaPago>) => setCambios((x) => ({ ...x, [f.id]: { ...x[f.id], ...c } }));
          return (
            <li key={f.id} className={`tarjeta space-y-2 p-3 ${v.activa ? "" : "opacity-60"}`}>
              <div className="grid grid-cols-[1fr_5.5rem_4.5rem] gap-2">
                <label><span className="etiqueta-campo">Nombre</span>
                  <input className="campo" value={v.nombre} disabled={!admin} onChange={(e) => cambiar({ nombre: e.target.value })} /></label>
                <label><span className="etiqueta-campo">Recargo %</span>
                  <input className="campo" inputMode="decimal" value={String(v.recargo)} disabled={!admin} onChange={(e) => cambiar({ recargo: Number(e.target.value.replace(",", ".")) || 0 })} /></label>
                <label><span className="etiqueta-campo">Cuotas</span>
                  <input className="campo" inputMode="numeric" value={String(v.cuotas)} disabled={!admin} onChange={(e) => cambiar({ cuotas: Math.max(1, Number(e.target.value) || 1) })} /></label>
              </div>
              <p className="text-xs text-suave">Ej.: {moneda(10000)} → <strong>{moneda(conRecargo(10000, v.recargo))}</strong>{v.cuotas > 1 ? ` (${v.cuotas} × ${moneda(valorCuota(conRecargo(10000, v.recargo), v.cuotas))})` : ""}</p>
              {admin && (
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-coral" checked={v.activa} onChange={(e) => cambiar({ activa: e.target.checked })} /> Se usa</label>
                  <button className="btn-primario px-4 py-1.5 text-sm" disabled={!cambios[f.id]} onClick={() => guardar(f)}>Guardar</button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {admin && (
        <section className="tarjeta space-y-2 p-3">
          <h2 className="font-semibold">Agregar otra</h2>
          <div className="grid grid-cols-[1fr_5.5rem_4.5rem] gap-2">
            <input className="campo" placeholder="Ej.: Crédito 6 cuotas" aria-label="Nombre de la forma de pago" value={nueva.nombre} onChange={(e) => setNueva({ ...nueva, nombre: e.target.value })} />
            <input className="campo" inputMode="decimal" aria-label="Recargo %" value={nueva.recargo} onChange={(e) => setNueva({ ...nueva, recargo: e.target.value })} />
            <input className="campo" inputMode="numeric" aria-label="Cuotas" value={nueva.cuotas} onChange={(e) => setNueva({ ...nueva, cuotas: e.target.value })} />
          </div>
          <button className="btn-claro w-full" disabled={nueva.nombre.trim().length < 2} onClick={agregar}>Agregar</button>
        </section>
      )}
    </div>
  );
}
