// «Probar conexión»: revisa, sin facturar nada, que ARCA conteste, que acepte el certificado y que el punto
// de venta sirva. Solo admin.
import { NextResponse } from "next/server";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { registrarServidor } from "@/lib/registroServidor";
import { abrirSesion, credencial } from "@/lib/arca/emitir";
import { ErrorArca, venceCertificado } from "@/lib/arca/firma";
import { estadoArca, ultimoNumero } from "@/lib/arca/servicio";
import { ARCA_INICIAL, FACTURA_C, faltaConfigurar } from "@/lib/arca/comun";
import type { ConfigArca } from "@/lib/supabase/database.types";

export const dynamic = "force-dynamic";
const responder = (cuerpo: unknown, status = 200) => NextResponse.json(cuerpo, { status, headers: { "Cache-Control": "no-store" } });

export async function POST() {
  const supabase = await supabaseServidor();
  const { data: esAdmin } = await supabase.rpc("es_admin");
  if (!esAdmin) return responder({ error: "Solo lo puede hacer el administrador." }, 401);
  const { data } = await supabase.from("config").select("valor").eq("clave", "arca").maybeSingle();
  const c: ConfigArca = { ...ARCA_INICIAL, ...(data?.valor as Partial<ConfigArca> | undefined) };
  const falta = faltaConfigurar(c);
  if (falta.length) return responder({ error: `Primero completá y guardá ${falta.join(", ")}.` }, 400);

  let paso = "ARCA no contesta";
  try {
    if (!await estadoArca(c.ambiente)) return responder({ error: "ARCA dice que su servicio está caído. Probá más tarde." }, 502);
    paso = "No se pudo entrar a ARCA con el certificado";
    const vence = venceCertificado(await credencial(c.ambiente));
    const s = await abrirSesion(supabase, c.ambiente, c.cuit);
    paso = "ARCA aceptó el certificado, pero no el CUIT o el punto de venta";
    return responder({ ok: true, ultimo: await ultimoNumero(s, c.punto_venta, FACTURA_C), vence: vence.toISOString() });
  } catch (e) {
    const tecnico = (e as Error).message;
    await registrarServidor(supabase, { evento: "arca", mensaje: `Prueba de conexión: ${tecnico}`, pantalla: "/panel/arca" });
    return responder({ error: e instanceof ErrorArca ? tecnico : `${paso}: ${tecnico}` }, 502);
  }
}
