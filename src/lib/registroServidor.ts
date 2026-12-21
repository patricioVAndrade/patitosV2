// Registro de eventos desde las rutas del servidor (con la sesión de quien la usa).
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/lib/supabase/database.types";
import { comoDetalle, VERSION, type Nivel } from "@/lib/registro";

export async function registrarServidor(
  supabase: SupabaseClient<Database>,
  e: { nivel?: Nivel; evento: string; mensaje: string; detalle?: unknown; pantalla?: string },
) {
  try {
    await supabase.rpc("registrar_evento", {
      p: { nivel: e.nivel ?? "error", origen: "servidor", evento: e.evento, mensaje: e.mensaje, pantalla: e.pantalla,
           detalle: (e.detalle === undefined ? null : comoDetalle(e.detalle)) as Json, version: VERSION },
    });
  } catch { /* nunca rompe la respuesta */ }
}
