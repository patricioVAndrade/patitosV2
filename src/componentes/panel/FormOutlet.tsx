"use client";
// Pasar una unidad a outlet (o cambiar una que ya está): qué artículo es, qué falla tiene, la foto y el precio.
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { Escaner } from "@/componentes/panel/Escaner";
import { BuscarPorNombre } from "@/componentes/panel/FichaPrecio";
import { IconoCamara, IconoCerrar, IconoEscanear, IconoFotos } from "@/componentes/ui/Iconos";
import { mensajeError } from "@/lib/errores";
import { moneda, montoEscrito, urlFoto } from "@/lib/formato";
import { borrarFotos, comprimirFoto, subirFoto, type FotoComprimida } from "@/lib/imagenes";
import { pitido, useLectorTeclado } from "@/lib/mostrador";
import { DESCUENTOS, descuento, precioOutlet } from "@/lib/outlet";
import type { FotoOutlet, ItemOutlet } from "@/lib/supabase/database.types";

export type ArticuloOutlet = { id: string; sku: string; nombre: string; precio: number | null; foto: string | null };
const FRECUENTES = ["Caja rota, el juguete está bien", "Sin caja", "Rayado, funciona bien", "Le falta un accesorio", "Desteñido por el sol", "Fue de exhibición"];

