"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { BuscarPorNombre } from "@/componentes/panel/FichaPrecio";
import { useCargar } from "@/componentes/panel/useCargar";
import { mensajeError } from "@/lib/errores";
import { moneda, normalizar, urlFoto } from "@/lib/formato";
import { fechaLocal } from "@/lib/guardados";
import { avisoDatos, guardarCargado, leerCargado, type Cargado } from "@/lib/pedido";
import { cuantoPedir, momento, predecir, type ArticuloPedido, type Momento, type Sugerencia, type Temporada } from "@/lib/prediccion";

const MOMENTO: Record<Momento["estado"], string> = {
  falta: "bg-neutral-100 text-suave", pedir: "bg-sky-100 text-sky-900", apurar: "bg-red-100 text-red-800", en_curso: "bg-emerald-100 text-emerald-900", termino: "bg-neutral-100 text-suave",
};
const CONFIANZA = { alta: ["Con buenos datos", "●●●"], media: ["Con algunos datos", "●●○"], baja: ["Con pocos datos", "●○○"] } as const;
const POR_TANDA = 40;

export function QuePedir() {
  const hoy = fechaLocal();
  const base = useCargar(async () => {
    const s = supabaseNavegador();
    const [t, p] = await Promise.all([s.from("temporadas").select("*").gte("hasta", hoy).order("desde"), s.from("proveedores").select("id,nombre").order("nombre")]);
    if (t.error) throw t.error;
    if (p.error) throw p.error;
    // primero las que todavía se pueden pedir; las que ya se están vendiendo, al final
    const temporadas = (t.data as Temporada[]).sort((a, b) => Number(a.pedir_hasta < hoy) - Number(b.pedir_hasta < hoy) || a.pedir_desde.localeCompare(b.pedir_desde));
    return { temporadas, proveedores: p.data as { id: number; nombre: string }[] };
  });
  const [elegida, setElegida] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    if (!base.datos || elegida !== undefined) return;
    // la que toca pedir ahora; si no hay, la próxima que se acerca; si falta mucho, lo de siempre
    const t = base.datos.temporadas.map((x) => ({ x, m: momento(x, hoy) }));
    const toca = t.find((y) => y.m.estado === "apurar") ?? t.find((y) => y.m.estado === "pedir") ?? t.find((y) => y.m.estado === "falta" && Date.parse(y.x.pedir_desde) - Date.parse(hoy) <= 21 * 86_400_000);
    setElegida(toca?.x.id ?? null);
  }, [base.datos, elegida, hoy]);
  if (base.error) return <ErrorCarga error={base.error} reintentar={base.recargar} />;
  if (!base.datos || elegida === undefined) return <p className="text-suave">Cargando…</p>;
  return (
    <>
      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="group" aria-label="Para cuándo es el pedido" data-testid="temporadas-pedido">
        {base.datos.temporadas.map((t) => {
          const m = momento(t, hoy);
          return (
            <button key={t.id} type="button" aria-pressed={elegida === t.id} onClick={() => setElegida(t.id)} className={`tarjeta flex w-48 shrink-0 flex-col items-start p-3 text-left ${elegida === t.id ? "border-2 border-coral" : "border-2 border-transparent"}`}>
              <span className="block font-semibold leading-tight">{t.nombre}</span>
              <span className={`mt-1.5 inline-block rounded-lg px-2 py-0.5 text-xs font-medium ${MOMENTO[m.estado]}`}>{m.texto}</span>
            </button>
          );
        })}
        <button type="button" aria-pressed={elegida === null} onClick={() => setElegida(null)} className={`tarjeta order-first flex w-40 shrink-0 flex-col items-start p-3 text-left ${elegida === null ? "border-2 border-coral" : "border-2 border-transparent"}`}>
          <span className="block font-semibold leading-tight">Lo de siempre</span>
          <span className="mt-1.5 inline-block rounded-lg bg-neutral-100 px-2 py-0.5 text-xs font-medium text-suave">Reponer para 30 días</span>
        </button>
      </div>
      <Lista key={elegida ?? 0} temporada={elegida} proveedores={base.datos.proveedores} />
    </>
  );
}

