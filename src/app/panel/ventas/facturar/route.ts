// Hace la factura C de una venta, o la nota de crédito de una factura, en ARCA. Solo para el personal.
// El certificado y la clave privada son secretos de Cloudflare y nunca salen del servidor (docs/CLOUDFLARE.md).
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { registrarServidor } from "@/lib/registroServidor";
import { emitir } from "@/lib/arca/emitir";
import { CONDICIONES, leerDocumento, TOPE_SIN_IDENTIFICAR } from "@/lib/arca/comun";

export const dynamic = "force-dynamic";
const responder = (cuerpo: unknown, status = 200) => NextResponse.json(cuerpo, { status, headers: { "Cache-Control": "no-store" } });

const Pedido = z.union([
  z.object({ nota_de: z.number().int().positive() }).strict(),
  z.object({
    venta_id: z.number().int().positive(), importe: z.number().positive(), documento: z.string().max(20),
    condicion_iva: z.number().refine((n) => CONDICIONES.some((c) => c.id === n)), nombre: z.string().max(100),
  }).strict(),
]);

export async function POST(req: NextRequest) {
  const supabase = await supabaseServidor();
  const { data: esStaff } = await supabase.rpc("es_staff");
  if (!esStaff) return responder({ error: "Tenés que entrar con tu cuenta del local." }, 401);
  const leido = Pedido.safeParse(await req.json().catch(() => null));
  if (!leido.success) return responder({ error: "Faltan datos para la factura." }, 400);

  let pedido;
  if ("nota_de" in leido.data) pedido = leido.data;
  else {
    const { documento, ...resto } = leido.data;
    const doc = leerDocumento(documento, resto.condicion_iva);
    if ("error" in doc) return responder({ error: doc.error }, 400);
    if (doc.doc_tipo === 99 && resto.importe >= TOPE_SIN_IDENTIFICAR) return responder({ error: "Por este importe ARCA pide el CUIL o DNI del cliente." }, 400);
    pedido = { ...resto, ...doc };
  }
  const r = await emitir(supabase, pedido);
  if ("comprobante" in r) return responder(r);
  if (r.tecnico) await registrarServidor(supabase, { evento: "arca", mensaje: `No salió el comprobante: ${r.tecnico}`, pantalla: "/panel/ventas" });
  return responder({ error: r.error }, r.estado);
}
