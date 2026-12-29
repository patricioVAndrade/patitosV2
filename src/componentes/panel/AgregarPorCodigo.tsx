"use client";
import Link from "next/link";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { traerFotos } from "@/componentes/panel/CoronelFactura";
import { mensajeError } from "@/lib/errores";
import { moneda, urlFoto } from "@/lib/formato";
import { analizarConProveedor } from "@/lib/codigoProveedor";
import { mandarAEtiquetas } from "@/lib/etiquetasLista";
import type { ArticuloCoronel } from "@/lib/proveedores/coronel";
import type { FichaCorta, ItemFactura } from "@/lib/supabase/database.types";
import type { Fuente } from "./PaginaProveedor";

/** Lo que pasó con un código escrito. */
type Fila =
  | { codigo: string; estado: "formato" | "no_esta" | "error" }
  | { codigo: string; estado: "existe"; producto: FichaCorta }
  | {
      codigo: string; estado: "nuevo"; art: ArticuloCoronel; costo: number | null; parecidos: FichaCorta[];
      /** con qué código se guarda (si el suyo ya lo usa otro proveedor, con el proveedor adelante) */
      guardarComo: string; deOtroProveedor?: string;
      /** «crear», el id de uno nuestro parecido («es este», le suma el código) o nada (no se agrega) */
      decision: "crear" | string | null;
      nombre: string; categoria_id: number; marca_id: number | null; precio: string;
    };
type Nueva = Extract<Fila, { estado: "nuevo" }>;
type Hecho = { creados: { id: string; sku: string; nombre: string }[]; vinculados: number; fotos: number; fotosFallidas: number };

/** Partir lo escrito en códigos: uno por renglón, o separados por espacios o comas. */
const partir = (texto: string) => [...new Set(texto.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean))];

/**
 * «Agregar por código»: se escribe el código interno del proveedor (por ejemplo de un artículo viejo sin factura),
 * se busca en su web, se muestra para verificar que sea ese y se crea con su nombre, foto, código y costo.
 */