type Fila = { a: ArticuloPedido; s: Sugerencia; hay: number | null; sugerido: number; pide: number; sacado: boolean };

function Lista({ temporada, proveedores }: { temporada: number | null; proveedores: { id: number; nombre: string }[] }) {
  const router = useRouter();
  const { avisar, confirmar } = usePanel();
  const [cargado, setCargado] = useState<Record<string, Cargado>>(() => leerCargado(temporada));
  const [proveedor, setProveedor] = useState("");
  const [categoria, setCategoria] = useState("");
  const [texto, setTexto] = useState("");
  const [todos, setTodos] = useState(false);
  const [cuantos, setCuantos] = useState(POR_TANDA);
  const [armando, setArmando] = useState(false);
  const [sumando, setSumando] = useState(false);
  const { datos: d, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("pedido_datos", { p_temporada: temporada });
    if (error) throw error;
    return data;
  }, [temporada]);
  const prediccion = useMemo(() => (d ? predecir(d) : null), [d]);

  const filas = useMemo<Fila[]>(() => !d || !prediccion ? [] : d.articulos.map((a) => {
    const c = cargado[a.id] ?? {};
    const s = prediccion.get(a.id)!;
    const hay = c.hay ?? null;
    const sugerido = cuantoPedir(a, s, hay);
    return { a, s, hay, sugerido, pide: c.sacado ? 0 : c.cantidad ?? sugerido, sacado: !!c.sacado };
  }).sort((x, y) => y.s.esperado - x.s.esperado || x.a.nombre.localeCompare(y.a.nombre)), [d, prediccion, cargado]);

  const palabras = normalizar(texto).split(" ").filter(Boolean);
  const filtradas = filas.filter((f) => (!proveedor || String(f.a.proveedor_id ?? "sin") === proveedor) && (!categoria || String(f.a.categoria_id) === categoria)
    && palabras.every((p) => normalizar(`${f.a.nombre} ${f.a.codigo ?? ""} ${f.a.sku}`).includes(p)));
  const visibles = filtradas.filter((f) => todos || f.sugerido > 0 || f.pide > 0 || f.sacado || f.hay !== null);
  const pedir = filtradas.filter((f) => f.pide > 0);
  const sinContar = pedir.filter((f) => f.hay === null).length;
  const unidades = pedir.reduce((n, f) => n + f.pide, 0);
  const costo = pedir.reduce((n, f) => n + f.pide * (f.a.costo ?? 0), 0);
  const sinCosto = pedir.filter((f) => f.a.costo === null).length;

  function cambiar(id: string, c: Partial<Cargado>) {
    setCargado((v) => {
      const n: Cargado = { ...v[id], ...c };
      for (const k of Object.keys(n) as (keyof Cargado)[]) if (n[k] === undefined || n[k] === false) delete n[k];
      const todo = { ...v, [id]: n };
      if (!Object.keys(n).length) delete todo[id];
      guardarCargado(temporada, todo);
      return todo;
    });
  }
  async function sacarSiempre(a: ArticuloPedido, que: "temporada" | "nunca") {
    const s = supabaseNavegador();
    const { error } = que === "temporada"
      ? await s.from("articulo_temporada").upsert({ producto_id: a.id, clave: d!.temporada!.clave, va: false })
      : await s.from("articulo_compra").upsert({ producto_id: a.id, no_pedir: true, viene_de_a: a.viene_de_a });
    if (error) return avisar(mensajeError(error), "error");
    cambiar(a.id, { hay: undefined, cantidad: undefined, sacado: undefined });
    avisar(que === "temporada" ? `No va más en ${d!.temporada!.nombre} ✔` : "No se va a sugerir más ✔");
    recargar();
  }
  async function sumar(sku: string) {
    const s = supabaseNavegador();
    const { data: p, error: e } = await s.from("productos").select("id,nombre").eq("sku", sku).maybeSingle();
    if (e || !p) return avisar(e ? mensajeError(e) : "No se encontró el artículo", "error");
    const { error } = await s.from("articulo_temporada").upsert({ producto_id: p.id, clave: d!.temporada!.clave, va: true });
    if (error) return avisar(mensajeError(error), "error");
    setSumando(false); setTexto(p.nombre); setProveedor(""); setCategoria(""); setTodos(true);
    avisar(`Sumado a ${d!.temporada!.nombre} ✔`);
    recargar();
  }
  async function vieneDeA(a: ArticuloPedido, n: number | null) {
    const { error } = await supabaseNavegador().from("articulo_compra").upsert({ producto_id: a.id, no_pedir: false, viene_de_a: n });
    if (error) return avisar(mensajeError(error), "error");
    recargar();
  }
  async function armar() {
    if (sinContar && !(await confirmar(`${sinContar === 1 ? "Hay 1 sin contar" : `Hay ${sinContar} sin contar`}: se calculó como si no quedara ninguno y puede sobrar. ¿Armar el pedido igual?`))) return;
    setArmando(true);
    const { error } = await supabaseNavegador().rpc("armar_pedido", {
      p: {
        temporada_id: temporada, proveedor_id: proveedor && proveedor !== "sin" ? Number(proveedor) : null,
        items: pedir.map((f) => ({ producto_id: f.a.id, sugerido: f.sugerido, hay: f.hay, cantidad: f.pide })),
        predicciones: temporada === null ? [] : filas.map((f) => ({ producto_id: f.a.id, esperado: f.s.esperado })),
      },
    });
    setArmando(false);
    if (error) return avisar(mensajeError(error), "error");
    const queda = { ...cargado };
    for (const f of pedir) delete queda[f.a.id];
    guardarCargado(temporada, queda);
    avisar("Pedido armado ✔ Falta hacerlo con el proveedor");
    router.push("/panel/pedido?ver=pedidos");
  }

  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!d) return <p className="text-suave">Calculando…</p>;
  const cats = [...new Map(d.articulos.map((a) => [a.categoria_id, a.categoria])).entries()].sort((x, y) => x[1].localeCompare(y[1]));
  const provs = proveedores.filter((p) => d.articulos.some((a) => a.proveedor_id === p.id));
  const aviso = avisoDatos(d);
  return (
    <>
      {aviso && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{aviso}</p>}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-[1fr_1fr_1.5fr]">
        <select aria-label="Proveedor" className="campo" value={proveedor} onChange={(e) => setProveedor(e.target.value)}>
          <option value="">Proveedor: todos</option>{provs.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}{d.articulos.some((a) => !a.proveedor_id) && <option value="sin">Sin proveedor</option>}
        </select>
        <select aria-label="Categoría" className="campo" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
          <option value="">Categoría: todas</option>{cats.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
        <input type="search" aria-label="Buscar en la lista" placeholder="Buscar en la lista" className="campo col-span-2 md:col-span-1" value={texto} onChange={(e) => setTexto(e.target.value)} />
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-coral" checked={todos} onChange={(e) => setTodos(e.target.checked)} /> Mostrar también los que no hace falta pedir ({filtradas.length})</label>

      {!visibles.length ? <p className="tarjeta p-8 text-center text-suave">{palabras.length && !filtradas.length ? "No hay nada con ese nombre en la lista." : d.articulos.length ? "Con lo que se vende ahora, no hace falta pedir nada de esto." : temporada === null ? "Todavía no hay ventas para calcular qué reponer." : "Esta temporada no tiene artículos. Revisá sus categorías y palabras en Temporadas."}</p> : (
        <ul className="space-y-2" data-testid="que-pedir">
          {visibles.slice(0, cuantos).map((f) => <Renglon key={f.a.id} f={f} temporada={d.temporada?.nombre ?? null} proveedor={proveedores.find((p) => p.id === f.a.proveedor_id)?.nombre} cambiar={cambiar} sacarSiempre={sacarSiempre} vieneDeA={vieneDeA} />)}
        </ul>
      )}
      {visibles.length > cuantos && <button type="button" className="btn-claro w-full" onClick={() => setCuantos((n) => n + POR_TANDA)}>Ver más ({visibles.length - cuantos})</button>}

      {d.temporada && (sumando ? (
        <section className="tarjeta space-y-2 p-3" data-testid="sumar-articulo">
          <div className="flex items-center justify-between"><h2 className="font-semibold">Sumar a {d.temporada.nombre}</h2><button type="button" className="text-sm underline underline-offset-2" onClick={() => setSumando(false)}>Cerrar</button></div>
          <BuscarPorNombre alElegir={sumar} />
        </section>
      ) : <button type="button" className="text-sm text-coral-oscuro underline underline-offset-2" onClick={() => setSumando(true)}>¿Falta un artículo? Sumalo a esta temporada</button>)}

      <div className="tarjeta sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 flex items-center gap-3 border-2 border-coral p-3 shadow-lg md:bottom-3" data-testid="resumen-pedido">
        <div className="min-w-0 flex-1 text-sm">
          <p><strong className="text-base">{pedir.length}</strong> {pedir.length === 1 ? "artículo" : "artículos"} · <strong className="text-base">{unidades}</strong> {unidades === 1 ? "unidad" : "unidades"}</p>
          <p className="text-suave">Costo aprox. {moneda(costo)}{sinCosto > 0 && ` (${sinCosto} sin costo)`}{sinContar > 0 && ` · ${sinContar} sin contar`}</p>
        </div>
        <button type="button" className="btn-primario shrink-0 px-4 py-3" disabled={!pedir.length || armando} onClick={armar}>{armando ? "Armando…" : "Armar pedido"}</button>
      </div>
    </>
  );
}

