"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { Escaner } from "@/componentes/panel/Escaner";
import { NoEncontrado } from "@/componentes/panel/Escanear";
import { BuscarPorNombre } from "@/componentes/panel/FichaPrecio";
import { mensajeError } from "@/lib/errores";
import { esCodigoDeBarras, urlFoto } from "@/lib/formato";
import { pitido, useLectorTeclado } from "@/lib/mostrador";
import { descargarExcel } from "@/lib/excel";
import { IconoCerrar, IconoEscanear } from "@/componentes/ui/Iconos";
import type { ConsultaMostrador, ParaPedir } from "@/lib/supabase/database.types";

type Contado = { id: string; sku: string; nombre: string; foto: string | null; sistema: number | null; contado: number; orden: number };
type Conteo = { nota: string; items: Record<string, Contado> };
const CLAVE = "patitos.conteo";

function leerGuardado(): Conteo | null {
  try { const t = localStorage.getItem(CLAVE); return t ? (JSON.parse(t) as Conteo) : null; } catch { return null; }
}
function guardarLocal(c: Conteo | null) {
  try { if (c) localStorage.setItem(CLAVE, JSON.stringify(c)); else localStorage.removeItem(CLAVE); } catch { /* sin espacio: sigue en memoria */ }
}

/** Control de stock: contar por estante, y lo que conviene pedir según lo que se vende. */
export default function PaginaStock() {
  const [conteo, setConteo] = useState<Conteo | null>(null);
  const [guardado, setGuardado] = useState<Conteo | null>(null);
  useEffect(() => { setGuardado(leerGuardado()); }, []);

  function cambiar(c: Conteo | null) {
    setConteo(c);
    guardarLocal(c);
    if (!c) setGuardado(null);
  }

  if (conteo) return <Contar conteo={conteo} cambiar={cambiar} />;
  return <Inicio guardado={guardado} empezar={(c) => cambiar(c)} />;
}

