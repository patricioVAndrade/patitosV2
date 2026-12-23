"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { FormGuardado } from "@/componentes/panel/FormGuardado";
import { VerFotosGuardado } from "@/componentes/panel/FotosGuardado";
import { mensajeError } from "@/lib/errores";
import { fechaHora, linkWhatsApp, moneda, urlFoto } from "@/lib/formato";
import { coincideGuardado, edadPrecio, fechaCorta, plazo, PRECIO_VIEJO, telefonoWhatsApp, textoAviso, totalGuardado } from "@/lib/guardados";
import { cuenta, useCuenta } from "@/lib/mostrador";
import type { Guardado } from "@/lib/supabase/database.types";

/** Guardados: artículos apartados para un cliente que los pasa a buscar en otro momento. */
export default function PaginaGuardados() {
  return <Suspense><Guardados /></Suspense>;
}

function Guardados() {
  const router = useRouter();
  const desdeCuenta = useSearchParams().get("nuevo") === "cuenta"; // desde Cobrar, con lo que ya estaba escaneado
  const enCuenta = useCuenta();
  const { avisar } = usePanel();
  const [cerrados, setCerrados] = useState(false);
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Guardado | "nuevo" | null>(null);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("guardados_lista", { p_cerrados: cerrados });
    if (error) throw error;
    return { cerrados, lista: data };
  }, [cerrados]);

  if (desdeCuenta || form) {
    const cerrar = () => { setForm(null); if (desdeCuenta) router.replace("/panel/guardados"); window.scrollTo(0, 0); };
    return (
      // el servidor no conoce la cuenta: la clave hace que el formulario arranque con lo que hay en este navegador
      <FormGuardado key={desdeCuenta ? `cuenta-${enCuenta.length > 0}` : "form"} guardado={form && form !== "nuevo" ? form : undefined} iniciales={desdeCuenta ? enCuenta : []}
        alCancelar={() => { if (desdeCuenta) router.push("/panel/cobrar"); else cerrar(); }}
        alGuardar={(nombre) => { if (desdeCuenta) cuenta.vaciar(); setCerrados(false); cerrar(); avisar(`Guardado para ${nombre} ✔`); recargar(); }} />
    );
  }

  const lista = datos?.cerrados === cerrados ? datos.lista.filter((g) => coincideGuardado(g, q)) : null;
  return (
    <div className="mx-auto max-w-4xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Guardados</h1>
        <button className="btn-primario" onClick={() => { setForm("nuevo"); window.scrollTo(0, 0); }}>+ Guardar artículos</button>
      </div>
      <input type="search" className="campo" placeholder="Buscar por cliente, teléfono o artículo" aria-label="Buscar guardado" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="flex gap-1.5">
        <button type="button" aria-pressed={!cerrados} onClick={() => setCerrados(false)} className={`chip py-1.5 ${!cerrados ? "chip-activo" : ""}`}>Para retirar</button>
        <button type="button" aria-pressed={cerrados} onClick={() => setCerrados(true)} className={`chip py-1.5 ${cerrados ? "chip-activo" : ""}`}>Entregados y cancelados</button>
      </div>
      {error ? <ErrorCarga error={error} reintentar={recargar} /> : !lista ? <p className="text-suave">Cargando…</p> : !lista.length ? (
        <p className="tarjeta p-8 text-center text-suave">{q.trim() ? "No hay guardados con esa búsqueda." : cerrados ? "Todavía no se entregó ni se canceló ninguno." : "No hay nada guardado para clientes."}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 md:items-start" data-testid="lista-guardados">
          {lista.map((g) => <Tarjeta key={g.id} g={g} recargar={recargar} editar={() => { setForm(g); window.scrollTo(0, 0); }} />)}
        </ul>
      )}
    </div>
  );
}

