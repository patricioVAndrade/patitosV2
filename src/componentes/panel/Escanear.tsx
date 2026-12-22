"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { conBusqueda } from "@/lib/buscarPanel";
import { esCodigoDeBarras, moneda, palabrasBusqueda, urlFoto } from "@/lib/formato";
import { mensajeError } from "@/lib/errores";
import type { Disponibilidad, EstadoProducto } from "@/lib/supabase/database.types";
import { Escaner } from "./Escaner";
import { usePanel } from "./ContextoPanel";
import { IconoEscanear, IconoMas } from "@/componentes/ui/Iconos";
import { EstadoChips } from "./EstadoChips";

interface Resumen {
  id: string;
  sku: string;
  nombre: string;
  precio: number | null;
  estado: EstadoProducto;
  disponibilidad: Disponibilidad;
  categorias: { nombre: string } | null;
  imagenes: { ruta_thumb: string; orden: number }[];
  productos_privado: { costo: number | null } | null;
}

const SELECT_RESUMEN = "id,sku,nombre,precio,estado,disponibilidad,categorias(nombre),imagenes(ruta_thumb,orden),productos_privado(costo)";

export function Escanear({ abrirAlInicio }: { abrirAlInicio: boolean }) {
  const supabase = supabaseNavegador();
  const router = useRouter();
  const { avisar } = usePanel();
  const [camara, setCamara] = useState(abrirAlInicio);
  const [codigo, setCodigo] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [producto, setProducto] = useState<Resumen | null>(null);
  const [noEncontrado, setNoEncontrado] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const continuo = abrirAlInicio; // vino de «Guardar y escanear el próximo»: se sigue en esa racha
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- habilita el botón ya hidratado
    setListo(true);
  }, []);

  const procesar = useCallback(async (crudo: string) => {
    const c = crudo.trim().toUpperCase().replace(/\s+/g, "");
    setCamara(false);
    if (!c) return;
    setBuscando(true);
    setProducto(null);
    setNoEncontrado(null);
    const { data, error } = await supabase.rpc("buscar_codigo", { p_codigo: c });
    setBuscando(false);
    if (error) return avisar(mensajeError(error), "error");
    if (data.tipo === "producto") {
      const { data: p, error: e2 } = await supabase.from("productos").select(SELECT_RESUMEN).eq("id", data.producto_id).single();
      if (e2) return avisar(mensajeError(e2), "error");
      setProducto(p as unknown as Resumen);
    } else if (data.tipo === "lista") {
      router.push(`/panel/articulos/nuevo?codigo=${encodeURIComponent(c)}${continuo ? "&continuo=1" : ""}`);
    } else {
      setNoEncontrado(c);
    }
  }, [supabase, avisar, router, continuo]);

  async function cambiar(cambio: { disponibilidad?: Disponibilidad; estado?: EstadoProducto }) {
    if (!producto) return;
    const { data, error } = await supabase.from("productos").update(cambio).eq("id", producto.id).select(SELECT_RESUMEN).single();
    if (error) return avisar(mensajeError(error), "error");
    setProducto(data as unknown as Resumen);
    avisar("Actualizado ✔");
  }

  const foto = producto?.imagenes.slice().sort((a, b) => a.orden - b.orden)[0]?.ruta_thumb;

  return (
    <section className="space-y-3">
      <Link href="/panel/articulos/nuevo" className="flex w-full items-center justify-center gap-2 rounded-3xl bg-coral py-5 text-lg font-semibold text-white shadow-[0_6px_18px_rgba(255,107,107,0.35)] active:scale-[0.99]">
        <IconoMas className="size-7" />
        Cargar artículo nuevo
      </Link>

      <div className="tarjeta space-y-2 p-3">
        <div>
          <h2 className="font-semibold">Buscar un artículo cargado</h2>
          <p className="text-sm text-suave">Para editarlo, cambiarle fotos o marcarlo agotado.</p>
        </div>
        <form onSubmit={(e) => { e.preventDefault(); procesar(codigo); setCodigo(""); }} className="flex gap-2">
          <input
            ref={input}
            value={codigo}
            onChange={(e) => setCodigo(e.target.value)}
            placeholder="Código o lector"
            aria-label="Código"
            className="campo min-w-0 flex-1"
            autoComplete="off"
            enterKeyHint="search"
          />
          <button type="button" onClick={() => setCamara(true)} className="btn-claro px-3" aria-label="Escanear con la cámara"><IconoEscanear className="size-5" /></button>
          <button className="btn-primario px-4" disabled={buscando || !listo}>{buscando ? "…" : "Buscar"}</button>
        </form>
        <p className="text-xs text-suave">Por nombre, en <Link href="/panel/articulos" className="underline underline-offset-2">Artículos</Link>.</p>
      </div>

      {producto && (
        <div className="tarjeta border-2 border-coral p-3" data-testid="resultado">
          <div className="flex gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={urlFoto(foto)} alt="" className="size-24 shrink-0 rounded-xl bg-crema object-contain" />
            <div className="min-w-0">
              <p className="font-medium leading-tight">{producto.nombre}</p>
              <p className="text-xs text-suave">{producto.sku} · {producto.categorias?.nombre}{producto.precio !== null ? ` · ${moneda(producto.precio)}` : ""}
                {producto.productos_privado?.costo != null ? ` · costo ${moneda(producto.productos_privado.costo)}` : ""}</p>
              <EstadoChips estado={producto.estado} disponibilidad={producto.disponibilidad} />
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
            <button onClick={() => cambiar({ disponibilidad: "disponible" })} className={`btn border ${producto.disponibilidad === "disponible" ? "border-emerald-600 bg-emerald-600 text-white" : "border-emerald-300 text-emerald-700"}`}>Disponible</button>
            <button onClick={() => cambiar({ disponibilidad: "pocas" })} className={`btn border ${producto.disponibilidad === "pocas" ? "border-amber-500 bg-amber-500 text-white" : "border-amber-300 text-amber-700"}`}>Pocas</button>
            <button onClick={() => cambiar({ disponibilidad: "agotado" })} className={`btn border ${producto.disponibilidad === "agotado" ? "border-red-600 bg-red-600 text-white" : "border-red-300 text-red-700"}`}>Agotado</button>
          </div>
          <div className="mt-2 grid grid-cols-2 gap-2 text-sm">
            <button onClick={() => cambiar({ estado: producto.estado === "publicado" ? "borrador" : "publicado" })} className="btn-claro">
              {producto.estado === "publicado" ? "Ocultar de la web" : "Mostrar en la web"}
            </button>
            <Link href={`/panel/articulos/${producto.id}${continuo ? "?continuo=1" : ""}`} className="btn-primario">Editar / fotos</Link>
          </div>
        </div>
      )}

      {noEncontrado && (
        <NoEncontrado
          codigo={noEncontrado}
          continuo={continuo}
          alAsignar={async (id) => {
            const { error } = await supabase.from("codigos").insert({ codigo: noEncontrado, producto_id: id, tipo: esCodigoDeBarras(noEncontrado) ? "barras" : "legado" });
            if (error) return avisar(mensajeError(error), "error");
            avisar("Código asignado ✔ La próxima vez lo encuentra directo.");
            procesar(noEncontrado);
          }}
        />
      )}

      <Escaner abierto={camara} alLeer={procesar} alCerrar={() => setCamara(false)} />
    </section>
  );
}

