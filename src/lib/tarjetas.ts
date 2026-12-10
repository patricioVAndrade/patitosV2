"use client";
// Tarjetas para la vista previa de los links: se dibujan en el navegador del panel y se suben a
// Storage (tarjetas/<id>-<firma>.jpg). La base dice cuáles faltan o quedaron viejas.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import { generarTarjeta } from "./imagenCompartir";
import { urlOriginal } from "./imagenes";
import { sitioCorto } from "./compartir";
import { env } from "./env";

type Cliente = SupabaseClient<Database>;

/**
 * Hace las tarjetas pendientes. Con `ids`, solo las de esos artículos (al guardar uno);
 * sin `ids`, todas, de a tandas. Devuelve cuántas hizo. Los errores de una foto no cortan las demás.
 */
export async function actualizarTarjetas(supabase: Cliente, ids?: string[], alAvanzar?: (hechas: number, total: number) => void): Promise<number> {
  let hechas = 0;
  let total: number | null = null;
  const fallidas = new Set<string>();
  for (let vuelta = 0; vuelta < 500; vuelta++) {
    const { data, error } = await supabase.rpc("tarjetas_pendientes", { p_ids: ids ?? null, p_limite: 12 });
    if (error) throw error;
    total ??= data.total;
    const items = data.items.filter((i) => !fallidas.has(i.id));
    if (!items.length) break;
    const listas: { id: string; ruta: string; firma: string }[] = [];
    await Promise.all(items.map(async (i) => {
      try {
        // la vista previa del link usa la foto sin marca de agua
        const foto = await urlOriginal(supabase, i.ruta_full);
        const blob = await generarTarjeta(foto, sitioCorto(env.sitioUrl)).finally(() => { if (foto.startsWith("blob:")) URL.revokeObjectURL(foto); });
        const ruta = `tarjetas/${i.id}-${i.firma.slice(0, 8)}.jpg`;
        const { error: e } = await supabase.storage.from("productos").upload(ruta, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
        // ya estaba subida (un intento anterior que se cortó antes de guardarla): sirve igual
        if (e && !/exist|duplicate|409/i.test(`${e.message} ${(e as { statusCode?: string }).statusCode ?? ""}`)) throw e;
        listas.push({ id: i.id, ruta, firma: i.firma });
      } catch {
        fallidas.add(i.id); // foto que no se pudo leer: se reintenta la próxima vez
      }
    }));
    if (listas.length) {
      const { data: viejas, error: e } = await supabase.rpc("guardar_tarjetas", { p_datos: listas });
      if (e) throw e;
      if (viejas?.length) await supabase.storage.from("productos").remove(viejas);
    }
    hechas += listas.length;
    alAvanzar?.(hechas, total);
  }
  return hechas;
}

/** Cuántos artículos con foto no tienen la tarjeta al día. */
export async function tarjetasPendientes(supabase: Cliente): Promise<number> {
  const { data } = await supabase.rpc("tarjetas_pendientes", { p_ids: null, p_limite: 1 });
  return data?.total ?? 0;
}