function Fecha({ g }: { g: Guardado }) {
  const p = plazo(g.hasta);
  const [color, texto] = g.estado === "entregado" ? ["bg-emerald-100 text-emerald-900", "Entregado"]
    : g.estado === "cancelado" ? ["bg-crema text-suave", "Cancelado"]
    : p === "vencido" ? ["bg-red-100 text-red-800", `Venció el ${fechaCorta(g.hasta!)}`]
    : p === "hoy" ? ["bg-amber-100 text-amber-900", "Hasta hoy"]
    : p === "despues" ? ["bg-sky-100 text-sky-900", `Hasta el ${fechaCorta(g.hasta!)}`]
    : ["bg-crema text-suave", "Sin fecha"];
  return <span className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${color}`}>{texto}</span>;
}

/** De cuándo es el precio guardado y, si cambió, cuánto sale hoy. */
function FechaPrecio({ i, vigente }: { i: Guardado["items"][number]; vigente: boolean }) {
  const { dias, texto } = edadPrecio(i.precio_fecha);
  const cambio = vigente && i.precio_hoy !== null && i.precio_hoy !== i.precio;
  return (
    <p className={`text-xs ${vigente && dias >= PRECIO_VIEJO ? "font-medium text-red-700" : "text-suave"}`} data-testid="fecha-precio">
      {texto}{cambio && <span className="block font-medium text-amber-900">Hoy sale {moneda(i.precio_hoy)}{i.cantidad > 1 ? " c/u" : ""}</span>}
    </p>
  );
}

function Tarjeta({ g, recargar, editar }: { g: Guardado; recargar: () => Promise<void>; editar: () => void }) {
  const router = useRouter();
  const { avisar, confirmar } = usePanel();
  const enCuenta = useCuenta();
  const [ocupado, setOcupado] = useState(false);
  const abierto = g.estado === "guardado";
  const wa = telefonoWhatsApp(g.telefono);
  const cambiaron = !g.pagado && abierto && g.items.some((i) => i.precio_hoy !== null && i.precio_hoy !== i.precio);

  async function cambiar(accion: "pagado" | "no_pagado" | "entregado" | "cancelado" | "reabrir", listo: string) {
    setOcupado(true);
    const { error } = await supabaseNavegador().rpc("cambiar_guardado", { p_id: g.id, p_accion: accion });
    setOcupado(false);
    if (error) avisar(mensajeError(error), "error"); else avisar(listo);
    recargar();
  }
  async function cobrar(entregar: boolean) {
    const otros = enCuenta.filter((i) => i.guardado?.id !== g.id).length;
    if (otros && !await confirmar("En Cobrar ya hay una cuenta empezada.\n\n¿Sumarle este guardado?")) return;
    cuenta.sumarGuardado(g, entregar);
    router.push("/panel/cobrar");
  }
  const totalHoy = totalGuardado({ items: g.items.map((i) => ({ ...i, precio: i.precio_hoy ?? i.precio })) });
  async function precioDeHoy() {
    if (!await confirmar(`¿Pasar lo guardado para ${g.nombre} al precio de hoy?\n\nAntes: ${moneda(totalGuardado(g))}\nHoy: ${moneda(totalHoy)}`)) return;
    setOcupado(true);
    const { error } = await supabaseNavegador().rpc("actualizar_precios_guardado", { p_id: g.id });
    setOcupado(false);
    if (error) avisar(mensajeError(error), "error"); else avisar("Quedó con el precio de hoy ✔");
    recargar();
  }
  const link = "underline underline-offset-2 disabled:opacity-50";

  return (
    <li className="tarjeta space-y-3 p-4" data-testid="guardado">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold leading-tight">{g.nombre}</h2>
          {g.telefono && <p className="text-sm text-suave">{g.telefono}</p>}
        </div>
        <Fecha g={g} />
      </div>
      {g.nota && <p className="rounded-xl bg-crema px-3 py-2 text-sm">{g.nota}</p>}
      <ul className="space-y-2">
        {g.items.map((i) => (
          <li key={i.id} className="flex items-center gap-2.5">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urlFoto(i.ruta_thumb)} alt="" className="size-12 shrink-0 rounded-lg bg-crema object-contain" />
            <div className="min-w-0 flex-1 text-sm leading-tight">
              <p className="line-clamp-2">{i.cantidad > 1 && <strong>{i.cantidad} × </strong>}{i.nombre}</p>
              {i.precio !== null && <FechaPrecio i={i} vigente={abierto && !g.pagado} />}
            </div>
            <span className="shrink-0 text-sm font-semibold tabular-nums">{i.precio === null ? "Sin precio" : moneda(i.precio * i.cantidad)}</span>
          </li>
        ))}
      </ul>
      <VerFotosGuardado rutas={g.fotos} />
      <div className="flex items-center justify-between gap-2 border-t border-borde pt-2">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${g.pagado && !g.fiado ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>{g.fiado ? "Anotado en Fiados" : g.pagado ? "Ya está pago" : abierto ? "Paga al retirar" : "Sin marcar como pago"}</span>
        <span className="text-lg font-bold tabular-nums">{moneda(totalGuardado(g))}</span>
      </div>
      {cambiaron && <button type="button" className="btn-claro w-full" disabled={ocupado} onClick={precioDeHoy}>Pasar al precio de hoy: {moneda(totalHoy)}</button>}
      {abierto && (
        <div className="grid grid-cols-2 gap-2">
          {g.pagado
            ? <button className="btn-primario col-span-2 py-3" disabled={ocupado} onClick={() => cambiar("entregado", `Entregado a ${g.nombre} ✔`)}>Entregar</button>
            : <>
                <button className="btn-primario py-3" onClick={() => cobrar(true)}>Cobrar y entregar</button>
                <button className="btn-claro py-3" onClick={() => cobrar(false)}>Cobrar, retira después</button>
              </>}
          {wa && <a className="btn-whatsapp col-span-2" href={linkWhatsApp(wa, textoAviso(g))} target="_blank" rel="noopener">Avisar por WhatsApp</a>}
        </div>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-suave">
        {abierto ? (
          <>
            <button type="button" className={link} onClick={editar}>Cambiar</button>
            <button type="button" className={link} disabled={ocupado} onClick={() => (g.pagado ? cambiar("no_pagado", "Queda para pagar al retirar") : cambiar("pagado", "Marcado como pago ✔"))}>{g.pagado ? "No está pago" : "Ya lo pagó"}</button>
            <button type="button" className={link} disabled={ocupado} onClick={async () => {
              if (await confirmar(`¿Cancelar lo guardado para ${g.nombre}?${g.fiado ? "\n\nQuedó anotado en Fiados: anulá la venta desde Ventas." : g.pagado ? "\n\nFigura pago: acordate de devolverle la plata." : ""}\n\nQueda en «Entregados y cancelados» por si hay que volver atrás.`)) cambiar("cancelado", "Cancelado");
            }}>Cancelar guardado</button>
          </>
        ) : <button type="button" className={link} disabled={ocupado} onClick={() => cambiar("reabrir", "Volvió a «Para retirar»")}>Volver a guardar</button>}
      </div>
      <p className="text-xs text-suave">Guardado el {fechaHora(g.creado)}{g.quien ? ` por ${g.quien}` : ""}{g.cerrado_en ? ` · ${g.estado === "entregado" ? "Entregado" : "Cancelado"} el ${fechaHora(g.cerrado_en)}${g.cerro ? ` por ${g.cerro}` : ""}` : ""}</p>
    </li>
  );
}
