"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { FormOutlet, type ArticuloOutlet } from "@/componentes/panel/FormOutlet";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useCargar } from "@/componentes/panel/useCargar";
import { env } from "@/lib/env";
import { mensajeError } from "@/lib/errores";
import { numerosEan } from "@/lib/etiquetas";
import { fechaHora, moneda, urlFoto } from "@/lib/formato";
import { descuento, pdfOutlet } from "@/lib/outlet";
import type { ItemOutlet } from "@/lib/supabase/database.types";

/** Outlet: unidades con alguna falla, más baratas, con su propia etiqueta. No son artículos nuevos. */
export default function PaginaOutlet() {
  return <Suspense><Outlet /></Suspense>;
}

function Outlet() {
  const router = useRouter();
  const params = useSearchParams();
  const producto = params.get("producto"); // desde el artículo o desde un control de boleta
  const { avisar } = usePanel();
  const [cerrados, setCerrados] = useState(false);
  const [form, setForm] = useState<ItemOutlet | "nuevo" | null>(null);
  const [desde, setDesde] = useState<ArticuloOutlet | null>(null);
  const [recien, setRecien] = useState<number | null>(null);
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("outlet_lista", { p_cerrados: cerrados });
    if (error) throw error;
    return { cerrados, lista: data };
  }, [cerrados]);

  useEffect(() => {
    if (!producto) return;
    supabaseNavegador().from("productos").select("id,sku,nombre,precio,imagenes(ruta_thumb)").eq("id", producto).order("orden", { referencedTable: "imagenes" }).maybeSingle().then(({ data }) => {
      const p = data as unknown as { id: string; sku: string; nombre: string; precio: number | null; imagenes: { ruta_thumb: string }[] } | null;
      if (p) setDesde({ id: p.id, sku: p.sku, nombre: p.nombre, precio: p.precio, foto: p.imagenes[0]?.ruta_thumb ?? null });
    });
  }, [producto]);

  const cerrar = () => { setForm(null); setDesde(null); if (producto) router.replace("/panel/outlet"); window.scrollTo(0, 0); };
  if (producto && !desde) return <p className="text-suave">Cargando…</p>;
  if (form || desde) {
    return <FormOutlet editar={form && form !== "nuevo" ? form : undefined} articulo={desde ?? undefined} falla={params.get("falla") ?? undefined} alCancelar={cerrar}
      alGuardar={(id, nuevo) => { setCerrados(false); setRecien(nuevo ? id : null); cerrar(); avisar(nuevo ? "Listo ✔ Ahora imprimí la etiqueta" : "Guardado ✔"); recargar(); }} />;
  }
  const lista = datos?.cerrados === cerrados ? datos.lista : null;
  return (
    <div className="mx-auto max-w-4xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Outlet</h1>
        <button type="button" className="btn-primario" onClick={() => { setForm("nuevo"); window.scrollTo(0, 0); }}>+ Pasar uno a outlet</button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-pressed={!cerrados} onClick={() => setCerrados(false)} className={`chip py-1.5 ${!cerrados ? "chip-activo" : ""}`}>En venta</button>
        <button type="button" aria-pressed={cerrados} onClick={() => setCerrados(true)} className={`chip py-1.5 ${cerrados ? "chip-activo" : ""}`}>Vendidos y retirados</button>
        <a href={`${env.sitioUrl}/outlet`} target="_blank" rel="noopener" className="ml-auto text-sm text-coral underline underline-offset-2">Ver la sección en la web</a>
      </div>
      {error ? <ErrorCarga error={error} reintentar={recargar} /> : !lista ? <p className="text-suave">Cargando…</p> : !lista.length ? (
        <p className="tarjeta p-8 text-center text-suave">{cerrados ? "Todavía no se vendió ni se retiró ninguno." : "No hay nada en outlet. Acá van las unidades con alguna falla que se pueden vender más baratas."}</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2 md:items-start" data-testid="lista-outlet">
          {lista.map((o) => <Tarjeta key={o.id} o={o} recien={o.id === recien} editar={() => { setForm(o); window.scrollTo(0, 0); }} recargar={recargar} />)}
        </ul>
      )}
    </div>
  );
}

