"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ConCodigoPropio } from "@/componentes/panel/ConCodigoPropio";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { Escaner } from "@/componentes/panel/Escaner";
import { BuscarPorNombre } from "@/componentes/panel/FichaPrecio";
import { mensajeError } from "@/lib/errores";
import { pitido, useLectorTeclado } from "@/lib/mostrador";
import { digitoEan13, esEan13 } from "@/lib/ean13";
import { FORMATOS, hojasNecesarias, numerosEan, pdfEtiquetas, porHoja, type ClaveFormato } from "@/lib/etiquetas";
import { CLAVE_LISTA, codigoInterno, tomarEnvio, type Pedido } from "@/lib/etiquetasLista";
import { IconoCerrar, IconoEscanear } from "@/componentes/ui/Iconos";

type Ficha = { id: string; sku: string; nombre: string; codigo: string | null };
type Guardado = { items: Pedido[]; formato: ClaveFormato; corte: boolean; lista: boolean };

/** El código de barras de fábrica que ya tiene (EAN-13, o UPC-12 como EAN-13), si tiene. */
function deFabrica(codigos: { codigo: string }[]): string | null {
  const ean = codigos.map((c) => c.codigo).filter(esEan13);
  const propio = ean.find((c) => !c.startsWith("20")) ?? ean[0];
  if (propio) return propio;
  return codigos.map((c) => `0${c.codigo}`).find((c) => /^\d{13}$/.test(c) && esEan13(c)) ?? null;
}

async function fichas(ids: string[]): Promise<Ficha[]> {
  const supabase = supabaseNavegador();
  const out: Ficha[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("productos").select("id,sku,nombre,codigos(codigo)").in("id", ids.slice(i, i + 200));
    if (error) throw error;
    for (const p of (data ?? []) as unknown as { id: string; sku: string; nombre: string; codigos: { codigo: string }[] }[]) {
      out.push({ id: p.id, sku: p.sku, nombre: p.nombre, codigo: deFabrica(p.codigos) });
    }
  }
  return out;
}

