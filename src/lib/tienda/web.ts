import "server-only";
import { cache } from "react";
import { supabasePublico } from "@/lib/supabase/servidor";
import { avisoVigente, leerAjustes, temporadaDeHoy } from "@/lib/temporada";

/** Ajustes de la web para este pedido (una sola consulta aunque lo pidan varias partes). */
export const ajustesWeb = cache(async () => {
  const { data } = await supabasePublico().from("v_web").select("temporada,aviso").maybeSingle();
  const { temporada, aviso } = leerAjustes(data);
  return { temporada: temporadaDeHoy(temporada), aviso: avisoVigente(aviso) };
});
