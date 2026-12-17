// Revisión periódica: ¿apareció en la web de Coronel la foto de algún artículo que acá no tiene foto?
// Corre en el navegador (el servicio de Coronel está en una IP que los servidores de Cloudflare no pueden
// pedir): la dispara el Inicio del panel una vez por día, o el botón «Revisar ahora».
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { articuloCoronel, deAPocos, partesCodigo } from "./coronel";

/** Cada cuánto se revisa sola (desde el Inicio). */
export const CADA_CUANTO_MS = 20 * 60 * 60 * 1000;

export type FotoDisponible = {
  id: string; sku: string; nombre: string; estado: string; codigo: string; fotos: string[]; encontrado: string;
};

export async function revisarFotosCoronel(
  supabase: SupabaseClient<Database>, progreso?: (hechos: number, total: number) => void,
): Promise<{ revisados: number; conFoto: number; nuevos: number }> {
  const { data, error } = await supabase.rpc("sin_foto_para_revisar");
  if (error) throw error;
  // sólo los que tienen un código con forma de Coronel (letras + números: «SBG287695»)
  const aBuscar = (data ?? [])
    .map((x) => ({ id: x.id, codigos: (x.codigos ?? []).filter((c) => partesCodigo(c)) }))
    .filter((x) => x.codigos.length);
  let hechos = 0;
  const resultados = await deAPocos(aBuscar, 4, async (x) => {
    let r: { producto_id: string; codigo: string; fotos: string[] } | null | "error" = null;
    for (const codigo of x.codigos) {
      try {
        const a = await articuloCoronel(codigo);
        if (a?.fotos.length) { r = { producto_id: x.id, codigo: a.codigo, fotos: a.fotos.slice(0, 6) }; break; }
      } catch {
        r = "error";
      }
    }
    progreso?.(++hechos, aBuscar.length);
    return r;
  });
  const fallidos = resultados.filter((r) => r === "error").length;
  if (aBuscar.length && fallidos === aBuscar.length) throw new Error("La web de Coronel no respondió. Probá más tarde.");
  // los que no se pudieron consultar quedan como estaban (no se borran de la lista)
  const revisados = aBuscar.filter((_, k) => resultados[k] !== "error").map((x) => x.id);
  const encontrados = resultados.filter((r): r is Exclude<typeof r, null | "error"> => !!r && r !== "error");
  const g = await supabase.rpc("guardar_revision_fotos", { p_revisados: revisados, p_encontrados: encontrados });
  if (g.error) throw g.error;
  return { revisados: revisados.length, conFoto: encontrados.length, nuevos: g.data ?? 0 };
}
