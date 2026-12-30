"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { guardarRecordado, leerRecordado, useAlturaRecordada } from "@/componentes/panel/recordar";
import { useRouter } from "next/navigation";
import { mandarAEtiquetas } from "@/lib/etiquetasLista";
import { mandarAGondola } from "@/lib/gondola";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { moneda, palabrasBusqueda, urlFoto } from "@/lib/formato";
import { columnasDeFiltros, conFiltros, escribirFiltros, filtrosPuestos, leerFiltros, ORDENES, SIN_FILTROS } from "@/lib/filtrosArticulos";
import { codigoExactoPrimero, codigosVisibles, conBusqueda } from "@/lib/buscarPanel";
import { mensajeError } from "@/lib/errores";
import type { Disponibilidad, EstadoProducto } from "@/lib/supabase/database.types";
import { usePanel } from "./ContextoPanel";
import { FiltrosArticulos } from "./FiltrosArticulos";
import { EstadoChips } from "./EstadoChips";
import { IconoBuscar } from "@/componentes/ui/Iconos";

interface Fila {
  id: string;
  sku: string;
  nombre: string;
  precio: number | null;
  estado: EstadoProducto;
  disponibilidad: Disponibilidad;
  categorias: { nombre: string } | null;
  marcas: { nombre: string } | null;
  imagenes: { ruta_thumb: string; orden: number }[];
  codigos: { codigo: string; tipo: string }[];
}

const POR_PAGINA = 40;

