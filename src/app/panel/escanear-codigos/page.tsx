"use client";
// Escanear los códigos que faltan: los artículos sin código de barras, de a uno y con su foto, para
// buscarlos en el estante y pasarles el escáner (la cámara del celular o un lector USB).
// Sirve sobre todo para lo de DyG, que no publica códigos de barras.
import { useAlturaRecordada, useRecordado } from "@/componentes/panel/recordar";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { conBusqueda } from "@/lib/buscarPanel";
import { esCodigoDeBarras, moneda, palabrasBusqueda, urlFoto } from "@/lib/formato";
import { codigoBarrasValido } from "@/lib/ean13";
import { mensajeError } from "@/lib/errores";
import { Escaner } from "@/componentes/panel/Escaner";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { IconoEscanear } from "@/componentes/ui/Iconos";

type Fila = {
  id: string; sku: string; nombre: string; precio: number | null; proveedor_id: number | null;
  imagenes: { ruta_thumb: string; orden: number }[];
};
const CUANTOS = 200;

export default function PaginaEscanearCodigos() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [proveedores, setProveedores] = useState<{ id: number; nombre: string }[]>([]);
  const [proveedor, setProveedor] = useRecordado("escanear.proveedor", "");
  const [texto, setTexto] = useRecordado("escanear.texto", "");
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [total, setTotal] = useState(0);
  const [i, setI] = useState(0);
  const [camara, setCamara] = useState(false);
  const [escrito, setEscrito] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [hechos, setHechos] = useState(0);
  const lector = useRef<HTMLInputElement>(null);

  useEffect(() => {
    supabase.from("proveedores").select("id,nombre").order("nombre").then(({ data }) => setProveedores(data ?? []));
  }, [supabase]);

  const cargar = useCallback(async () => {
    let q = supabase.from("productos").select("id,sku,nombre,precio,proveedor_id,imagenes(ruta_thumb,orden)", { count: "exact" })
      .neq("estado", "archivado").filter("sin_barras", "is", true)
      .order("creado", { ascending: false }).range(0, CUANTOS - 1);
    if (proveedor === "sin") q = q.is("proveedor_id", null);
    else if (proveedor) q = q.eq("proveedor_id", Number(proveedor));
    q = conBusqueda(q, palabrasBusqueda(texto));
    const { data, count, error } = await q;
    if (error) return avisar(mensajeError(error), "error");
    setFilas((data ?? []) as unknown as Fila[]);
    setTotal(count ?? 0);
    setI(0);
  }, [supabase, proveedor, texto, avisar]);

  useEffect(() => {
    const t = setTimeout(cargar, texto ? 350 : 0);
    return () => clearTimeout(t);
  }, [cargar, texto]);

  const actual = filas?.[i] ?? null;
  const nombreProveedor = (id: number | null) => (id === null ? "Sin proveedor" : proveedores.find((p) => p.id === id)?.nombre ?? "");

  async function guardar(leido: string) {
    if (!actual || guardando) return;
    const codigo = leido.trim();
    setEscrito("");
    if (!esCodigoDeBarras(codigo)) return avisar("Eso no parece un código de barras (tienen de 8 a 14 números).", "error");
    if (!codigoBarrasValido(codigo)) return avisar(`${codigo}: no cierra el último número (el verificador). Probá escanearlo de nuevo.`, "error");
    setGuardando(true);
    const ya = await supabase.from("codigos").select("producto_id,productos(sku,nombre)").eq("codigo", codigo).maybeSingle();
    if (ya.data) {
      setGuardando(false);
      const p = ya.data.productos as unknown as { sku: string; nombre: string } | null;
      if (ya.data.producto_id === actual.id) return avisar("Ese código ya lo tiene este artículo.", "info");
      return avisar(`Ese código ya es de ${p?.sku ?? "otro artículo"} (${p?.nombre ?? ""}). ¿Será otro artículo? No se guardó.`, "error");
    }
    const { error } = await supabase.from("codigos").insert({ codigo, producto_id: actual.id, tipo: "barras" });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    avisar(`✔ ${codigo} guardado en ${actual.sku}`, "ok");
    setHechos((h) => h + 1);
    setTotal((t) => Math.max(0, t - 1));
    setFilas((f) => f && f.filter((x) => x.id !== actual.id));
    setI((k) => k); // queda en la misma posición: ahora muestra el siguiente
    lector.current?.focus();
  }

  const mover = (d: number) => setI((k) => (filas?.length ? (k + d + filas.length) % filas.length : 0));
  const foto = actual?.imagenes.slice().sort((a, b) => a.orden - b.orden)[0]?.ruta_thumb;

  return (
    <div className="mx-auto max-w-xl space-y-4" data-testid="escanear-codigos">
      <div>
        <h1 className="text-xl font-semibold">Escanear códigos que faltan</h1>
        <p className="text-sm text-suave">
          Los artículos sin código de barras, de a uno. Buscalo en el estante y escaneá la caja (con la cámara o un lector). Si no lo encontrás, pasá al siguiente.
        </p>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        <select className="campo" aria-label="Proveedor" value={proveedor} onChange={(e) => setProveedor(e.target.value)}>
          <option value="">Todos los proveedores</option>
          {proveedores.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          <option value="sin">Sin proveedor</option>
        </select>
        <input className="campo" placeholder="Buscar por nombre o código del proveedor" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar" />
      </div>

      {filas === null ? <p className="text-sm text-suave">Cargando…</p> : !actual ? (
        <div className="tarjeta p-4 text-center">
          <p className="font-medium">{texto || proveedor ? "No hay artículos sin código con ese filtro." : "¡No falta ningún código de barras! 🎉"}</p>
          {hechos > 0 && <p className="mt-1 text-sm text-suave">Guardaste {hechos} {hechos === 1 ? "código" : "códigos"}.</p>}
        </div>
      ) : (
        <div className="tarjeta space-y-3 p-3" data-testid="escanear-actual">
          <p className="text-xs text-suave">
            {i + 1} de {filas.length}{total > filas.length ? ` (de ${total} sin código; se muestran los últimos cargados)` : ""}
            {hechos > 0 && ` · guardaste ${hechos}`}
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={urlFoto(foto)} alt="" className="mx-auto aspect-square w-full max-w-[12rem] rounded-xl bg-crema object-contain" />
          <div className="text-center">
            <p className="font-semibold leading-tight">{actual.nombre}</p>
            <p className="text-sm text-suave">{actual.sku} · {nombreProveedor(actual.proveedor_id)}{actual.precio !== null ? ` · ${moneda(actual.precio)}` : ""}</p>
          </div>
          <button type="button" className="btn btn-primario w-full py-3" onClick={() => setCamara(true)} disabled={guardando}>
            <IconoEscanear className="size-5" /> Escanear con la cámara
          </button>
          <form onSubmit={(e) => { e.preventDefault(); void guardar(escrito); }} className="flex gap-2">
            <input ref={lector} className="campo flex-1" inputMode="numeric" placeholder="…o pasá el lector / escribilo" value={escrito}
              onChange={(e) => setEscrito(e.target.value.replace(/\D/g, ""))} aria-label="Código de barras" />
            <button type="submit" className="btn btn-claro" disabled={!escrito || guardando}>Guardar</button>
          </form>
          <div className="flex gap-2">
            <button type="button" className="btn btn-claro flex-1" onClick={() => mover(-1)}>‹ Anterior</button>
            <button type="button" className="btn btn-claro flex-1" onClick={() => mover(1)}>No lo encuentro ›</button>
          </div>
          <p className="text-center text-xs"><Link href={`/panel/articulos/${actual.id}`} className="text-suave underline">Abrir el artículo</Link></p>
        </div>
      )}

      <Escaner abierto={camara} alLeer={(c) => { setCamara(false); void guardar(c); }} alCerrar={() => setCamara(false)} />
    </div>
  );
}
