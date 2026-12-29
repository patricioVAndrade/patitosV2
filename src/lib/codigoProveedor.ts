// El mismo código interno en dos proveedores («1234» de DyG y «1234» de Coronel) son artículos distintos.
// En la base un código es de un solo artículo, así que el segundo se guarda con el proveedor adelante
// («DYG-1234»). Acá se compara el código junto con el proveedor: si no coinciden, no se da por hecho que es
// el mismo artículo y se pregunta.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { AnalisisFactura, Database, ItemFactura } from "@/lib/supabase/database.types";
import { limpio } from "@/lib/parecidos";

/** «DyG» + «1234» → «DYG-1234». */
export function codigoConProveedor(proveedor: string, codigo: string): string {
  return `${prefijo(proveedor)}${codigo}`;
}
const prefijo = (proveedor: string) => `${limpio(proveedor).replace(/[^a-z0-9]/g, "").toUpperCase().slice(0, 12) || "PROV"}-`;

/** El código como lo escribe el proveedor: «DYG-1234» → «1234» (los demás quedan igual). */
export function codigoSinProveedor(proveedor: string, codigo: string): string {
  const p = prefijo(proveedor);
  return codigo.startsWith(p) ? codigo.slice(p.length) : codigo;
}

export type CodigoGuardado = { tipo: string; proveedor_id: number | null; producto_proveedor_id: number | null };

/** De qué otro proveedor es el código, si se sabe que no es de `proveedorId` (null: es de él o no se sabe). */
export function otroProveedor(c: CodigoGuardado, proveedorId: number): number | null {
  if (c.tipo === "barras") return null; // un código de barras es el mismo artículo, lo venda quien lo venda
  const de = c.proveedor_id ?? c.producto_proveedor_id;
  return de !== null && de !== proveedorId ? de : null;
}

type Articulo = { codigo: string; descripcion: string; costo: number | null };

/**
 * analizar_factura, comparando también el proveedor. Los códigos que son de otro proveedor vuelven como
 * «parecido» (con ese artículo primero y `de_otro_proveedor`) para que se elija si es el mismo.
 * `guardarComo`: con qué código se guardan los que no pueden usar el suyo.
 */
export async function analizarConProveedor(
  supabase: SupabaseClient<Database>, proveedor: string, numero: string | null, articulos: Articulo[],
): Promise<{ analisis: AnalisisFactura; guardarComo: Record<string, string> }> {
  const conProv = (c: string) => codigoConProveedor(proveedor, c);
  type Fila = { codigo: string; tipo: string; proveedor_id: number | null; productos: { proveedor_id: number | null } | null };
  const guardados = new Map<string, Fila>();
  const buscar = articulos.flatMap((a) => [a.codigo, conProv(a.codigo)]);
  for (let i = 0; i < buscar.length; i += 100) {
    const { data, error } = await supabase.from("codigos").select("codigo,tipo,proveedor_id,productos(proveedor_id)").in("codigo", buscar.slice(i, i + 100));
    if (error) throw error;
    for (const f of data as unknown as Fila[]) guardados.set(f.codigo, f);
  }
  const analizar = async (lista: Articulo[], num: string | null, comoSeGuarda: (c: string) => string) => {
    const original = new Map(lista.map((a) => [comoSeGuarda(a.codigo), a.codigo]));
    const { data, error } = await supabase.rpc("analizar_factura", {
      p_proveedor: proveedor, p_numero: num, p_articulos: lista.map((a) => ({ ...a, codigo: comoSeGuarda(a.codigo) })),
    });
    if (error) throw error;
    return { ...data, items: data.items.map((i) => ({ ...i, codigo: original.get(i.codigo) ?? i.codigo })) as ItemFactura[] };
  };

  // los que ya se guardaron con el proveedor adelante se buscan así
  const guardarComo: Record<string, string> = {};
  for (const a of articulos) if (guardados.has(conProv(a.codigo))) guardarComo[a.codigo] = conProv(a.codigo);
  const analisis = await analizar(articulos, numero, (c) => guardarComo[c] ?? c);

  const ajenos = new Map<string, number>();
  for (const i of analisis.items) {
    const g = guardados.get(i.codigo);
    if (i.estado !== "existe" || guardarComo[i.codigo] || !g) continue;
    const otro = otroProveedor({ tipo: g.tipo, proveedor_id: g.proveedor_id, producto_proveedor_id: g.productos?.proveedor_id ?? null }, analisis.proveedor_id);
    if (otro !== null) ajenos.set(i.codigo, otro);
  }
  if (!ajenos.size) return { analisis, guardarComo };

  // se vuelven a mirar como si no estuvieran: categoría, marca y parecidos por nombre
  const [segundo, provs] = await Promise.all([
    analizar(articulos.filter((a) => ajenos.has(a.codigo)), null, conProv),
    supabase.from("proveedores").select("id,nombre").in("id", [...new Set(ajenos.values())]),
  ]);
  const nombres = new Map((provs.data ?? []).map((p) => [p.id, p.nombre]));
  const porCodigo = new Map(segundo.items.map((i) => [i.codigo, i]));
  const items = analisis.items.map((i): ItemFactura => {
    const n = porCodigo.get(i.codigo);
    if (i.estado !== "existe" || !n || n.estado === "existe") return i;
    guardarComo[i.codigo] = conProv(i.codigo);
    return {
      ...n, estado: "parecido",
      parecidos: [{ ...i.producto, parecido: 1 }, ...n.parecidos.filter((p) => p.id !== i.producto.id)],
      de_otro_proveedor: { producto_id: i.producto.id, proveedor: nombres.get(ajenos.get(i.codigo)!) ?? "otro proveedor" },
    };
  });
  return { analisis: { ...analisis, items }, guardarComo };
}