export function NoEncontrado({ codigo, continuo = false, alAsignar }: { codigo: string; continuo?: boolean; alAsignar: (id: string) => void }) {
  const supabase = supabaseNavegador();
  const { confirmar } = usePanel();
  const [texto, setTexto] = useState("");
  const [opciones, setOpciones] = useState<{ id: string; sku: string; nombre: string; precio: number | null; imagenes: { ruta_thumb: string }[] }[]>([]);

  useEffect(() => {
    const palabras = palabrasBusqueda(texto).filter((p) => p.length > 1);
    if (!palabras.length) { setOpciones([]); return; }
    const t = setTimeout(async () => {
      let q = supabase.from("productos").select("id,sku,nombre,precio,imagenes(ruta_thumb)")
        .order("orden", { referencedTable: "imagenes" }).limit(1, { referencedTable: "imagenes" }).limit(8);
      q = conBusqueda(q, palabras);
      const { data } = await q;
      setOpciones((data ?? []) as unknown as typeof opciones);
    }, 300);
    return () => clearTimeout(t);
  }, [texto, supabase]);

  return (
    <div className="tarjeta border-2 border-amber-300 p-4" data-testid="no-encontrado">
      <p className="mb-3">El código <strong className="font-mono">{codigo}</strong> no está cargado.</p>
      <Link href={`/panel/articulos/nuevo?codigo=${encodeURIComponent(codigo)}${continuo ? "&continuo=1" : ""}`} className="btn-primario w-full py-3">
        <IconoMas className="size-5" /> Crear artículo nuevo con este código
      </Link>
      <details className="mt-3">
        <summary className="cursor-pointer text-sm text-suave">¿Ya está cargado con otro código? Asignale este</summary>
        <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Buscá por nombre o código del proveedor…" className="campo mt-2" aria-label="Buscar artículo para asignar" />
        <ul className="mt-2 space-y-1.5" data-testid="asignar-opciones">
          {opciones.map((o) => (
            <li key={o.id} className="flex items-center gap-2 rounded-xl border border-borde bg-white p-1.5 text-sm">
              {o.imagenes[0]
                ? <img src={urlFoto(o.imagenes[0].ruta_thumb)} alt="" className="size-14 shrink-0 rounded-lg bg-crema object-contain" />
                : <span className="grid size-14 shrink-0 place-items-center rounded-lg bg-crema text-[0.65rem] text-suave">sin foto</span>}
              <span className="min-w-0 flex-1 leading-tight">
                <span className="line-clamp-2 font-medium">{o.nombre}</span>
                <span className="text-xs text-suave">{o.sku}{o.precio !== null ? ` · ${moneda(o.precio)}` : ""}</span>
              </span>
              {/* en otra pestaña, para no perder el código que se está por asignar */}
              <a href={`/panel/articulos/${o.id}`} target="_blank" rel="noopener" className="btn-claro shrink-0 px-2.5 py-1.5 text-xs" aria-label={`Ver ${o.nombre} en otra pestaña`}>Ver ↗</a>
              <button type="button" className="btn-primario shrink-0 px-2.5 py-1.5 text-xs" aria-label={`Asignar a ${o.nombre}`}
                onClick={async () => { if (await confirmar(`¿Asignar el código ${codigo} a «${o.nombre}» (${o.sku})?`)) alAsignar(o.id); }}>
                Asignar
              </button>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}
