"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { puede } from "@/lib/permisos";
import { fechaHora } from "@/lib/formato";
import { detalle, verbo, type Nombres } from "@/lib/historial";
import type { Json } from "@/lib/supabase/database.types";

type Cambio = { id: number; fecha: string; usuario: string; tabla: string; accion: "alta" | "edicion" | "baja"; etiqueta: string | null; cambios: Json | null };
const QUE: Record<string, string> = { codigos: "un código", imagenes: "una foto", producto_etiquetas: "una etiqueta", productos_privado: "el costo" };

/**
 * Cuándo se creó y cuándo se modificó el artículo por última vez. Quien puede ver el Historial
 * ve además los últimos cambios de este artículo (quién, qué y cuándo), para encontrar rápido
 * qué cambió si algo dejó de andar.
 */
export function CambiosArticulo({ productoId, creado, actualizado }: { productoId: string; creado: string; actualizado: string }) {
  const { perfil } = usePanel();
  const verTodo = puede.verHistorial(perfil.rol);
  const [cambios, setCambios] = useState<Cambio[] | null>(null);
  const [nombres, setNombres] = useState<Nombres>({});

  useEffect(() => {
    if (!verTodo) return;
    const s = supabaseNavegador();
    Promise.all([
      s.from("historial").select("id,fecha,usuario,tabla,accion,etiqueta,cambios").eq("producto_id", productoId).order("fecha", { ascending: false }).limit(15),
      s.from("categorias").select("id,nombre"),
      s.from("marcas").select("id,nombre"),
      s.from("proveedores").select("id,nombre"),
    ]).then(([h, c, m, p]) => {
      const mapa = (filas: { id: number; nombre: string }[] | null) => Object.fromEntries((filas ?? []).map((f) => [String(f.id), f.nombre]));
      setNombres({ categoria_id: mapa(c.data), marca_id: mapa(m.data), proveedor_id: mapa(p.data) });
      setCambios((h.data ?? []) as Cambio[]);
    });
  }, [verTodo, productoId]);

  // un código o una foto nueva no cambian la fecha del artículo, pero sí quedan en el historial
  const ultimo = cambios?.[0];
  const fecha = ultimo && new Date(ultimo.fecha) > new Date(actualizado) ? ultimo.fecha : actualizado;
  return (
    <section className="tarjeta space-y-2 p-4 text-sm" data-testid="cambios-articulo">
      <p>
        <span className="text-suave">Creado el</span> {fechaHora(creado)}
        <span className="text-suave"> · Última modificación el</span> <strong>{fechaHora(fecha)}</strong>
        {ultimo && <span className="text-suave"> por {ultimo.usuario}</span>}
      </p>
      {verTodo && cambios && cambios.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">Cambios de este artículo ({cambios.length === 15 ? "últimos 15" : cambios.length})</summary>
          <ul className="mt-2 space-y-1.5">
            {cambios.map((c) => {
              const d = detalle(c.tabla, c.accion, c.cambios, nombres);
              return (
                <li key={c.id} className="border-l-2 border-borde pl-2">
                  <p><strong>{c.usuario}</strong> {verbo[c.accion]} {c.tabla === "productos" ? "el artículo" : `${QUE[c.tabla] ?? c.etiqueta ?? "un dato"}${c.tabla === "codigos" && c.etiqueta ? ` (${c.etiqueta})` : ""}`}</p>
                  {d && <p className="text-xs text-suave">{d}</p>}
                  <p className="text-xs text-suave">{fechaHora(c.fecha)}</p>
                </li>
              );
            })}
          </ul>
          <Link href="/panel/historial" className="mt-2 inline-block text-xs underline">Ver todo el historial</Link>
        </details>
      )}
    </section>
  );
}