function Tarjeta({ o, recien, editar, recargar }: { o: ItemOutlet; recien: boolean; editar: () => void; recargar: () => Promise<void> }) {
  const { avisar } = usePanel();
  const [imprimir, setImprimir] = useState(recien);
  const [retirar, setRetirar] = useState(false);
  const quedan = o.cantidad - o.vendidas;
  const cerrado = o.retirado_en !== null || quedan <= 0;
  const baja = descuento(o.precio_normal, o.precio);
  async function cambiar(accion: "retirar" | "volver", motivo?: string) {
    const { error } = await supabaseNavegador().rpc("cambiar_outlet", { p_id: o.id, p_accion: accion, p_motivo: motivo ?? null });
    if (error) return avisar(mensajeError(error), "error");
    avisar(accion === "retirar" ? "Retirado de outlet ✔" : "Volvió a outlet ✔");
    recargar();
  }
  return (
    <li className={`tarjeta p-3 ${recien ? "border-2 border-coral" : ""}`}>
      <div className="flex gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urlFoto(o.fotos[0]?.thumb ?? o.ruta_thumb)} alt="" className="size-24 shrink-0 rounded-xl bg-crema object-contain" />
        <div className="min-w-0 flex-1">
          <Link href={`/panel/articulos/${o.producto_id}`} className="line-clamp-2 text-sm font-medium leading-tight hover:underline">{o.nombre}</Link>
          <p className="mt-0.5 text-sm text-suave">{o.falla}</p>
          <p className="mt-1 flex flex-wrap items-baseline gap-x-2"><strong className="text-xl tabular-nums">{moneda(o.precio)}</strong>{o.precio_normal !== null && <span className="text-sm text-suave line-through">{moneda(o.precio_normal)}</span>}{baja && <span className="text-sm font-semibold text-emerald-800">−{baja}%</span>}</p>
        </div>
      </div>
      <p className="mt-2 flex flex-wrap gap-1.5 text-xs">
        {!cerrado && <span className="rounded-full bg-crema px-2 py-0.5 font-medium">{quedan === 1 ? "Queda 1" : `Quedan ${quedan}`}</span>}
        {o.vendidas > 0 && <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-emerald-900">{o.vendidas === 1 ? "1 vendida" : `${o.vendidas} vendidas`}</span>}
        {o.vendidas > o.cantidad && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-900">Se vendieron más de las que había: corregí la cantidad</span>}
        {o.retirado_en && <span className="rounded-full bg-red-100 px-2 py-0.5 text-red-800">Retirado{o.motivo ? `: ${o.motivo}` : ""}</span>}
        {!cerrado && <span className="rounded-full bg-crema px-2 py-0.5">{!o.en_web ? "Solo en el local" : o.publicado ? "Se ve en la web" : "No se ve: el artículo está oculto"}</span>}
        <span className="rounded-full bg-crema px-2 py-0.5 font-mono">{numerosEan(o.codigo)}</span>
      </p>
      <p className="mt-1.5 text-xs text-suave">{o.quien ?? "Alguien"} · {fechaHora(o.creado)}</p>
      {!cerrado ? (
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className={`${recien ? "btn-primario" : "btn-claro"} flex-1 px-3 py-1.5 text-sm`} aria-expanded={imprimir} onClick={() => setImprimir((v) => !v)}>Etiqueta</button>
          <button type="button" className="btn-claro flex-1 px-3 py-1.5 text-sm" onClick={editar}>Cambiar</button>
          <button type="button" className="btn-claro flex-1 px-3 py-1.5 text-sm" aria-expanded={retirar} onClick={() => setRetirar((v) => !v)}>Retirar</button>
        </div>
      ) : o.retirado_en && <button type="button" className="btn-claro mt-2 w-full py-1.5 text-sm" onClick={() => cambiar("volver")}>Volver a ponerlo en outlet</button>}
      {imprimir && !cerrado && <Imprimir o={o} quedan={quedan} />}
      {retirar && !cerrado && (
        <div className="mt-2 rounded-xl bg-crema p-2.5 text-sm">
          <p className="mb-1.5 font-medium">¿Qué pasó con {quedan === 1 ? "esa unidad" : "esas unidades"}?</p>
          <div className="flex flex-wrap gap-1.5">{["Se tiró", "Se lo llevó el proveedor", "Se arregló", "No aparece"].map((m) => <button key={m} type="button" className="chip" onClick={() => cambiar("retirar", m)}>{m}</button>)}</div>
        </div>
      )}
    </li>
  );
}

const CLAVE_INICIO = "patitos.outlet.inicio";
function Imprimir({ o, quedan }: { o: ItemOutlet; quedan: number }) {
  const { avisar } = usePanel();
  const [inicio, setInicio] = useState(1);
  useEffect(() => { try { setInicio(Number(localStorage.getItem(CLAVE_INICIO)) || 1); } catch { /* nada */ } }, []);
  async function bajar() {
    try {
      const b = await pdfOutlet([{ codigo: o.codigo, sku: o.sku, nombre: o.nombre, falla: o.falla, precio: o.precio, antes: o.precio_normal, cantidad: quedan }], inicio);
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url; a.download = `outlet-${o.id}.pdf`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      const sigue = ((inicio - 1 + quedan) % 24) + 1;
      try { localStorage.setItem(CLAVE_INICIO, String(sigue)); } catch { /* nada */ }
      setInicio(sigue);
    } catch (e) { avisar(mensajeError(e), "error"); }
  }
  return (
    <div className="mt-2 space-y-2 rounded-xl bg-crema p-2.5 text-sm">
      <p>Pegala <strong>encima del código de barras original</strong>: así se escanea una sola vez y sale con el precio de outlet.</p>
      <label className="flex items-center gap-2">Empezar en el lugar <input type="number" min={1} max={24} className="campo w-20 py-1" value={inicio} onChange={(e) => setInicio(Math.min(24, Math.max(1, Number(e.target.value) || 1)))} /> de la hoja</label>
      <button type="button" className="btn-primario w-full" onClick={bajar}>Bajar {quedan === 1 ? "la etiqueta" : `las ${quedan} etiquetas`} (PDF)</button>
      <p className="text-xs text-suave">Imprimir en tamaño real, 64 × 34 mm, 24 por hoja A4.</p>
    </div>
  );
}
