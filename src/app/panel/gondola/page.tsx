"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { CamaraContinua } from "@/componentes/panel/CamaraContinua";
import { BuscarPorNombre } from "@/componentes/panel/FichaPrecio";
import { mensajeError } from "@/lib/errores";
import { moneda, nombreVisible } from "@/lib/formato";
import { pitido, useLectorTeclado } from "@/lib/mostrador";
import {
  CLAVE_GONDOLA, MEDIDAS, armarHoja, cambioPrecio, cartelesPorHoja, componer, guardarImpresos, leerImpresos, medidaValida, pdfGondola, tomarEnvioGondola,
  type Cartel, type ClaveMedida, type Medida, type Medir, type OpcionesCartel,
} from "@/lib/gondola";
import { IconoCerrar, IconoEscanear } from "@/componentes/ui/Iconos";

type Articulo = { id: string; sku: string; nombre: string; precio: number | null; antes: number | null };
/** `nombre`: solo si se cambió el texto del cartelito (no toca el artículo). */
type Item = { id: string; cantidad: number; nombre?: string };
type Guardado = { items: Item[]; tamano: ClaveMedida | "propia"; propia: Medida; pb: boolean; fecha: boolean };

/** Los datos y el precio de hoy. Los archivados no vienen. */
async function traer(ids: string[]): Promise<Record<string, Articulo>> {
  const supabase = supabaseNavegador();
  const out: Record<string, Articulo> = {};
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await supabase.from("productos").select("id,sku,nombre,precio,precio_anterior,en_oferta,marcas(nombre)")
      .neq("estado", "archivado").in("id", ids.slice(i, i + 200));
    if (error) throw error;
    for (const p of (data ?? []) as unknown as { id: string; sku: string; nombre: string; precio: number | null; precio_anterior: number | null; en_oferta: boolean; marcas: { nombre: string } | null }[]) {
      out[p.id] = { id: p.id, sku: p.sku, nombre: nombreVisible(p.nombre, p.marcas?.nombre), precio: p.precio, antes: p.en_oferta ? p.precio_anterior : null };
    }
  }
  return out;
}

const hoy = () => new Date().toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