/** Etiquetas con código de barras: se arma la lista, se elige el tamaño y se baja el PDF para imprimir. */
export default function PaginaEtiquetas() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const [items, setItems] = useState<Pedido[]>([]);
  const [datos, setDatos] = useState<Record<string, Ficha>>({});
  const [formato, setFormato] = useState<ClaveFormato>("mediano");
  const [inicio, setInicio] = useState(1);
  const [corte, setCorte] = useState(true);
  const [lista, setLista] = useState(true);
  const [listo, setListo] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [version, setVersion] = useState(0); // cuenta los PDF que crearon códigos: hay que volver a listar
  const [sinCodigo, setSinCodigo] = useState<number | null>(null);

  // lo guardado en el equipo + lo que mandaron otras pantallas (una sola vez)
  const arrancado = useRef(false);
  useEffect(() => {
    if (arrancado.current) return;
    arrancado.current = true;
    let guardado: Guardado | null = null;
    try { guardado = JSON.parse(localStorage.getItem(CLAVE_LISTA) ?? "null"); } catch { /* nada */ }
    const envio = tomarEnvio();
    (async () => {
      let lista0 = guardado?.items ?? [];
      const ids = [...new Set([...lista0.map((i) => i.id), ...(envio?.items ?? []).map((i) => i.id)])];
      const f = ids.length ? await fichas(ids) : [];
      const mapa = Object.fromEntries(f.map((x) => [x.id, x]));
      if (envio) {
        const nuevos = envio.items.filter((i) => mapa[i.id] && !(envio.soloSinCodigo && mapa[i.id]!.codigo));
        lista0 = sumar(lista0, nuevos);
        if (envio.soloSinCodigo && nuevos.length < envio.items.length) {
          avisar(`${envio.items.length - nuevos.length} ya tenían código de barras de fábrica: no hacen falta etiquetas.`);
        }
      }
      setDatos(mapa);
      setItems(lista0.filter((i) => mapa[i.id]));
      if (guardado) { setFormato(guardado.formato in FORMATOS ? guardado.formato : "mediano"); setCorte(guardado.corte); setLista(guardado.lista); }
      setListo(true);
    })().catch((e) => { avisar(mensajeError(e), "error"); setListo(true); });
    supabase.from("productos").select("id", { count: "exact", head: true }).neq("estado", "archivado").filter("sin_barras", "is", true)
      .then(({ count }) => setSinCodigo(count ?? null));
  }, [supabase, avisar]);

  useEffect(() => {
    if (!listo) return;
    try { localStorage.setItem(CLAVE_LISTA, JSON.stringify({ items, formato, corte, lista } satisfies Guardado)); } catch { /* nada */ }
  }, [listo, items, formato, corte, lista]);

  const f = FORMATOS[formato];
  useEffect(() => { setInicio((n) => Math.min(n, porHoja(f))); }, [f]);

  async function agregar(ids: string[], cantidad = 1) {
    const faltan = ids.filter((id) => !datos[id]);
    if (faltan.length) {
      const f = await fichas(faltan);
      setDatos((d) => ({ ...d, ...Object.fromEntries(f.map((x) => [x.id, x])) }));
    }
    setItems((l) => sumar(l, ids.map((id) => ({ id, cantidad }))));
  }

  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c) return;
    setCodigo("");
    const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
    if (error) return avisar(mensajeError(error), "error");
    pitido(!!data?.encontrado);
    if (!data?.encontrado) return avisar(`No hay ningún artículo con el código ${c}`, "error");
    await agregar([data.id]);
  }
  useLectorTeclado(leer);

  async function agregarSinCodigo() {
    if (!sinCodigo) return;
    if (sinCodigo > 300 && !await confirmar(`Son ${sinCodigo} artículos. ¿Agregarlos todos (1 etiqueta de cada uno)?`)) return;
    setTrabajando("Buscando los que no tienen código…");
    try {
      const ids: string[] = [];
      for (let desde = 0; ; desde += 1000) {
        const { data, error } = await supabase.from("productos").select("id").neq("estado", "archivado").filter("sin_barras", "is", true)
          .order("nombre").range(desde, desde + 999);
        if (error) throw error;
        ids.push(...(data ?? []).map((p) => p.id));
        if (!data || data.length < 1000) break;
      }
      await agregar(ids.filter((id) => !items.some((i) => i.id === id)));
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setTrabajando(null);
    }
  }

  async function descargar() {
    const pedidos = items.filter((i) => i.cantidad > 0);
    if (!pedidos.length) return;
    setTrabajando("Armando el PDF…");
    try {
      // el código de cada uno (los que no tienen, se crea y se guarda en el artículo)
      const { data, error } = await supabase.rpc("codigos_etiqueta", { p_productos: pedidos.map((i) => i.id) });
      if (error) throw error;
      const cod = Object.fromEntries(data.map((d) => [d.producto_id, d.codigo]));
      const nuevos = data.filter((d) => d.nuevo).length;
      if (nuevos) setVersion((v) => v + 1);
      const filas = pedidos.filter((i) => cod[i.id]).map((i) => ({ sku: datos[i.id]!.sku, nombre: datos[i.id]!.nombre, codigo: cod[i.id]!, cantidad: i.cantidad }));
      const pdf = await pdfEtiquetas(filas, f, { inicio, corte, lista });
      const url = URL.createObjectURL(pdf);
      const a = document.createElement("a");
      a.href = url;
      a.download = `etiquetas ${f.nombre.toLowerCase()} ${new Date().toISOString().slice(0, 10)}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setDatos((d) => Object.fromEntries(Object.entries(d).map(([id, x]) => [id, cod[id] ? { ...x, codigo: cod[id]! } : x])));
      avisar(nuevos ? `PDF listo ✔ ${nuevos === 1 ? "Se guardó 1 código nuevo" : `Se guardaron ${nuevos} códigos nuevos`}: Consultar y Cobrar ya los reconocen.` : "PDF listo ✔");
      supabase.from("productos").select("id", { count: "exact", head: true }).neq("estado", "archivado").filter("sin_barras", "is", true)
        .then(({ count }) => setSinCodigo(count ?? null));
    } catch (e) {
      avisar(`No se pudo armar el PDF: ${mensajeError(e)}`, "error");
    } finally {
      setTrabajando(null);
    }
  }

  const total = items.reduce((n, i) => n + i.cantidad, 0);
  const hojas = hojasNecesarias(total, f, inicio);
  const nuevosPorCrear = items.filter((i) => datos[i.id] && !datos[i.id]!.codigo).length;

  return (
    <div className="space-y-4 pb-24 md:pb-0">
      <div>
        <h1 className="text-xl font-semibold">Etiquetas con código</h1>
        <p className="text-sm text-suave">
          Para los artículos que no traen código de barras: se les crea uno (empieza con 20, uso interno) y se imprime en hojas A4 para recortar o en hojas autoadhesivas.
        </p>
      </div>

      <section className="tarjeta space-y-2 p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá o escribí el código o el PB" aria-label="Código"
            data-lector="propio" className="campo min-w-0 flex-1" enterKeyHint="go" />
          <button type="button" onClick={() => setCamara(true)} className="btn-primario px-3" aria-label="Escanear con la cámara"><IconoEscanear className="size-6" /></button>
        </form>
        <BuscarPorNombre alElegir={(sku) => leer(sku)} />
        {!!sinCodigo && (
          <button type="button" className="btn-claro w-full" disabled={!!trabajando} onClick={agregarSinCodigo}>
            + Agregar los que no tienen código de barras ({sinCodigo.toLocaleString("es-AR")})
          </button>
        )}
      </section>

      <ConCodigoPropio version={version} cantidades={Object.fromEntries(items.map((i) => [i.id, i.cantidad]))}
        alAgregar={(ids) => { agregar(ids).catch((e) => avisar(mensajeError(e), "error")); }} />

      <section className="tarjeta p-3" data-testid="lista-etiquetas">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="font-semibold">Para imprimir</h2>
          {items.length > 0 && <button type="button" className="text-sm text-suave underline" onClick={async () => { if (await confirmar("¿Vaciar la lista?")) setItems([]); }}>Vaciar</button>}
        </div>
        {!listo ? <p className="py-4 text-center text-suave">Cargando…</p> : items.length === 0 ? (
          <p className="py-4 text-center text-suave">Escaneá, buscá por nombre o agregá los que no tienen código.</p>
        ) : (
          <ul className="divide-y divide-borde">
            {items.map((i) => {
              const d = datos[i.id];
              if (!d) return null;
              const cod = d.codigo ?? codigoInterno(d.sku, digitoEan13);
              return (
                <li key={i.id} className="flex items-center gap-2 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-1 text-sm">{d.nombre}</p>
                    <p className="text-xs text-suave">
                      {d.sku} · <span className="font-mono">{numerosEan(cod)}</span>{" "}
                      {d.codigo ? (d.codigo.startsWith("20") ? "(interno)" : "(de fábrica)") : <span className="text-coral">(se crea al descargar)</span>}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button type="button" aria-label={`Una etiqueta menos de ${d.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => setItems((l) => l.map((x) => (x.id === i.id ? { ...x, cantidad: Math.max(0, x.cantidad - 1) } : x)))}>−</button>
                    <input aria-label={`Etiquetas de ${d.nombre}`} inputMode="numeric" value={i.cantidad}
                      onChange={(e) => { const n = Math.min(999, Number(e.target.value.replace(/\D/g, "") || 0)); setItems((l) => l.map((x) => (x.id === i.id ? { ...x, cantidad: n } : x))); }}
                      className="w-11 rounded-md border border-transparent bg-transparent text-center font-bold tabular-nums focus:border-borde" />
                    <button type="button" aria-label={`Una etiqueta más de ${d.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => setItems((l) => l.map((x) => (x.id === i.id ? { ...x, cantidad: x.cantidad + 1 } : x)))}>+</button>
                  </div>
                  <button type="button" aria-label={`Quitar ${d.nombre}`} className="shrink-0 p-1 text-suave hover:text-red-700" onClick={() => setItems((l) => l.filter((x) => x.id !== i.id))}><IconoCerrar className="size-4" /></button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="tarjeta space-y-3 p-3">
        <h2 className="font-semibold">Tamaño de la etiqueta</h2>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Tamaño">
          {(Object.keys(FORMATOS) as ClaveFormato[]).map((k) => {
            const x = FORMATOS[k];
            return (
              <button key={k} type="button" role="radio" aria-checked={formato === k} onClick={() => setFormato(k)}
                className={`rounded-xl border-2 p-2 text-center ${formato === k ? "border-coral bg-coral/10" : "border-borde bg-white"}`}>
                <span className="mx-auto mb-1 block rounded-sm border border-tinta/40 bg-white" style={{ width: x.ancho * 0.9, height: x.alto * 0.9 }} aria-hidden="true" />
                <span className="block font-semibold">{x.nombre}</span>
                <span className="block text-xs text-suave">{x.detalle}</span>
                <span className="block text-xs font-medium">{porHoja(x)} por hoja</span>
              </button>
            );
          })}
        </div>
        <p className="text-xs text-suave">Más grande se lee más fácil desde lejos y con lectores comunes; el chico es para juguetes chicos. Con impresora de tinta, el mediano es el más seguro.</p>
        <label className="flex items-center gap-2 text-sm">
          Empezar en la etiqueta n.º
          <input type="number" min={1} max={porHoja(f)} value={inicio} onChange={(e) => setInicio(Math.min(porHoja(f), Math.max(1, Number(e.target.value) || 1)))}
            aria-label="Empezar en la etiqueta" className="campo w-20 py-1" />
          <span className="text-xs text-suave">(para usar una hoja ya empezada)</span>
        </label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={corte} onChange={(e) => setCorte(e.target.checked)} /> Líneas de corte (para recortar con tijera o guillotina)</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={lista} onChange={(e) => setLista(e.target.checked)} /> Agregar una hoja con la lista de qué etiqueta es de qué artículo</label>
      </section>

      <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 -mx-4 space-y-1 border-t border-borde bg-crema/95 px-4 py-3 backdrop-blur md:bottom-0">
        <p className="text-center text-xs text-suave" data-testid="resumen-etiquetas">
          {total} {total === 1 ? "etiqueta" : "etiquetas"} · {hojas} {hojas === 1 ? "hoja" : "hojas"} A4{lista && total ? " + la lista" : ""}
          {nuevosPorCrear > 0 && ` · se crean ${nuevosPorCrear} ${nuevosPorCrear === 1 ? "código" : "códigos"}`}
        </p>
        <button type="button" className="btn-primario w-full py-3" disabled={!total || !!trabajando} onClick={descargar}>
          {trabajando ?? "Descargar PDF para imprimir"}
        </button>
        <p className="text-center text-xs text-suave">Al imprimir, elegí «Tamaño real» o «Escala 100 %» (no «Ajustar a la página»).</p>
      </div>

      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); leer(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}

function sumar(lista: Pedido[], nuevos: Pedido[]): Pedido[] {
  const r = [...lista];
  for (const n of nuevos) {
    const i = r.findIndex((x) => x.id === n.id);
    if (i >= 0) r[i] = { ...r[i]!, cantidad: r[i]!.cantidad + n.cantidad };
    else r.push({ ...n });
  }
  return r;
}
