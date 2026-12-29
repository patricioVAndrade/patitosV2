"use client";
// Los artículos que ya tienen un código creado por el sistema (empieza con 20): para volver a imprimir
// sus etiquetas sin buscarlos uno por uno.
import { useMemo, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "@/componentes/panel/useCargar";
import { ErrorCarga } from "./ErrorCarga";
import { esEan13 } from "@/lib/ean13";
import { normalizar, palabrasBusqueda, urlFoto } from "@/lib/formato";

type Articulo = {
  id: string; sku: string; nombre: string; disponibilidad: string;
  codigos: { codigo: string }[]; imagenes: { ruta_thumb: string; orden: number }[];
};
const DE_A = 50;

/** `cantidades`: cuántas etiquetas hay ya en la lista para imprimir, por artículo. `version`: cambia para volver a cargar. */
export function ConCodigoPropio({ cantidades, version, alAgregar }: {
  cantidades: Record<string, number>; version: number; alAgregar: (ids: string[]) => void;
}) {
  const [texto, setTexto] = useState("");
  const [cuantos, setCuantos] = useState(DE_A);
  const { datos, error, cargando, recargar } = useCargar(async () => {
    const supabase = supabaseNavegador();
    const porId = new Map<string, Articulo & { codigo: string }>();
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await supabase.from("codigos")
        .select("codigo,productos!inner(id,sku,nombre,disponibilidad,estado,codigos(codigo),imagenes(ruta_thumb,orden))")
        .like("codigo", "20%").eq("tipo", "barras").neq("productos.estado", "archivado")
        .order("creado", { ascending: false }).order("codigo").range(desde, desde + 999);
      if (error) throw error;
      for (const f of data as unknown as { codigo: string; productos: Articulo }[]) {
        const p = f.productos;
        // si además tiene uno de fábrica, se imprime ese y no hace falta etiqueta
        const deFabrica = p.codigos.some((c) => (esEan13(c.codigo) && !c.codigo.startsWith("20")));
        if (esEan13(f.codigo) && !deFabrica && !porId.has(p.id)) porId.set(p.id, { ...p, codigo: f.codigo });
      }
      if (data.length < 1000) break;
    }
    return [...porId.values()];
  }, [version]);

  const palabras = palabrasBusqueda(texto).join(" ");
  const vistos = useMemo(() => (datos ?? []).filter((a) => {
    const donde = normalizar(`${a.nombre} ${a.sku} ${a.codigos.map((c) => c.codigo).join(" ")}`);
    return palabras.split(" ").every((p) => donde.includes(p));
  }), [datos, palabras]);
  const faltan = vistos.filter((a) => !cantidades[a.id]);

  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos?.length) return cargando ? <p className="text-sm text-suave">Buscando los artículos con código generado…</p> : null;
  return (
    <section className="tarjeta space-y-2 p-3" data-testid="con-codigo-propio">
      <h2 className="font-semibold">Artículos con código generado ({datos.length.toLocaleString("es-AR")})</h2>
      <p className="text-xs text-suave">Para volver a imprimirlos: sale el mismo código, no se crea otro. Primero, los últimos creados.</p>
      <input value={texto} onChange={(e) => { setTexto(e.target.value); setCuantos(DE_A); }} placeholder="Filtrar esta lista por nombre o código" aria-label="Filtrar los que ya tienen código" className="campo" />
      {vistos.length === 0 ? <p className="py-2 text-sm text-suave">Ninguno con ese nombre o código.</p> : (
        <ul className="max-h-96 divide-y divide-borde overflow-y-auto">
          {vistos.slice(0, cuantos).map((a) => {
            const foto = a.imagenes.slice().sort((x, y) => x.orden - y.orden)[0]?.ruta_thumb;
            return (
              <li key={a.id} className="flex items-center gap-2 py-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={urlFoto(foto)} alt="" loading="lazy" className="size-12 shrink-0 rounded-lg bg-crema object-contain" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-sm leading-tight">{a.nombre}</p>
                  <p className="text-xs text-suave">
                    <span className="font-mono">{a.codigo}</span>
                    {a.disponibilidad !== "disponible" && <span className="font-medium text-amber-800"> · {a.disponibilidad === "agotado" ? "Agotado" : "Pocas"}</span>}
                  </p>
                </div>
                <button type="button" onClick={() => alAgregar([a.id])} aria-label={`Agregar etiqueta de ${a.nombre}`}
                  className={`shrink-0 px-3 py-1.5 text-xs ${cantidades[a.id] ? "btn-claro border-emerald-500 text-emerald-800" : "btn-claro"}`}>
                  {cantidades[a.id] ? `✔ ${cantidades[a.id]} · +1` : "+ Agregar"}
                </button>
              </li>
            );
          })}
          {vistos.length > cuantos && (
            <li className="py-2"><button type="button" className="btn-claro w-full text-sm" onClick={() => setCuantos((n) => n + DE_A)}>Ver más ({vistos.length - cuantos})</button></li>
          )}
        </ul>
      )}
      {faltan.length > 1 && (
        <button type="button" className="btn-claro w-full text-sm" onClick={() => alAgregar(faltan.map((a) => a.id))}>
          + Agregar {texto.trim() ? `los ${faltan.length} filtrados` : `todos (${faltan.length})`}
        </button>
      )}
    </section>
  );
}
