// Un código es de un solo artículo. La base ya no deja repetir el mismo código; acá se agrega lo que ella
// no ve: el mismo código de barras escrito de dos formas (UPC de 12 números, o con un 0 adelante como
// EAN-13, según el lector) y se dice de quién es, en vez de «dato repetido».
import type { SupabaseClient } from "@supabase/supabase-js";
import { codigoBarrasValido } from "@/lib/ean13";
import { mensajeError } from "@/lib/errores";
import { esCodigoDeBarras } from "@/lib/formato";
import type { Database } from "@/lib/supabase/database.types";

export type DuenoCodigo = { id: string; sku: string; nombre: string };

/** El código y, si es de barras de 12 números (o de 13 con 0 adelante), también su otra forma. */
export function formasDelCodigo(codigo: string): string[] {
  if (codigoBarrasValido(codigo)) {
    if (codigo.length === 12) return [codigo, `0${codigo}`];
    if (codigo.length === 13 && codigo.startsWith("0")) return [codigo, codigo.slice(1)];
  }
  return [codigo];
}

/** De qué artículo es cada código (en cualquiera de sus formas). Los que están libres no aparecen. */
export async function duenosDeCodigos(supabase: SupabaseClient<Database>, codigos: string[]): Promise<Map<string, DuenoCodigo>> {
  const formas = [...new Set(codigos.flatMap(formasDelCodigo))];
  const porForma = new Map<string, DuenoCodigo>();
  for (let i = 0; i < formas.length; i += 100) {
    const { data, error } = await supabase.from("codigos").select("codigo,productos(id,sku,nombre)").in("codigo", formas.slice(i, i + 100));
    if (error) throw error;
    for (const f of (data ?? []) as unknown as { codigo: string; productos: DuenoCodigo | null }[]) {
      if (f.productos) porForma.set(f.codigo, f.productos);
    }
  }
  const duenos = new Map<string, DuenoCodigo>();
  for (const c of codigos) {
    const d = formasDelCodigo(c).map((f) => porForma.get(f)).find(Boolean);
    if (d) duenos.set(c, d);
  }
  return duenos;
}

/** Le suma un código a un artículo, si no es de otro. Devuelve el mensaje de error, o null si quedó guardado. */
export async function asignarCodigo(supabase: SupabaseClient<Database>, codigo: string, productoId: string): Promise<string | null> {
  try {
    const dueno = (await duenosDeCodigos(supabase, [codigo])).get(codigo);
    if (dueno && dueno.id !== productoId) return `Ese código ya es de ${dueno.sku} (${dueno.nombre}). ¿Será otro artículo? No se guardó.`;
    const { error } = await supabase.from("codigos").insert({ codigo, producto_id: productoId, tipo: esCodigoDeBarras(codigo) ? "barras" : "legado" });
    return error ? mensajeError(error) : null;
  } catch (e) {
    return mensajeError(e);
  }
}