function Inicio({ guardado, empezar }: { guardado: Conteo | null; empezar: (c: Conteo) => void }) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [dias, setDias] = useState(30);
  const [cobertura, setCobertura] = useState(30);
  const { datos: resumen, error, recargar } = useCargar(async () => {
    const { data, error } = await supabase.rpc("resumen_stock");
    if (error) throw error;
    return data;
  });
  const { datos: pedir } = useCargar(async () => {
    const { data, error } = await supabase.rpc("para_pedir", { p_dias: dias, p_cobertura: cobertura });
    if (error) throw error;
    return data;
  }, [dias, cobertura]);

  const grupos = new Map<string, ParaPedir[]>();
  (pedir ?? []).forEach((p) => {
    const g = p.proveedor ?? (p.marca ? `Marca ${p.marca}` : "Sin proveedor");
    grupos.set(g, [...(grupos.get(g) ?? []), p]);
  });

  async function excel() {
    try {
      await descargarExcel(`para pedir ${new Date().toISOString().slice(0, 10)}`, [{
        nombre: "Para pedir",
        columnas: [{ titulo: "Proveedor", ancho: 22 }, { titulo: "Marca", ancho: 18 }, { titulo: "Artículo", ancho: 48 }, { titulo: "SKU", ancho: 12 },
          { titulo: "Hay", ancho: 8 }, { titulo: `Vendidos (${dias} días)`, ancho: 16 }, { titulo: "Sugerido", ancho: 10 }, { titulo: "Pedir", ancho: 10 }],
        filas: (pedir ?? []).map((p) => [p.proveedor, p.marca, p.nombre, p.sku, p.stock, p.vendidos, p.sugerido, null]),
      }]);
    } catch (e) {
      avisar(`No se pudo armar el Excel: ${mensajeError(e)}`, "error");
    }
  }

  const pct = resumen && resumen.articulos ? Math.round((resumen.contados / resumen.articulos) * 100) : 0;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Control de stock</h1>

      {error && !resumen ? <ErrorCarga error={error} reintentar={recargar} /> : resumen && (
        <section className="tarjeta space-y-3 p-4" data-testid="resumen-stock">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="font-semibold">Contados: {resumen.contados.toLocaleString("es-AR")} de {resumen.articulos.toLocaleString("es-AR")}</p>
              <span className="text-sm text-suave">{pct}%</span>
            </div>
            <div className="mt-1 h-2 overflow-hidden rounded-full bg-crema"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} /></div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-xl bg-red-50 p-2"><p className="text-xl font-bold text-red-700">{resumen.agotados}</p><p className="text-red-800">sin unidades</p></div>
            <div className="rounded-xl bg-amber-50 p-2"><p className="text-xl font-bold text-amber-700">{resumen.pocas}</p><p className="text-amber-900">quedan 1 o 2</p></div>
            <div className="rounded-xl bg-crema p-2"><p className="text-xl font-bold">{resumen.hace_mucho}</p><p className="text-suave">contados hace +3 meses</p></div>
          </div>
        </section>
      )}

      {guardado && Object.keys(guardado.items).length > 0 ? (
        <div className="space-y-2">
          <button className="btn-primario w-full py-4 text-lg" onClick={() => empezar(guardado)}>
            Seguir el conteo ({Object.keys(guardado.items).length} {Object.keys(guardado.items).length === 1 ? "artículo" : "artículos"})
          </button>
          <button className="btn-claro w-full" onClick={() => { if (confirm("¿Descartar el conteo sin guardar?")) { guardarLocal(null); empezar({ nota: "", items: {} }); } }}>Empezar otro conteo</button>
        </div>
      ) : (
        <button className="btn-primario w-full py-4 text-lg" onClick={() => empezar({ nota: "", items: {} })}>
          <IconoEscanear className="size-6" /> Contar un estante
        </button>
      )}

      <details className="tarjeta p-4 text-sm">
        <summary className="cursor-pointer font-medium">¿Cómo funciona?</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-suave">
          <li>Se cuenta de a un estante: escaneás cada unidad (pita y suma) y al final guardás. Lo que no escaneaste no se toca.</li>
          <li>Si un artículo está en dos lugares, contá todas sus unidades en el mismo conteo.</li>
          <li>Desde ahí, cada venta en <strong>Cobrar</strong> resta, anular una venta devuelve y <strong>Cargar desde factura</strong> suma.</li>
          <li>La web cambia sola: con 1 o 2 dice «Quedan pocas» y con 0, «Agotado».</li>
          <li>Lo que todavía no se contó sigue como siempre (la disponibilidad se elige a mano).</li>
          <li>Conviene contar un estante por semana: así los números se mantienen bien sin cerrar el local.</li>
        </ul>
      </details>

      <section className="space-y-2" data-testid="para-pedir">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Para pedir</h2>
          {!!pedir?.length && <button className="btn-claro" onClick={excel}>⬇ Descargar Excel</button>}
        </div>
        <p className="text-sm text-suave">
          Lo contado que se está terminando. «Sugerido» es lo que se vendería en{" "}
          <select aria-label="Días que tiene que alcanzar" className="rounded-md border border-borde bg-white px-1" value={cobertura} onChange={(e) => setCobertura(Number(e.target.value))}>
            {[15, 30, 45, 60, 90].map((d) => <option key={d} value={d}>{d} días</option>)}
          </select>{" "}
          al ritmo de los últimos{" "}
          <select aria-label="Días de ventas" className="rounded-md border border-borde bg-white px-1" value={dias} onChange={(e) => setDias(Number(e.target.value))}>
            {[15, 30, 60, 90].map((d) => <option key={d} value={d}>{d} días</option>)}
          </select>, menos lo que hay.
        </p>
        {!pedir ? <p className="text-suave">Cargando…</p> : pedir.length === 0 ? (
          <p className="tarjeta p-4 text-center text-suave">{resumen?.contados ? "No hay nada que se esté terminando ✔" : "Cuando cuentes los primeros estantes, acá aparece lo que conviene pedir."}</p>
        ) : (
          [...grupos].map(([g, items]) => (
            <div key={g} className="tarjeta p-0">
              <p className="border-b border-borde px-4 py-2 text-sm font-semibold">{g}</p>
              <ul className="divide-y divide-borde text-sm">
                {items.map((p) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-2">
                    <Link href={`/panel/articulos/${p.id}`} className="min-w-0 flex-1 hover:text-coral">
                      <span className="line-clamp-1">{p.nombre}</span>
                      <span className="text-xs text-suave">{p.sku} · vendidos {p.vendidos}</span>
                    </Link>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${p.stock === 0 ? "bg-red-100 text-red-800" : "bg-amber-100 text-amber-900"}`}>hay {p.stock}</span>
                    <span className="w-20 shrink-0 text-right">{p.sugerido > 0 ? <>pedir <strong>{p.sugerido}</strong></> : <span className="text-suave">—</span>}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </div>
  );
}

function Contar({ conteo, cambiar }: { conteo: Conteo; cambiar: (c: Conteo | null) => void }) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [codigo, setCodigo] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [camara, setCamara] = useState(false);
  const [porNombre, setPorNombre] = useState(false);
  const [noEncontrado, setNoEncontrado] = useState<string | null>(null);
  const [revisar, setRevisar] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const lista = Object.values(conteo.items).sort((a, b) => b.orden - a.orden);
  const unidades = lista.reduce((n, i) => n + i.contado, 0);

  async function leer(crudo: string) {
    const c = crudo.trim();
    if (!c || buscando) return;
    setBuscando(true);
    setCodigo("");
    const { data, error } = await supabase.rpc("consulta_mostrador", { p_codigo: c });
    setBuscando(false);
    if (error) { pitido(false); return avisar(mensajeError(error), "error"); }
    if (!data) return;
    pitido(data.encontrado);
    if (!data.encontrado) { setNoEncontrado(data.codigo); return; }
    setNoEncontrado(null);
    sumar(data);
  }
  useLectorTeclado((c) => { if (!revisar) leer(c); });

  function sumar(p: Extract<ConsultaMostrador, { encontrado: true }>) {
    const ya = conteo.items[p.id];
    cambiar({ ...conteo, items: { ...conteo.items, [p.id]: {
      id: p.id, sku: p.sku, nombre: p.nombre, foto: p.ruta_thumb, sistema: ya ? ya.sistema : p.stock ?? null,
      contado: (ya?.contado ?? 0) + 1, orden: Date.now(),
    } } });
  }
  function fijar(id: string, n: number) {
    const i = conteo.items[id];
    if (!i) return;
    if (n < 0) return;
    cambiar({ ...conteo, items: { ...conteo.items, [id]: { ...i, contado: n } } });
  }
  function quitar(id: string) {
    const items = { ...conteo.items };
    delete items[id];
    cambiar({ ...conteo, items });
  }

  async function guardar() {
    setGuardando(true);
    const nota = conteo.nota.trim() ? `Conteo: ${conteo.nota.trim()}` : "Conteo";
    const { data, error } = await supabase.rpc("guardar_conteo", { p_items: lista.map((i) => ({ producto_id: i.id, cantidad: i.contado, nota })) });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`Conteo guardado ✔ ${data.contados} ${data.contados === 1 ? "artículo" : "artículos"}${data.diferencias ? `, ${data.diferencias} con diferencia` : ""}`);
    cambiar(null);
  }

  if (revisar) {
    const distintos = lista.filter((i) => i.sistema !== null && i.sistema !== i.contado);
    const primeros = lista.filter((i) => i.sistema === null);
    const iguales = lista.length - distintos.length - primeros.length;
    return (
      <div className="space-y-4" data-testid="revisar-conteo">
        <h1 className="text-xl font-semibold">Revisá antes de guardar</h1>
        <p className="tarjeta p-4 text-sm">
          Contaste <strong>{unidades} {unidades === 1 ? "unidad" : "unidades"}</strong> de <strong>{lista.length} {lista.length === 1 ? "artículo" : "artículos"}</strong>
          {conteo.nota.trim() ? ` en «${conteo.nota.trim()}»` : ""}.
          {iguales > 0 && <> {iguales} {iguales === 1 ? "coincide" : "coinciden"} con el sistema ✔</>}
        </p>
        {distintos.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-semibold">No coinciden ({distintos.length})</h2>
            <p className="text-sm text-suave">Si alguno te parece raro, volvé y recontalo. Al guardar, queda lo que contaste.</p>
            <ul className="tarjeta divide-y divide-borde" data-testid="conteo-diferencias">
              {distintos.map((i) => (
                <li key={i.id} className="flex items-center gap-3 p-3 text-sm">
                  <span className="min-w-0 flex-1 line-clamp-2">{i.nombre}</span>
                  <span className="shrink-0 tabular-nums text-suave">sistema {i.sistema}</span>
                  <span className="shrink-0">→</span>
                  <strong className="w-10 shrink-0 text-right tabular-nums">{i.contado}</strong>
                  <span className={`w-10 shrink-0 text-right text-xs font-semibold tabular-nums ${i.contado > i.sistema! ? "text-emerald-700" : "text-red-700"}`}>{i.contado > i.sistema! ? "+" : ""}{i.contado - i.sistema!}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {primeros.length > 0 && (
          <section className="space-y-2">
            <h2 className="font-semibold">Se cuentan por primera vez ({primeros.length})</h2>
            <ul className="tarjeta divide-y divide-borde">
              {primeros.map((i) => (
                <li key={i.id} className="flex items-center gap-3 p-3 text-sm">
                  <span className="min-w-0 flex-1 line-clamp-1">{i.nombre}</span>
                  <strong className="shrink-0 tabular-nums">{i.contado}</strong>
                </li>
              ))}
            </ul>
          </section>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-claro" onClick={() => setRevisar(false)}>Seguir contando</button>
          <button className="btn-primario" disabled={guardando || !lista.length} onClick={guardar}>{guardando ? "Guardando…" : "Guardar conteo"}</button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 pb-24 md:pb-0">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-xl font-semibold">Contando</h1>
        <span data-testid="conteo-total" className="rounded-full bg-coral px-3 py-1 text-sm font-semibold text-white">{unidades} {unidades === 1 ? "unidad" : "unidades"}</span>
      </div>
      <input value={conteo.nota} onChange={(e) => cambiar({ ...conteo, nota: e.target.value.slice(0, 60) })} placeholder="¿Qué estante es? (opcional)"
        aria-label="Qué estante es" className="campo" />

      <div className="tarjeta space-y-2 p-3">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); leer(codigo); }}>
          <input value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="Escaneá cada unidad" aria-label="Código"
            data-lector="propio" inputMode="numeric" className="campo min-w-0 flex-1 text-lg" enterKeyHint="go" />
          <button type="button" onClick={() => setCamara(true)} className="btn-primario px-3" aria-label="Escanear con la cámara">
            <IconoEscanear className="size-6" />
          </button>
        </form>
        <div className="flex items-center justify-between gap-2 text-xs text-suave">
          <span>Cada vez que escaneás, suma 1. Con el lector, sin hacer clic.</span>
          <button type="button" className="shrink-0 underline underline-offset-2" onClick={() => setPorNombre((v) => !v)}>{porNombre ? "Cerrar búsqueda" : "Buscar por nombre"}</button>
        </div>
        {porNombre && <BuscarPorNombre alElegir={(sku) => leer(sku)} />}
      </div>

      {noEncontrado && (
        <NoEncontrado codigo={noEncontrado} alAsignar={async (id) => {
          const { error } = await supabase.from("codigos").insert({ codigo: noEncontrado, producto_id: id, tipo: esCodigoDeBarras(noEncontrado) ? "barras" : "legado" });
          if (error) return avisar(mensajeError(error), "error");
          avisar("Código asignado ✔");
          leer(noEncontrado);
        }} />
      )}

      <section className="tarjeta p-3" data-testid="conteo">
        {lista.length === 0 ? (
          <p className="py-6 text-center text-suave">Escaneá la primera unidad del estante.</p>
        ) : (
          <ul className="divide-y divide-borde">
            {lista.map((i) => (
              <li key={i.id} className="flex items-center gap-2.5 py-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFoto(i.foto)} alt="" className="size-11 shrink-0 rounded-lg bg-crema object-contain" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-1 text-sm leading-tight">{i.nombre}</p>
                  <p className="text-xs text-suave">{i.sistema === null ? "Primera vez que se cuenta" : `En el sistema: ${i.sistema}`}</p>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <button type="button" aria-label={`Uno menos de ${i.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => fijar(i.id, i.contado - 1)}>−</button>
                  <input aria-label={`Contadas de ${i.nombre}`} inputMode="numeric" value={i.contado} onChange={(e) => fijar(i.id, Number(e.target.value.replace(/\D/g, "") || 0))}
                    className="w-11 rounded-md border border-transparent bg-transparent text-center text-lg font-bold tabular-nums focus:border-borde" />
                  <button type="button" aria-label={`Uno más de ${i.nombre}`} className="grid size-8 place-items-center rounded-full border border-borde" onClick={() => fijar(i.id, i.contado + 1)}>+</button>
                </div>
                <button type="button" aria-label={`Quitar ${i.nombre}`} className="shrink-0 p-1 text-suave hover:text-red-700" onClick={() => quitar(i.id)}><IconoCerrar className="size-4" /></button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid grid-cols-2 gap-2">
        <button className="btn-claro" onClick={() => { if (!lista.length || confirm("¿Cancelar el conteo? Se pierde lo que escaneaste.")) cambiar(null); }}>Cancelar</button>
        <button className="btn-primario" disabled={!lista.length} onClick={() => setRevisar(true)}>Terminé el estante</button>
      </div>
      <p className="text-center text-xs text-suave">Si se apaga la pantalla o cerrás, el conteo queda guardado en este equipo hasta que lo termines.</p>

      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); leer(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}