/** Cartelitos con el precio grande para los portaprecios de la góndola. */
export default function PaginaGondola() {
  const supabase = supabaseNavegador();
  const { avisar, confirmar } = usePanel();
  const [items, setItems] = useState<Item[]>([]);
  const [datos, setDatos] = useState<Record<string, Articulo>>({});
  const [cambiados, setCambiados] = useState<string[]>([]);
  const [tamano, setTamano] = useState<Guardado["tamano"]>("mediano");
  const [propia, setPropia] = useState<Medida>({ ancho: 80, alto: 40 });
  const [pb, setPb] = useState(true);
  const [fecha, setFecha] = useState(true);
  const [listo, setListo] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [camara, setCamara] = useState(false);
  const [trabajando, setTrabajando] = useState(false);

  const arrancado = useRef(false);
  useEffect(() => {
    if (arrancado.current) return;
    arrancado.current = true;
    let g: Guardado | null = null;
    try { g = JSON.parse(localStorage.getItem(CLAVE_GONDOLA) ?? "null"); } catch { /* nada */ }
    const enviados = tomarEnvioGondola();
    const impresos = leerImpresos();
    (async () => {
      const lista = sumar(g?.items ?? [], enviados);
      const d = await traer([...new Set([...lista.map((i) => i.id), ...Object.keys(impresos)])]);
      setDatos(d);
      setItems(lista.filter((i) => d[i.id]));
      setCambiados(Object.keys(impresos).filter((id) => d[id] && cambioPrecio(impresos[id]!, d[id]!)));
      if (g) {
        setTamano(g.tamano === "propia" || g.tamano in MEDIDAS ? g.tamano : "mediano");
        setPropia(medidaValida(g.propia)); setPb(g.pb); setFecha(g.fecha);
      }
      setListo(true); // si falla la conexión no se marca listo: así no se pisa la lista guardada
    })().catch((e) => avisar(mensajeError(e), "error"));
  }, [avisar]);

  useEffect(() => {
    if (!listo) return;
    try { localStorage.setItem(CLAVE_GONDOLA, JSON.stringify({ items, tamano, propia, pb, fecha } satisfies Guardado)); } catch { /* nada */ }
  }, [listo, items, tamano, propia, pb, fecha]);

  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c || !listo) return;
    setCodigo("");
    try {
      const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
      if (error) throw error;
      pitido(!!data?.encontrado);
      if (!data?.encontrado) return avisar(`No hay ningún artículo con el código ${c}`, "error");
      if (items.some((i) => i.id === data.id)) return avisar(`${data.nombre} ya está en la lista`);
      const d = await traer([data.id]);
      if (!d[data.id]) return avisar(`${data.nombre} está archivado`, "error");
      setDatos((x) => ({ ...x, ...d }));
      setItems((l) => sumar(l, [data.id]));
    } catch (e) {
      avisar(mensajeError(e), "error");
    }
  }
  useLectorTeclado(leer);

  const medida: Medida = tamano === "propia" ? medidaValida(propia) : MEDIDAS[tamano];
  const hoja = armarHoja(medida);
  const op: OpcionesCartel = { pb, fecha: fecha ? hoy() : null };
  const cambiar = (id: string, c: Partial<Item>) => setItems((l) => l.map((x) => (x.id === id ? { ...x, ...c } : x)));
  const imprimibles = items.filter((i) => i.cantidad > 0 && datos[i.id]?.precio != null);
  const sinPrecio = items.filter((i) => datos[i.id]?.precio === null).length;
  const total = imprimibles.reduce((n, i) => n + i.cantidad, 0);
  const hojas = Math.ceil(total / cartelesPorHoja(hoja));

  async function descargar() {
    setTrabajando(true);
    try {
      // el precio de este momento, por si cambió con la pantalla abierta
      const d = await traer(items.map((i) => i.id));
      setDatos((x) => ({ ...x, ...d }));
      const van = items.filter((i) => i.cantidad > 0 && d[i.id]?.precio != null);
      if (!van.length) return avisar("Ninguno tiene precio cargado", "error");
      const carteles = van.flatMap((i) => Array.from({ length: i.cantidad }, () => cartel(d[i.id]!, i)));
      const url = URL.createObjectURL(await pdfGondola(carteles, medida, op));
      const a = document.createElement("a");
      a.href = url;
      a.download = `precios gondola ${new Date().toLocaleDateString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" })}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      guardarImpresos({ ...leerImpresos(), ...Object.fromEntries(van.map((i) => [i.id, { precio: d[i.id]!.precio!, antes: d[i.id]!.antes }])) });
      setCambiados((l) => l.filter((id) => !van.some((i) => i.id === id)));
      avisar("PDF listo ✔ Si después cambia un precio, te aviso acá para reimprimirlo.");
    } catch (e) {
      avisar(`No se pudo armar el PDF: ${mensajeError(e)}`, "error");
    } finally {
      setTrabajando(false);
    }
  }

  function ignorarCambios() {
    const i = leerImpresos();
    for (const id of cambiados) i[id] = { precio: datos[id]!.precio!, antes: datos[id]!.antes };
    guardarImpresos(i);
    setCambiados([]);
  }

  const primero = imprimibles[0];
  const ejemplo: Cartel = primero ? cartel(datos[primero.id]!, primero) : { sku: "PB-000000", nombre: "Nombre del artículo", precio: 12500, antes: null };

  return (
    <div className="space-y-4 pb-24 md:pb-0">
      <div>
        <h1 className="text-xl font-semibold">Carteles de precio para la góndola</h1>
        <p className="text-sm text-suave">Cartelitos con el precio grande, en hojas A4, para recortar y poner en los portaprecios.</p>
      </div>

      {cambiados.length > 0 && (
        <section className="tarjeta space-y-2 border-coral p-3" data-testid="precios-cambiados">
          <p className="font-semibold">{cambiados.length === 1 ? "Cambió el precio de 1 artículo" : `Cambió el precio de ${cambiados.length} artículos`} desde que lo{cambiados.length === 1 ? "" : "s"} imprimiste</p>
          <ul className="text-sm text-suave">
            {cambiados.slice(0, 5).map((id) => <li key={id} className="truncate">{datos[id]!.nombre} · ahora {moneda(datos[id]!.precio)}</li>)}
            {cambiados.length > 5 && <li>y {cambiados.length - 5} más</li>}
          </ul>
          <div className="flex gap-2">
            <button type="button" className="btn-primario flex-1" onClick={() => { setItems((l) => sumar(l, cambiados)); setCambiados([]); }}>Agregar a la lista</button>
            <button type="button" className="btn-claro" onClick={ignorarCambios}>No hace falta</button>
          </div>
        </section>
      )}

      <section className="tarjeta space-y-2 p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá o escribí el código o el PB" aria-label="Código"
            data-lector="propio" className="campo min-w-0 flex-1" enterKeyHint="go" />
          <button type="button" onClick={() => setCamara((c) => !c)} className="btn-primario px-3" aria-pressed={camara} aria-label={camara ? "Apagar la cámara" : "Escanear con la cámara"}>
            {camara ? <IconoCerrar className="size-6" /> : <IconoEscanear className="size-6" />}
          </button>
        </form>
        {camara && <CamaraContinua lado="environment" alLeer={leer} />}
        <BuscarPorNombre alElegir={leer} />
        <p className="text-xs text-suave">Para mandar varios juntos: en Artículos, tildalos y tocá «Carteles de precio».</p>
      </section>

      <section className="tarjeta p-3" data-testid="lista-gondola">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="font-semibold">Para imprimir</h2>
          {items.length > 0 && <button type="button" className="text-sm text-suave underline" onClick={async () => { if (await confirmar("¿Vaciar la lista?")) setItems([]); }}>Vaciar</button>}
        </div>
        {!listo ? <p className="py-4 text-center text-suave">Cargando…</p> : items.length === 0 ? (
          <p className="py-4 text-center text-suave">Escaneá los artículos de la góndola o buscalos por nombre.</p>
        ) : (
          <ul className="divide-y divide-borde">
            {items.map((i) => {
              const d = datos[i.id];
              if (!d) return null;
              return (
                <li key={i.id} className="space-y-1 py-2">
                  <div className="flex items-center gap-1">
                    <input value={i.nombre ?? d.nombre} onChange={(e) => cambiar(i.id, { nombre: e.target.value })} onBlur={(e) => { if (!e.target.value.trim()) cambiar(i.id, { nombre: undefined }); }}
                      aria-label={`Texto del cartel de ${d.sku}`} maxLength={120} className="min-w-0 flex-1 rounded-md border border-dashed border-borde bg-transparent px-2 py-1 text-sm focus:border-solid" />
                    <button type="button" aria-label={`Quitar ${d.nombre}`} className="shrink-0 p-1.5 text-suave hover:text-red-700" onClick={() => setItems((l) => l.filter((x) => x.id !== i.id))}><IconoCerrar className="size-4" /></button>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-2">
                    <p className="min-w-0 text-sm">
                      {d.precio === null ? <span className="text-coral-oscuro">Sin precio: no se imprime</span> : <b className="tabular-nums">{moneda(d.precio)}</b>}
                      {d.precio !== null && d.antes !== null && <span className="ml-1 text-xs text-suave line-through">{moneda(d.antes)}</span>}
                      <span className="text-xs text-suave"> · {d.sku}</span>
                    </p>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button type="button" aria-label={`Un cartel menos de ${d.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => cambiar(i.id, { cantidad: Math.max(1, i.cantidad - 1) })}>−</button>
                      <span className="w-8 text-center font-bold tabular-nums">{i.cantidad}</span>
                      <button type="button" aria-label={`Un cartel más de ${d.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => cambiar(i.id, { cantidad: Math.min(99, i.cantidad + 1) })}>+</button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {items.length > 0 && <p className="pt-1 text-xs text-suave">Podés acortar el texto del cartel: no cambia el nombre del artículo.</p>}
      </section>

      <section className="tarjeta space-y-3 p-3">
        <h2 className="font-semibold">Medida del papel</h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Medida">
          {([...(Object.keys(MEDIDAS) as ClaveMedida[]), "propia"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={tamano === k} onClick={() => setTamano(k)}
              className={`rounded-xl border-2 p-2 text-center ${tamano === k ? "border-coral bg-coral/10" : "border-borde bg-white"}`}>
              <span className="block font-semibold">{k === "propia" ? "A medida" : MEDIDAS[k].nombre}</span>
              <span className="block text-xs text-suave">{k === "propia" ? "la escribís vos" : `${MEDIDAS[k].ancho / 10} × ${MEDIDAS[k].alto / 10} cm`}</span>
            </button>
          ))}
        </div>
        {tamano === "propia" && (
          <div className="flex flex-wrap items-end gap-3 text-sm">
            <CampoMm texto="Ancho (mm)" valor={propia.ancho} alCambiar={(ancho) => setPropia((p) => medidaValida({ ...p, ancho }))} />
            <CampoMm texto="Alto (mm)" valor={propia.alto} alCambiar={(alto) => setPropia((p) => medidaValida({ ...p, alto }))} />
            <p className="basis-full text-xs text-suave">Medí el papel que entra adentro del portaprecio y restale 1 mm, para que pase sin doblarse.</p>
          </div>
        )}
        <VistaPrevia cartel={ejemplo} medida={medida} op={op} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={pb} onChange={(e) => setPb(e.target.checked)} /> Mostrar el PB</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={fecha} onChange={(e) => setFecha(e.target.checked)} /> Mostrar la fecha, para saber de cuándo es el precio</label>
      </section>

      <div className="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 -mx-4 space-y-1 border-t border-borde bg-crema/95 px-4 py-3 backdrop-blur md:bottom-0">
        <p className="text-center text-xs text-suave" data-testid="resumen-gondola">
          {total} {total === 1 ? "cartel" : "carteles"} · {hojas} {hojas === 1 ? "hoja" : "hojas"} A4 ({cartelesPorHoja(hoja)} por hoja)
          {sinPrecio > 0 && ` · ${sinPrecio} sin precio`}
        </p>
        <button type="button" className="btn-primario w-full py-3" disabled={!total || trabajando} onClick={descargar}>{trabajando ? "Armando el PDF…" : "Descargar PDF para imprimir"}</button>
        <p className="text-center text-xs text-suave">Al imprimir, elegí «Tamaño real» o «Escala 100 %» (no «Ajustar a la página»).</p>
      </div>
    </div>
  );
}

const cartel = (a: Articulo, i: Item): Cartel => ({ sku: a.sku, nombre: i.nombre?.trim() || a.nombre, precio: a.precio!, antes: a.antes });

/** Agrega los que no estaban (uno de cada uno); los repetidos quedan como estaban. */
function sumar(lista: Item[], ids: string[]): Item[] {
  const hay = new Set(lista.map((i) => i.id));
  return [...lista, ...[...new Set(ids)].filter((id) => !hay.has(id)).map((id) => ({ id, cantidad: 1 }))];
}

/** Se corrige al salir del campo, para poder borrar y escribir tranquilo. */
function CampoMm({ texto, valor, alCambiar }: { texto: string; valor: number; alCambiar: (n: number) => void }) {
  const [t, setT] = useState<string | null>(null);
  return (
    <label>
      <span className="etiqueta-campo">{texto}</span>
      <input inputMode="decimal" value={t ?? String(valor).replace(".", ",")} onChange={(e) => setT(e.target.value)}
        onBlur={() => { if (t !== null) { const n = Number(t.replace(",", ".")); if (n > 0) alCambiar(n); setT(null); } }}
        className="campo w-24 py-1" />
    </label>
  );
}

function VistaPrevia({ cartel, medida, op }: { cartel: Cartel; medida: Medida; op: OpcionesCartel }) {
  const lienzo = useRef<CanvasRenderingContext2D | null>(null);
  const medir = useCallback<Medir>((texto, tam, negrita) => {
    lienzo.current ??= document.createElement("canvas").getContext("2d");
    if (!lienzo.current) return texto.length * tam * 0.55;
    lienzo.current.font = `${negrita ? "bold " : ""}100px Helvetica, Arial, sans-serif`;
    return (lienzo.current.measureText(texto).width * tam) / 100;
  }, []);
  const { textos, fondos } = useMemo(() => componer(cartel, medida, op, medir), [cartel, medida, op, medir]);
  return (
    <svg viewBox={`0 0 ${medida.ancho} ${medida.alto}`} role="img" aria-label={`Vista previa: ${cartel.nombre}, ${moneda(cartel.precio)}`} data-testid="vista-previa"
      className="mx-auto max-h-60 w-full max-w-sm rounded-sm border border-tinta/30 bg-white" fontFamily="Helvetica, Arial, sans-serif">
      {fondos.map((f, i) => <rect key={i} x={f.x} y={f.y} width={f.ancho} height={f.alto} />)}
      {textos.map((t, i) => (
        <g key={i}>
          <text x={t.x} y={t.y} fontSize={t.tam} fontWeight={t.negrita ? 700 : 400} fill={t.blanco ? "#fff" : "#000"} textAnchor={t.lado === "izq" ? "start" : t.lado === "der" ? "end" : "middle"}>{t.texto}</text>
          {t.tachado && <line x1={t.x} x2={t.x + t.tachado} y1={t.y - t.tam * 0.27} y2={t.y - t.tam * 0.27} stroke="#000" strokeWidth={t.tam * 0.07} />}
        </g>
      ))}
    </svg>
  );
}