export function FormOutlet({ editar, articulo, falla: fallaInicial, alGuardar, alCancelar }: {
  editar?: ItemOutlet; articulo?: ArticuloOutlet; falla?: string; alGuardar: (id: number, nuevo: boolean) => void; alCancelar: () => void;
}) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [art, setArt] = useState<ArticuloOutlet | null>(editar ? { id: editar.producto_id, sku: editar.sku, nombre: editar.nombre, precio: editar.precio_normal, foto: editar.ruta_thumb } : articulo ?? null);
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  const [falla, setFalla] = useState(editar?.falla ?? fallaInicial ?? "");
  const [precio, setPrecio] = useState(editar ? String(editar.precio) : "");
  const [cantidad, setCantidad] = useState(editar?.cantidad ?? 1);
  const [fotos, setFotos] = useState<(FotoOutlet | FotoComprimida)[]>(editar?.fotos ?? []);
  const [enWeb, setEnWeb] = useState(editar?.en_web ?? true);
  const [seguro, setSeguro] = useState(!!editar);
  const [ocupado, setOcupado] = useState<string | null>(null);

  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c || editar) return;
    setCodigo("");
    const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
    if (error) return avisar(mensajeError(error), "error");
    pitido(!!data?.encontrado);
    if (!data?.encontrado) return avisar(`El código ${c} no está cargado. Buscalo por nombre.`, "error");
    setArt({ id: data.id, sku: data.sku, nombre: data.nombre, precio: data.precio, foto: data.ruta_thumb });
  }
  useLectorTeclado(leer);

  async function agregarFotos(archivos: FileList | null) {
    if (!archivos?.length) return;
    setOcupado("Preparando la foto…");
    try {
      for (const a of [...archivos].slice(0, 4 - fotos.length)) { const f = await comprimirFoto(a); setFotos((l) => [...l, f].slice(0, 4)); }
    } catch (e) { avisar(mensajeError(e), "error"); } finally { setOcupado(null); }
  }

  async function guardar() {
    setOcupado("Guardando…");
    const nuevas: FotoOutlet[] = [];
    try {
      const rutas: FotoOutlet[] = [];
      for (const f of fotos) {
        if ("full" in f && typeof f.full === "string") { rutas.push(f as FotoOutlet); continue; }
        const s = await subirFoto(supabase, f as FotoComprimida);
        const r = { thumb: s.ruta_thumb, full: s.ruta_full };
        nuevas.push(r); rutas.push(r);
      }
      const { data, error } = await supabase.rpc("guardar_outlet", { p: { id: editar?.id ?? null, producto_id: art!.id, falla, precio: montoEscrito(precio), cantidad, fotos: rutas, en_web: enWeb } });
      if (error) throw error;
      const quitadas = (editar?.fotos ?? []).filter((v) => !rutas.some((r) => r.full === v.full));
      await borrarFotos(supabase, quitadas.flatMap((q) => [q.thumb, q.full])).catch(() => undefined);
      alGuardar(data.id, !editar);
    } catch (e) {
      await borrarFotos(supabase, nuevas.flatMap((q) => [q.thumb, q.full])).catch(() => undefined);
      avisar(mensajeError(e), "error");
      setOcupado(null);
    }
  }

  const monto = montoEscrito(precio);
  const baja = descuento(art?.precio ?? null, monto);
  const falta = !art ? "Elegí el artículo" : falla.trim().length < 4 ? "Escribí la falla" : monto <= 0 ? "Poné el precio" : art.precio !== null && monto >= art.precio ? "Tiene que ser más barato que el de lista"
    : enWeb && !fotos.length ? "Sacá una foto de la falla" : !seguro ? "Confirmá que no es peligroso" : null;
  return (
    <div className="mx-auto max-w-2xl space-y-3" data-testid="form-outlet">
      <h1 className="text-xl font-semibold">{editar ? "Cambiar outlet" : "Pasar uno a outlet"}</h1>
      <section className="tarjeta space-y-2 p-3">
        {art ? (
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urlFoto(art.foto)} alt="" className="size-16 shrink-0 rounded-xl bg-crema object-contain" />
            <div className="min-w-0 flex-1"><p className="font-medium leading-tight">{art.nombre}</p><p className="text-sm text-suave">{art.sku} · {art.precio === null ? "sin precio" : `de lista ${moneda(art.precio)}`}</p></div>
            {!editar && <button type="button" className="shrink-0 text-sm underline underline-offset-2" onClick={() => setArt(null)}>Es otro</button>}
          </div>
        ) : (
          <>
            <h2 className="font-semibold">¿Qué artículo es?</h2>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
              <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá o escribí el código" aria-label="Código" data-lector="propio" autoComplete="off" className="campo min-w-0 flex-1" enterKeyHint="go" />
              <button type="button" onClick={() => setCamara(true)} className="btn-primario px-3" aria-label="Escanear con la cámara"><IconoEscanear className="size-6" /></button>
            </form>
            <BuscarPorNombre alElegir={leer} />
          </>
        )}
      </section>

      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!falta && !ocupado) guardar(); }}>
        <section className="tarjeta space-y-2 p-3">
          <label className="block"><span className="etiqueta-campo">Qué falla tiene (lo lee el cliente)</span>
            <input className="campo" maxLength={300} value={falla} onChange={(e) => setFalla(e.target.value)} placeholder="Ej.: le falta una rueda chica, anda bien" /></label>
          <div className="flex flex-wrap gap-1.5">{FRECUENTES.map((t) => <button key={t} type="button" className={`chip ${falla === t ? "chip-activo" : ""}`} onClick={() => setFalla(t)}>{t}</button>)}</div>
        </section>

        <section className="tarjeta space-y-2 p-3">
          <p className="etiqueta-campo">Foto de la falla</p>
          {fotos.length > 0 && (
            <div className="flex flex-wrap gap-3 pt-1">
              {fotos.map((f, i) => (
                <div key={i} className="relative size-24">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={"previa" in f ? f.previa : urlFoto(f.thumb as string)} alt={`Foto ${i + 1} de la falla`} className="size-full rounded-xl bg-crema object-contain" />
                  <button type="button" aria-label={`Quitar la foto ${i + 1}`} className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full border border-borde bg-white shadow" onClick={() => setFotos((l) => l.filter((_, k) => k !== i))}><IconoCerrar className="size-4" /></button>
                </div>
              ))}
            </div>
          )}
          {fotos.length < 4 && (
            <div className="flex gap-2">
              <label className="btn-claro flex-1 cursor-pointer py-3"><IconoCamara /> Sacar foto<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { agregarFotos(e.target.files); e.target.value = ""; }} /></label>
              <label className="btn-claro flex-1 cursor-pointer py-3"><IconoFotos /> Galería<input type="file" accept="image/*" multiple hidden data-testid="galeria-outlet" onChange={(e) => { agregarFotos(e.target.files); e.target.value = ""; }} /></label>
            </div>
          )}
        </section>

        <section className="tarjeta space-y-3 p-3">
          <div className="grid grid-cols-[1fr_7rem] gap-3">
            <label className="block"><span className="etiqueta-campo">Precio de outlet{baja ? ` (−${baja}%)` : ""}</span><input inputMode="decimal" className="campo text-lg font-semibold" value={precio} onChange={(e) => setPrecio(e.target.value)} /></label>
            <label className="block"><span className="etiqueta-campo">Cuántas así</span><input type="number" min={Math.max(1, editar?.vendidas ?? 1)} max={999} className="campo text-lg" value={cantidad} onChange={(e) => setCantidad(Math.min(999, Math.max(1, Number(e.target.value) || 1)))} /></label>
          </div>
          {art?.precio != null && <div className="flex flex-wrap gap-1.5">{DESCUENTOS.map((d) => { const p = precioOutlet(art.precio!, d); return <button key={d} type="button" className={`chip ${monto === p ? "chip-activo" : ""}`} onClick={() => setPrecio(String(p))}>−{d}%</button>; })}</div>}
          <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-coral" checked={enWeb} onChange={(e) => setEnWeb(e.target.checked)} /><span>Mostrarlo en la sección Outlet de la web</span></label>
          <label className="flex items-start gap-2.5"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-coral" checked={seguro} onChange={(e) => setSeguro(e.target.checked)} /><span>La falla no lo hace peligroso para un chico<span className="block text-sm text-suave">Con piezas sueltas chicas, filos, pilas al aire o un cargador dañado no se vende: se tira o se devuelve.</span></span></label>
        </section>
        <div className="flex gap-2">
          <button type="button" className="btn-claro flex-1 py-3" onClick={alCancelar}>Cancelar</button>
          <button className="btn-primario flex-[2] py-3" disabled={!!falta || !!ocupado}>{ocupado ?? falta ?? (editar ? "Guardar" : "Guardar y hacer la etiqueta")}</button>
        </div>
      </form>
      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); leer(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}