export function AgregarPorCodigo({ fuente }: { fuente: Fuente }) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [texto, setTexto] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [proveedorId, setProveedorId] = useState<number | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [hecho, setHecho] = useState<Hecho | null>(null);

  const { datos: listas } = useCargar(async () => {
    const [c, p] = await Promise.all([
      supabase.from("categorias").select("id,nombre").eq("activa", true).order("orden"),
      supabase.from("proveedores").select("id,nombre,activo"),
    ]);
    return { categorias: c.data ?? [], proveedores: p.data ?? [] };
  });

  async function buscar() {
    const escritos = partir(texto);
    if (!escritos.length) return;
    if (escritos.length > 60) return avisar("Hasta 60 códigos por vez.", "error");
    const prov = listas?.proveedores.find((p) => fuente.esProveedor(p.nombre));
    if (!prov) return avisar(`No hay un proveedor «${fuente.nombre}» cargado.`, "error");
    setBuscando(true); setHecho(null); setFilas(null);
    try {
      const validos = escritos.map((e) => ({ escrito: e, codigo: fuente.normalizarCodigo(e) }));
      const codigos = [...new Set(validos.flatMap((v) => (v.codigo ? [v.codigo] : [])))];
      const web = codigos.length ? await fuente.buscarCodigos(codigos) : {};
      // ¿ya lo tenemos?, categoría, marca y precio sugerido: lo mismo que al cargar una factura
      const analisis = new Map<string, ItemFactura>();
      let guardarComo: Record<string, string> = {};
      if (codigos.length) {
        const r = await analizarConProveedor(supabase, prov.nombre, null, codigos.map((c) => {
          const a = web[c];
          const ok = a && a !== "error" ? a : null;
          return { codigo: c, descripcion: ok?.nombre ?? "", costo: ok ? fuente.costoDe(ok) : null };
        }));
        for (const i of r.analisis.items) analisis.set(i.codigo, i);
        guardarComo = r.guardarComo;
      }
      const vistos = new Set<string>();
      const res: Fila[] = [];
      for (const v of validos) {
        if (!v.codigo) { res.push({ codigo: v.escrito, estado: "formato" }); continue; }
        if (vistos.has(v.codigo)) continue;
        vistos.add(v.codigo);
        const i = analisis.get(v.codigo);
        if (i?.estado === "existe") { res.push({ codigo: v.codigo, estado: "existe", producto: i.producto }); continue; }
        const a = web[v.codigo];
        if (a === "error") { res.push({ codigo: v.codigo, estado: "error" }); continue; }
        if (!a || !i) { res.push({ codigo: v.codigo, estado: "no_esta" }); continue; }
        res.push({
          codigo: v.codigo, estado: "nuevo", art: a, costo: fuente.costoDe(a), parecidos: i.parecidos,
          guardarComo: guardarComo[v.codigo] ?? v.codigo, deOtroProveedor: i.de_otro_proveedor?.proveedor,
          decision: null, nombre: a.nombre, categoria_id: i.categoria_id, marca_id: i.marca_id,
          precio: i.precio_sugerido === null ? "" : String(i.precio_sugerido),
        });
      }
      setProveedorId(prov.id);
      setFilas(res);
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setBuscando(false);
    }
  }

  const cambiar = (codigo: string, c: Partial<Nueva>) =>
    setFilas((fs) => fs?.map((f) => (f.codigo === codigo && f.estado === "nuevo" ? { ...f, ...c } : f)) ?? null);

  const nuevas = (filas ?? []).filter((f): f is Nueva => f.estado === "nuevo");
  const crear = nuevas.filter((f) => f.decision === "crear");
  const vincular = nuevas.filter((f) => f.decision && f.decision !== "crear");

  async function agregar() {
    if (proveedorId === null || (!crear.length && !vincular.length)) return;
    if (crear.some((f) => !f.nombre.trim())) return avisar("Falta el nombre de alguno.", "error");
    setGuardando("Guardando…");
    try {
      const { data, error } = await supabase.rpc("cargar_factura", {
        p_datos: {
          proveedor_id: proveedorId, numero: null, renglones: crear.length + vincular.length, total: null,
          crear: crear.map((f) => ({
            codigo: f.guardarComo, nombre: f.nombre.trim(), categoria_id: f.categoria_id, marca_id: f.marca_id,
            costo: f.costo, precio: f.precio.trim() ? Number(f.precio.replace(",", ".")) : null, barras: f.art.barras[0] ?? null,
          })),
          vincular: vincular.map((f) => ({ producto_id: f.decision, codigo: f.guardarComo, costo: f.costo })),
        },
      });
      if (error) throw error;
      const todos = [
        ...data.creados.map((c, k) => ({ id: c.id, f: crear[k]!, nuevo: true })),
        ...vincular.map((f) => ({ id: f.decision!, f, nuevo: false })),
      ];
      // los demás datos de su web: códigos de barras de cada modelo y modelos
      const conDatos = todos.filter((x) => x.f.art.barras.length || x.f.art.modelos.length);
      if (conDatos.length) {
        setGuardando(`Guardando los datos de ${fuente.nombre}…`);
        const r = await supabase.rpc("vincular_proveedor", {
          p_proveedor: proveedorId,
          p_items: conDatos.map((x) => ({ producto_id: x.id, codigo: x.f.codigo, barras: x.f.art.barras, modelos: x.f.art.modelos.map((m) => m.nombre) })),
        });
        if (r.error) avisar(`Se agregaron, pero no se pudieron guardar los códigos de barras: ${mensajeError(r.error)}`, "error");
      }
      // fotos: a los nuevos y a los que ya estaban sin foto
      const pedidos = todos
        .filter((x) => x.f.art.fotos.length && (x.nuevo || !x.f.parecidos.find((p) => p.id === x.id)?.ruta_thumb))
        .map((x) => ({ producto_id: x.id, fotos: x.f.art.fotos }));
      let fotos = 0, fotosFallidas = 0;
      if (pedidos.length) {
        const r = await traerFotos(supabase, pedidos, (h, t) => setGuardando(`Trayendo fotos de ${fuente.nombre}: ${h} de ${t}…`));
        fotos = r.fotos; fotosFallidas = r.fallidas;
      }
      setHecho({ creados: data.creados, vinculados: vincular.length, fotos, fotosFallidas });
      setFilas(null); setTexto("");
      window.scrollTo({ top: 0 });
    } catch (e) {
      avisar(mensajeError(e), "error");
    } finally {
      setGuardando(null);
    }
  }

  const otras = (filas ?? []).filter((f) => f.estado !== "nuevo");
  return (
    <div className="space-y-4" data-testid="agregar-por-codigo">
      <div>
        <h2 className="text-lg font-semibold">Agregar por código</h2>
        <p className="text-sm text-suave">
          Para los artículos de {fuente.nombre} de los que no tenés la factura: escribí su código (por ejemplo {fuente.ejemploCodigo}),
          se busca en su web y, si es ese, se agrega con su nombre, foto, código y costo. Podés escribir varios, uno por renglón.
        </p>
      </div>

      {hecho && (
        <div className="tarjeta space-y-2 border-2 border-emerald-300 p-3" role="status" data-testid="agregados">
          <p className="font-medium">
            Listo ✔{hecho.creados.length ? ` Se ${hecho.creados.length === 1 ? "agregó 1 artículo" : `agregaron ${hecho.creados.length} artículos`} (ocultos hasta que los publiques)` : ""}
            {hecho.vinculados ? `${hecho.creados.length ? ";" : ""} se le sumó el código a ${hecho.vinculados} que ya tenías` : ""}
            {hecho.fotos ? `; ${hecho.fotos} ${hecho.fotos === 1 ? "foto" : "fotos"}` : ""}{hecho.fotosFallidas ? ` (${hecho.fotosFallidas} no se pudieron traer)` : ""}.
          </p>
          {!!hecho.creados.length && (
            <>
              <ul className="space-y-1 text-sm">
                {hecho.creados.map((c) => (
                  <li key={c.id}><Link href={`/panel/articulos/${c.id}`} target="_blank" className="underline underline-offset-2">{c.sku} · {c.nombre}</Link></li>
                ))}
              </ul>
              <Link href="/panel/etiquetas" className="btn-claro inline-block px-3 py-1.5 text-sm"
                onClick={() => mandarAEtiquetas(hecho.creados.map((c) => ({ id: c.id, cantidad: 1 })), true)}>
                Imprimir etiquetas de los que no tienen código de barras
              </Link>
            </>
          )}
        </div>
      )}

      <div className="tarjeta space-y-2 p-3">
        <label htmlFor="codigos-proveedor" className="etiqueta-campo">Código de {fuente.nombre}</label>
        <textarea id="codigos-proveedor" rows={3} className="campo font-mono" placeholder={fuente.ejemploCodigo} value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !texto.includes("\n")) { e.preventDefault(); void buscar(); } }} />
        <button className="btn-primario w-full py-2" disabled={buscando || !partir(texto).length || !listas} onClick={buscar}>
          {buscando ? `Buscando en ${fuente.nombre}…` : `Buscar en ${fuente.nombre}`}
        </button>
      </div>

      {!!otras.length && (
        <ul className="space-y-1 text-sm" data-testid="codigos-sin-agregar">
          {otras.map((f) => (
            <li key={f.codigo} className="tarjeta px-3 py-2">
              <span className="font-mono font-medium">{f.codigo}</span>{" · "}
              {f.estado === "existe" ? (
                <>ya lo tenés: <Link href={`/panel/articulos/${f.producto.id}`} target="_blank" className="underline underline-offset-2">{f.producto.sku} · {f.producto.nombre}</Link></>
              ) : f.estado === "formato" ? `no parece un código de ${fuente.nombre} (son como ${fuente.ejemploCodigo})`
                : f.estado === "error" ? `no se pudo consultar la web de ${fuente.nombre}; probá de nuevo`
                : `no está en la web de ${fuente.nombre} (puede ser viejo o que haya cambiado de código): cargalo a mano`}
            </li>
          ))}
        </ul>
      )}

      {!!nuevas.length && (
        <section className="space-y-3">
          <p className="text-sm text-suave">Fijate que sea el mismo artículo y tocá <strong>«Es este, agregarlo»</strong>.</p>
          <ul className="space-y-3">
            {nuevas.map((f) => (
              <li key={f.codigo} className={`tarjeta space-y-3 p-3 ${f.decision ? "border-2 border-coral" : ""}`} data-testid="codigo-encontrado">
                <div className="flex gap-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {f.art.fotos[0] ? <img src={fuente.verFoto(f.art.fotos[0])} alt={`Foto de ${fuente.nombre}`} className="size-28 shrink-0 rounded-lg bg-white object-contain" />
                    : <span className="grid size-28 shrink-0 place-items-center rounded-lg bg-crema text-xs text-suave">Sin foto</span>}
                  <div className="min-w-0 flex-1 text-sm">
                    <p className="font-medium leading-tight">{f.art.nombre}</p>
                    <p className="text-xs text-suave">{fuente.nombre} {f.codigo}</p>
                    <p className="mt-1">Costo {f.costo === null ? "—" : moneda(f.costo)}</p>
                    {f.art.barras.length > 0 && <p className="text-xs text-suave">Código de barras {f.art.barras.join(", ")}</p>}
                  </div>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                  <input type="radio" name={`d-${f.codigo}`} className="size-4" checked={f.decision === "crear"} onChange={() => cambiar(f.codigo, { decision: "crear" })} />
                  Es este, agregarlo
                </label>
                {f.decision === "crear" && (
                  <div className="grid gap-2 pl-6 sm:grid-cols-3">
                    <label className="text-xs sm:col-span-3">
                      <span className="etiqueta-campo">Nombre</span>
                      <input className="campo" value={f.nombre} onChange={(e) => cambiar(f.codigo, { nombre: e.target.value })} />
                    </label>
                    <label className="text-xs sm:col-span-2">
                      <span className="etiqueta-campo">Categoría</span>
                      <select className="campo" value={f.categoria_id} onChange={(e) => cambiar(f.codigo, { categoria_id: Number(e.target.value) })}>
                        {listas?.categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                      </select>
                    </label>
                    <label className="text-xs">
                      <span className="etiqueta-campo">Precio de venta</span>
                      <input className="campo" inputMode="decimal" value={f.precio} onChange={(e) => cambiar(f.codigo, { precio: e.target.value })} />
                    </label>
                  </div>
                )}
                {f.deOtroProveedor && <p className="rounded-xl border border-amber-300 bg-amber-50 p-2 text-sm">El código {f.codigo} también es de un artículo de {f.deOtroProveedor}: fijate si es el mismo.</p>}
                {f.parecidos.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-center gap-2 text-sm">
                    <input type="radio" name={`d-${f.codigo}`} className="size-4 shrink-0" checked={f.decision === p.id} onChange={() => cambiar(f.codigo, { decision: p.id })} />
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={urlFoto(p.ruta_thumb)} alt="" className="size-10 shrink-0 rounded bg-crema object-contain" />
                    <span className="min-w-0">Ya lo tengo cargado: <span className="font-medium">{p.nombre}</span> <span className="text-xs text-suave">({p.sku}) — sumarle el código</span></span>
                  </label>
                ))}
                <label className="flex cursor-pointer items-center gap-2 text-sm text-suave">
                  <input type="radio" name={`d-${f.codigo}`} className="size-4" checked={!f.decision} onChange={() => cambiar(f.codigo, { decision: null })} />
                  No es este / no agregarlo
                </label>
              </li>
            ))}
          </ul>
          <button className="btn-primario sticky bottom-20 w-full py-3" disabled={!!guardando || (!crear.length && !vincular.length)} onClick={agregar}>
            {guardando ?? (crear.length + vincular.length
              ? [crear.length && `Agregar ${crear.length}`, vincular.length && `sumar el código a ${vincular.length}`].filter(Boolean).join(" y ")
              : "Elegí cuáles agregar")}
          </button>
        </section>
      )}
    </div>
  );
}