function Renglon({ f, temporada, proveedor, cambiar, sacarSiempre, vieneDeA }: {
  f: Fila; temporada: string | null; proveedor?: string; cambiar: (id: string, c: Partial<Cargado>) => void;
  sacarSiempre: (a: ArticuloPedido, que: "temporada" | "nunca") => void; vieneDeA: (a: ArticuloPedido, n: number | null) => void;
}) {
  const { a, s } = f;
  const [abierto, setAbierto] = useState(false);
  const numero = (t: string) => (t.trim() === "" ? undefined : Math.min(9999, Math.max(0, Math.floor(Number(t)) || 0)));
  const [conf, puntos] = CONFIANZA[s.confianza];
  return (
    <li className={`tarjeta p-3 ${f.sacado ? "opacity-60" : ""}`} data-articulo={a.sku}>
      <div className="grid grid-cols-[4rem_1fr] gap-x-3 gap-y-2 md:grid-cols-[4rem_1fr_auto] md:items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urlFoto(a.ruta_thumb)} alt="" loading="lazy" className="size-16 rounded-xl bg-crema object-contain" />
        <div className="min-w-0">
          <Link href={`/panel/articulos/${a.id}`} className="line-clamp-2 text-sm font-medium leading-tight hover:underline">{a.nombre}</Link>
          <p className="mt-0.5 text-xs text-suave">{[proveedor, a.codigo, a.costo !== null ? `costo ${moneda(a.costo)}` : null].filter(Boolean).join(" · ")}</p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="whitespace-nowrap text-suave"><span aria-hidden className="tracking-tight">{puntos}</span> {conf}</span>
            {s.alza > 1.05 && <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-900">↑ En alza</span>}
            {s.alza < 0.95 && <span className="rounded-full bg-neutral-200 px-2 py-0.5 font-medium text-neutral-700">↓ Se frenó</span>}
            {a.en_camino > 0 && <span className="rounded-full bg-sky-100 px-2 py-0.5 font-medium text-sky-900">Ya pediste {a.en_camino}</span>}
            <button type="button" className="text-sm text-coral-oscuro underline underline-offset-2" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>¿Por qué {f.sugerido}?</button>
          </div>
        </div>
        <div className="col-span-2 flex items-end gap-2 md:col-span-1">
          <div className="flex-1 text-center md:w-24 md:flex-none"><span className="etiqueta-campo">Se venderían</span><p className="grid h-[2.9rem] place-items-center text-lg font-semibold tabular-nums">{Math.round(s.esperado)}</p></div>
          <label className="w-20 text-center"><span className="etiqueta-campo">Hay</span>
            <input inputMode="numeric" className="campo px-1 text-center text-lg" placeholder="?" value={f.hay ?? ""} onChange={(e) => cambiar(a.id, { hay: numero(e.target.value) })} aria-label={`Cuántos hay de ${a.nombre}`} /></label>
          <label className="w-24 text-center"><span className="etiqueta-campo">Pedir</span>
            <input inputMode="numeric" className={`campo px-1 text-center text-lg font-bold ${f.pide !== f.sugerido ? "border-coral" : ""}`} value={f.pide} onFocus={(e) => e.target.select()} onChange={(e) => { const n = numero(e.target.value); cambiar(a.id, { cantidad: n === f.sugerido ? undefined : n ?? 0, sacado: false }); }} aria-label={`Cuántos pedir de ${a.nombre}`} /></label>
        </div>
      </div>
      {f.pide !== f.sugerido && <button type="button" className="mt-1.5 text-sm underline underline-offset-2" onClick={() => cambiar(a.id, { cantidad: undefined, sacado: undefined })}>Volver a lo sugerido ({f.sugerido})</button>}
      {abierto && (
        <div className="mt-2 grid gap-3 rounded-xl bg-crema p-3 text-sm md:grid-cols-2">
          <ul className="list-disc space-y-1 pl-4">{s.porque.map((t) => <li key={t}>{t}</li>)}</ul>
          <div className="space-y-2">
            <table className="w-full tabular-nums"><tbody>
              <Suma t="Se venderían" n={Math.round(s.esperado * 10) / 10} />
              <Suma t="Por las dudas" n={Math.round(s.margen * 10) / 10} signo="+" />
              <Suma t={f.hay === null ? "Lo que hay (sin contar)" : "Lo que hay"} n={f.hay ?? 0} signo="−" />
              {a.en_camino > 0 && <Suma t="Ya pedido" n={a.en_camino} signo="−" />}
              <tr className="border-t border-borde font-semibold"><td className="pt-1">Pedir{a.viene_de_a && a.viene_de_a > 1 ? ` (viene de a ${a.viene_de_a})` : ""}</td><td className="pt-1 text-right">{f.sugerido}</td></tr>
            </tbody></table>
            <div className="flex flex-wrap items-center gap-1.5">
              <label className="flex items-center gap-1.5">Viene de a <input inputMode="numeric" className="campo w-14 px-1 py-1 text-center" defaultValue={a.viene_de_a ?? ""} placeholder="1" onBlur={(e) => { const n = numero(e.target.value) || null; if (n !== a.viene_de_a) vieneDeA(a, n === 1 ? null : n); }} /></label>
              {!f.sacado && f.pide > 0 && <button type="button" className="chip" onClick={() => cambiar(a.id, { sacado: true, cantidad: undefined })}>Esta vez no</button>}
              {temporada && <button type="button" className="chip" onClick={() => sacarSiempre(a, "temporada")}>No es de esta temporada</button>}
              <button type="button" className="chip" onClick={() => sacarSiempre(a, "nunca")}>No traerlo más</button>
            </div>
          </div>
        </div>
      )}
    </li>
  );
}
const Suma = ({ t, n, signo = "" }: { t: string; n: number; signo?: string }) => <tr><td>{t}</td><td className="text-right">{signo} {n.toLocaleString("es-AR")}</td></tr>;