export function ListaArticulos({ filtroInicial, textoInicial, categorias, marcas, proveedores = [] }: {
  filtroInicial: string; textoInicial: string; categorias: { id: number; nombre: string }[]; marcas: { id: number; nombre: string }[];
  proveedores?: { id: number; nombre: string }[];
}) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const router = useRouter();
  // los filtros, escritos como van en la dirección (ver filtrosArticulos.ts)
  const [filtro, setFiltro] = useState(filtroInicial);
  const filtros = useMemo(() => leerFiltros(filtro), [filtro]);
  const [abiertos, setAbiertos] = useState(false);
  const cerrarFiltros = useCallback(() => setAbiertos(false), []);
  const nombres = useMemo(() => ({ categoria: categorias, marca: marcas, proveedor: proveedores }), [categorias, marcas, proveedores]);
  const puestos = filtrosPuestos(filtros, nombres);
  const pedido = useRef(0);
  const [texto, setTexto] = useState(textoInicial);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [total, setTotal] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());

  // lo buscado queda en la dirección (el botón «atrás» lo trae de vuelta) y se recuerda para la próxima vez;
  // al volver se cargan los mismos que había («Cargar más» incluido) y se vuelve a la misma altura
  const de = `${filtro}|${texto}`;
  const cargadosAntes = useRef(leerRecordado<{ de: string; n: number }>("articulos.cargados"));
  useEffect(() => {
    guardarRecordado("articulos.busqueda", { f: filtro, q: texto });
    const u = new URL(window.location.href);
    u.searchParams.delete("prov"); // de los enlaces de antes: ya está adentro de «f»
    for (const [k, v] of [["q", texto], ["f", filtro]] as const) {
      if (v) u.searchParams.set(k, v); else u.searchParams.delete(k);
    }
    if (u.href !== window.location.href) window.history.replaceState(window.history.state, "", u);
  }, [filtro, texto]);
  useEffect(() => { if (filas.length) guardarRecordado("articulos.cargados", { de, n: filas.length }); }, [de, filas.length]);
  useAlturaRecordada("articulos", de, !cargando && filas.length > 0);

  const cargar = useCallback(async (desde: number) => {
    const este = ++pedido.current;
    setCargando(true);
    const antes = cargadosAntes.current;
    cargadosAntes.current = undefined;
    const cuantos = desde === 0 && antes?.de === `${filtro}|${texto}` ? Math.max(POR_PAGINA, Math.min(antes.n, 500)) : POR_PAGINA;
    const orden = ORDENES.find((o) => o.v === filtros.orden) ?? ORDENES[0];
    let q = supabase
      .from("productos")
      .select("id,sku,nombre,precio,estado,disponibilidad,categorias(nombre),marcas(nombre),imagenes(ruta_thumb,orden),codigos(codigo,tipo)" + columnasDeFiltros(filtros), { count: "exact" })
      .order(orden.col, { ascending: orden.asc, nullsFirst: false })
      .order("id") // con el mismo precio o nombre, siempre en el mismo orden: «Cargar más» no repite ni saltea
      .range(desde, desde + cuantos - 1);
    q = conFiltros(q, filtros);
    q = conBusqueda(q, palabrasBusqueda(texto));
    const { data, count, error } = await q;
    if (este !== pedido.current) return; // se cambió otro filtro mientras tanto: vale la última respuesta
    setCargando(false);
    if (error) return avisar(mensajeError(error), "error");
    const nuevas = codigoExactoPrimero((data ?? []) as unknown as Fila[], texto);
    setFilas((f) => (desde === 0 ? nuevas : [...f, ...nuevas]));
    setTotal(count ?? 0);
  }, [supabase, filtro, filtros, texto, avisar]);

  useEffect(() => {
    const t = setTimeout(() => { setSeleccion(new Set()); cargar(0); }, texto ? 350 : filtro ? 200 : 0);
    return () => clearTimeout(t);
  }, [cargar, texto, filtro]);

  async function cambiarEnLote(cambios: Record<string, string | boolean | number | null>) {
    const ids = [...seleccion];
    const { data, error } = await supabase.rpc("cambiar_productos", { p_ids: ids, p_cambios: cambios });
    if (error) return avisar(mensajeError(error), "error");
    avisar(`${data} artículos actualizados ✔`);
    setSeleccion(new Set());
    cargar(0);
  }

  async function cambiarUno(f: Fila, cambio: { estado?: EstadoProducto; disponibilidad?: Disponibilidad }) {
    const { error } = await supabase.from("productos").update(cambio).eq("id", f.id);
    if (error) return avisar(mensajeError(error), "error");
    setFilas((fs) => fs.map((x) => (x.id === f.id ? { ...x, ...cambio } : x)));
  }

  const alternar = (id: string) => setSeleccion((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-3">
      <label className="flex items-center gap-2 rounded-xl border border-borde bg-white px-3 py-2">
        <IconoBuscar className="size-5 text-suave" />
        <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscar por nombre, código o SKU" aria-label="Buscar artículos" className="w-full bg-transparent outline-none" />
      </label>
      <div className="flex flex-wrap items-center gap-2" data-testid="filtros-puestos">
        <button type="button" onClick={() => setAbiertos(true)} aria-haspopup="dialog" className="btn-claro px-4 py-1.5">
          Filtros{puestos.length > 0 && <span className="grid size-5 place-items-center rounded-full bg-coral text-xs text-white">{puestos.length}</span>}
        </button>
        {puestos.map((p) => (
          <button key={p.clave} type="button" onClick={() => setFiltro(escribirFiltros(p.sin))} aria-label={`Sacar el filtro ${p.texto}`} className="chip max-w-full border-coral text-coral-oscuro">
            <span className="truncate">{p.texto}</span><span aria-hidden>×</span>
          </button>
        ))}
        {puestos.length > 1 && <button type="button" onClick={() => setFiltro(escribirFiltros({ ...SIN_FILTROS, orden: filtros.orden }))} className="px-1 text-sm text-suave underline">Limpiar todo</button>}
      </div>
      {abiertos && <FiltrosArticulos filtros={filtros} cambiar={(f) => setFiltro(escribirFiltros(f))} nombres={nombres} total={total} cargando={cargando} cerrar={cerrarFiltros} />}

      {seleccion.size > 0 && (
        <div className="sticky top-12 z-20 flex flex-wrap items-center gap-2 rounded-2xl bg-tinta p-2 text-sm text-white md:top-2" data-testid="barra-lote">
          <span className="px-2">{seleccion.size} seleccionado{seleccion.size === 1 ? "" : "s"}</span>
          <button onClick={() => { mandarAEtiquetas([...seleccion].map((id) => ({ id, cantidad: 1 }))); router.push("/panel/etiquetas"); }} className="btn bg-white/15 px-3 py-1">Etiquetas</button>
          <button onClick={() => { mandarAGondola([...seleccion]); router.push("/panel/gondola"); }} className="btn bg-white/15 px-3 py-1">Carteles de precio</button>
          <button onClick={() => cambiarEnLote({ estado: "publicado" })} className="btn bg-white/15 px-3 py-1">Mostrar</button>
          <button onClick={() => cambiarEnLote({ estado: "borrador" })} className="btn bg-white/15 px-3 py-1">Ocultar</button>
          <button onClick={() => cambiarEnLote({ disponibilidad: "disponible" })} className="btn bg-white/15 px-3 py-1">Disponible</button>
          <button onClick={() => cambiarEnLote({ disponibilidad: "agotado" })} className="btn bg-white/15 px-3 py-1">Agotado</button>
          <select aria-label="Cambiar categoría" className="rounded-full bg-white/15 px-3 py-1" value="" onChange={(e) => e.target.value && cambiarEnLote({ categoria_id: Number(e.target.value) })}>
            <option value="">Categoría…</option>
            {categorias.map((c) => <option key={c.id} value={c.id} className="text-tinta">{c.nombre}</option>)}
          </select>
          <select aria-label="Cambiar marca" className="rounded-full bg-white/15 px-3 py-1" value="" onChange={(e) => e.target.value && cambiarEnLote({ marca_id: Number(e.target.value) })}>
            <option value="">Marca…</option>
            {marcas.map((m) => <option key={m.id} value={m.id} className="text-tinta">{m.nombre}</option>)}
          </select>
          <button onClick={() => setSeleccion(new Set())} className="ml-auto px-2 opacity-80">Cancelar</button>
        </div>
      )}

      <p className="text-sm text-suave">{cargando && filas.length === 0 ? "Cargando…" : `${total.toLocaleString("es-AR")} artículos`}</p>

      <ul className="space-y-2" data-testid="lista-articulos">
        {filas.map((f) => {
          const foto = f.imagenes.slice().sort((a, b) => a.orden - b.orden)[0]?.ruta_thumb;
          return (
            <li key={f.id} className={`flex items-center gap-3 rounded-2xl border bg-white p-2 ${seleccion.has(f.id) ? "border-coral" : "border-borde"} ${f.estado !== "publicado" ? "opacity-60" : ""}`}>
              <input type="checkbox" checked={seleccion.has(f.id)} onChange={() => alternar(f.id)} aria-label={`Seleccionar ${f.nombre}`} className="size-5 shrink-0 accent-coral" />
              <Link href={`/panel/articulos/${f.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFoto(foto)} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl bg-crema object-contain" />
                <div className="min-w-0">
                  <p className="line-clamp-2 text-sm font-medium leading-tight">{f.nombre}</p>
                  <p className="truncate text-xs text-suave">{f.sku} · {f.marcas?.nombre ?? f.categorias?.nombre}{f.precio !== null ? ` · ${moneda(f.precio)}` : ""}</p>
                  {codigosVisibles(f.codigos, texto).length > 0 && <p className="truncate text-xs text-suave">Cód. {codigosVisibles(f.codigos, texto).join(" · ")}</p>}
                  <EstadoChips estado={f.estado} disponibilidad={f.disponibilidad} />
                </div>
              </Link>
              <div className="flex shrink-0 flex-col gap-1">
                <button onClick={() => cambiarUno(f, { estado: f.estado === "publicado" ? "borrador" : "publicado" })} className="btn-claro px-2 py-1 text-xs">
                  {f.estado === "publicado" ? "Ocultar" : "Mostrar"}
                </button>
                <button onClick={() => cambiarUno(f, { disponibilidad: f.disponibilidad === "agotado" ? "disponible" : "agotado" })} className="btn-claro px-2 py-1 text-xs">
                  {f.disponibilidad === "agotado" ? "Hay" : "Agotar"}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {filas.length < total && (
        <button onClick={() => cargar(filas.length)} disabled={cargando} className="btn-claro w-full">{cargando ? "Cargando…" : `Cargar más (${total - filas.length})`}</button>
      )}
    </div>
  );
}
