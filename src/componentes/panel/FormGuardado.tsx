"use client";
// Guardar artículos para un cliente (o cambiar un guardado): se escanean o se buscan, y después los datos.
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { Escaner } from "@/componentes/panel/Escaner";
import { BuscarPorNombre } from "@/componentes/panel/FichaPrecio";
import { borrarFotosGuardado, ElegirFotosGuardado, subirFotosGuardado, type FotoGuardado } from "@/componentes/panel/FotosGuardado";
import { IconoCerrar, IconoEscanear } from "@/componentes/ui/Iconos";
import { mensajeError } from "@/lib/errores";
import { moneda, urlFoto } from "@/lib/formato";
import { fechaCorta, fechaLocal } from "@/lib/guardados";
import { itemDeConsulta, pitido, subtotal, useLectorTeclado, type ItemCuenta } from "@/lib/mostrador";
import type { Guardado } from "@/lib/supabase/database.types";

const PLAZOS: [string, number][] = [["Hoy", 0], ["Mañana", 1], ["3 días", 3], ["Una semana", 7]];

export function FormGuardado({ guardado, iniciales = [], alGuardar, alCancelar }: {
  guardado?: Guardado;                 // si viene, se cambia ese
  iniciales?: ItemCuenta[];            // lo que ya estaba en la cuenta de Cobrar
  alGuardar: (nombre: string) => void;
  alCancelar: () => void;
}) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [items, setItems] = useState<ItemCuenta[]>(() => guardado
    ? guardado.items.map((i) => ({ clave: i.outlet_id ? `outlet-${i.outlet_id}` : i.producto_id ?? `varios-${i.id}`, producto_id: i.producto_id, sku: i.sku, nombre: i.nombre, precio: i.precio, cantidad: i.cantidad, foto: i.ruta_thumb,
      ...(i.outlet_id ? { outlet: { id: i.outlet_id, falla: "", antes: null } } : {}) }))
    : iniciales);
  const [nombre, setNombre] = useState(guardado?.nombre ?? "");
  const [telefono, setTelefono] = useState(guardado?.telefono ?? "");
  const [nota, setNota] = useState(guardado?.nota ?? "");
  const [hasta, setHasta] = useState(guardado ? guardado.hasta ?? "" : fechaLocal(7));
  const [pagado, setPagado] = useState(guardado?.pagado ?? false);
  const [fotos, setFotos] = useState<FotoGuardado[]>(guardado?.fotos ?? []);
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  const [varios, setVarios] = useState<{ texto: string; monto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c) return;
    setCodigo("");
    const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
    if (error) { pitido(false); return avisar(mensajeError(error), "error"); }
    pitido(!!data?.encontrado);
    if (!data?.encontrado) return avisar(`El código ${c} no está cargado. Buscalo por nombre o agregalo como «sin código».`, "error");
    const nuevo = itemDeConsulta(data);
    setItems((l) => l.some((i) => i.clave === nuevo.clave)
      ? l.map((i) => (i.clave === nuevo.clave ? { ...i, cantidad: Math.min(999, i.cantidad + 1) } : i))
      : [...l, { ...nuevo, cantidad: 1 }]);
  }
  useLectorTeclado(leer);

  const cantidad = (clave: string, n: number) => setItems((l) => (n < 1 ? l.filter((i) => i.clave !== clave) : l.map((i) => (i.clave === clave ? { ...i, cantidad: Math.min(999, n) } : i))));

  function sumarVarios() {
    if (!varios?.texto.trim()) return;
    const monto = Number(varios.monto.replace(/\./g, "").replace(",", "."));
    setItems((l) => [...l, { clave: `varios-${Date.now()}`, producto_id: null, sku: null, nombre: varios.texto.trim(), precio: monto > 0 ? monto : null, cantidad: 1, foto: null }]);
    setVarios(null);
  }

  async function guardar() {
    setGuardando(true);
    let subidas: { rutas: string[]; nuevas: string[] };
    try {
      subidas = await subirFotosGuardado(fotos);
    } catch (e) {
      setGuardando(false);
      return avisar(`No se pudo subir la foto. ${mensajeError(e)}`, "error");
    }
    const { error } = await supabase.rpc("guardar_guardado", {
      p: {
        id: guardado?.id ?? null, nombre, telefono, nota, hasta: hasta || null, pagado, fotos: subidas.rutas,
        items: items.map((i) => ({ producto_id: i.producto_id, nombre: i.nombre, precio: i.precio, cantidad: i.cantidad, outlet_id: i.outlet?.id ?? null })),
      },
    });
    // si no se guardó, sobran las recién subidas; si se guardó, las que se quitaron
    await borrarFotosGuardado(error ? subidas.nuevas : (guardado?.fotos ?? []).filter((r) => !subidas.rutas.includes(r))).catch(() => undefined);
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    alGuardar(nombre.trim());
  }

  const listo = items.length > 0 && nombre.trim().length >= 2 && !guardando;

  return (
    <div className="mx-auto max-w-2xl space-y-3" data-testid="form-guardado">
      <h1 className="text-xl font-semibold">{guardado ? `Cambiar el guardado de ${guardado.nombre}` : "Guardar para un cliente"}</h1>

      <section className="tarjeta space-y-2 p-3" aria-label="Artículos">
        <h2 className="font-semibold">Qué se guarda</h2>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá o escribí el código" aria-label="Código"
            data-lector="propio" inputMode="numeric" autoComplete="off" className="campo min-w-0 flex-1" enterKeyHint="go" />
          <button type="button" onClick={() => setCamara(true)} className="btn-primario px-3" aria-label="Escanear con la cámara"><IconoEscanear className="size-6" /></button>
        </form>
        <BuscarPorNombre alElegir={leer} />
        {varios ? (
          <form className="space-y-2 rounded-xl bg-crema p-2" onSubmit={(e) => { e.preventDefault(); sumarVarios(); }}>
            <div className="flex gap-2">
              <input autoFocus placeholder="Qué es" aria-label="Qué es" maxLength={200} className="campo min-w-0 flex-1" value={varios.texto} onChange={(e) => setVarios({ ...varios, texto: e.target.value })} />
              <input inputMode="decimal" placeholder="Precio $" aria-label="Precio" className="campo w-28" value={varios.monto} onChange={(e) => setVarios({ ...varios, monto: e.target.value })} />
            </div>
            <div className="flex gap-2">
              <button type="button" className="btn-claro flex-1" onClick={() => setVarios(null)}>Cancelar</button>
              <button className="btn-primario flex-1" disabled={!varios.texto.trim()}>Agregar</button>
            </div>
          </form>
        ) : <button type="button" className="text-sm text-coral underline-offset-2 hover:underline" onClick={() => setVarios({ texto: "", monto: "" })}>+ Algo sin código</button>}

        {items.length > 0 && (
          <>
            <ul className="divide-y divide-borde border-t border-borde" data-testid="items-guardado">
              {items.map((i) => (
                <li key={i.clave} className="flex items-center gap-2.5 py-2">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={urlFoto(i.foto)} alt="" className="size-11 shrink-0 rounded-lg bg-crema object-contain" />
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm leading-tight">{i.nombre}</p>
                    <p className="text-xs text-suave tabular-nums">{i.outlet && "Outlet · "}{i.precio === null ? "Sin precio" : `${moneda(i.precio)} c/u`}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button type="button" aria-label={`Uno menos de ${i.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => cantidad(i.clave, i.cantidad - 1)}>−</button>
                    <span className="w-6 text-center font-semibold tabular-nums" aria-label="Cantidad">{i.cantidad}</span>
                    <button type="button" aria-label={`Uno más de ${i.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => cantidad(i.clave, i.cantidad + 1)}>+</button>
                  </div>
                  <button type="button" aria-label={`Quitar ${i.nombre}`} className="shrink-0 p-1 text-suave hover:text-red-700" onClick={() => cantidad(i.clave, 0)}><IconoCerrar className="size-4" /></button>
                </li>
              ))}
            </ul>
            <p className="flex justify-between border-t border-borde pt-2 font-semibold"><span>Total</span><span className="tabular-nums" data-testid="total-guardado">{moneda(subtotal(items))}</span></p>
          </>
        )}
      </section>

      <section className="tarjeta space-y-2 p-3" aria-label="Fotos">
        <h2 className="font-semibold">Foto de lo guardado <span className="font-normal text-suave">(opcional)</span></h2>
        <ElegirFotosGuardado fotos={fotos} cambiar={setFotos} />
      </section>

      <form className="tarjeta space-y-3 p-3" aria-label="Cliente" onSubmit={(e) => { e.preventDefault(); if (listo) guardar(); }}>
        <h2 className="font-semibold">Para quién</h2>
        <label className="block"><span className="etiqueta-campo">Nombre</span>
          <input className="campo" autoComplete="off" maxLength={80} value={nombre} onChange={(e) => setNombre(e.target.value)} /></label>
        <label className="block"><span className="etiqueta-campo">Teléfono (opcional, para avisarle)</span>
          <input className="campo" type="tel" autoComplete="off" maxLength={30} placeholder="Ej.: 3582 400000" value={telefono} onChange={(e) => setTelefono(e.target.value)} /></label>
        <div>
          <label className="block"><span className="etiqueta-campo">Hasta cuándo se guarda</span>
            <input className="campo" type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {PLAZOS.map(([t, d]) => { const f = fechaLocal(d); return <button key={t} type="button" aria-pressed={hasta === f} title={fechaCorta(f)} onClick={() => setHasta(f)} className={`chip py-1.5 ${hasta === f ? "chip-activo" : ""}`}>{t}</button>; })}
            <button type="button" aria-pressed={!hasta} onClick={() => setHasta("")} className={`chip py-1.5 ${!hasta ? "chip-activo" : ""}`}>Sin fecha</button>
          </div>
        </div>
        <label className="block"><span className="etiqueta-campo">Nota (opcional)</span>
          <input className="campo" autoComplete="off" maxLength={300} placeholder="Ej.: lo retira la abuela, está en el depósito" value={nota} onChange={(e) => setNota(e.target.value)} /></label>
        <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-5 accent-coral" checked={pagado} onChange={(e) => setPagado(e.target.checked)} /> Ya está pago</label>
        <div className="flex gap-2">
          <button type="button" className="btn-claro flex-1 py-3" onClick={alCancelar}>Cancelar</button>
          <button className="btn-primario flex-1 py-3" disabled={!listo}>{guardando ? "Guardando…" : !items.length ? "Agregá un artículo" : "Guardar"}</button>
        </div>
      </form>

      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); leer(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}
