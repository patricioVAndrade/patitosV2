// Cómo se muestra el historial de cambios (pantalla Historial y ficha de cada artículo).
import type { Json } from "@/lib/supabase/database.types";

export const CAMPOS: Record<string, string> = {
  nombre: "nombre", categoria_id: "categoría", marca_id: "marca", proveedor_id: "proveedor", precio: "precio",
  precio_anterior: "precio anterior", mostrar_precio: "mostrar precio", en_oferta: "oferta", estado: "web",
  disponibilidad: "stock", nuevo_hasta: "nuevo hasta", descripcion: "descripción", edad_desde_meses: "edad desde",
  edad_hasta_meses: "edad hasta", costo: "costo", rol: "rol",
};
export const VALORES: Record<string, string> = { publicado: "visible", borrador: "oculto", archivado: "archivado", true: "sí", false: "no", null: "—" };
export const verbo = { alta: "agregó", edicion: "cambió", baja: "eliminó" } as const;

export type Nombres = Record<string, Record<string, string>>;

export function detalle(tabla: string, accion: string, cambios: Json | null, nombres: Nombres): string {
  if (accion !== "edicion" || !cambios || typeof cambios !== "object" || Array.isArray(cambios)) return "";
  return Object.entries(cambios)
    .filter(([k]) => CAMPOS[k] || tabla === "perfiles")
    .map(([k, v]) => {
      const c = v as { antes: Json; ahora: Json };
      const f = (x: Json) => (x !== null && nombres[k]?.[String(x)]) || VALORES[String(x)] || String(x);
      return `${CAMPOS[k] ?? k}: ${f(c.antes)} → ${f(c.ahora)}`;
    })
    .join(" · ");
}

