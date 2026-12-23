// Pagos recibidos en Mercado Pago. Solo consulta (GET) y solo para el personal; no se guarda nada.
// La clave es el secreto MERCADOPAGO_ACCESS_TOKEN de Cloudflare: nunca sale del servidor (docs/CLOUDFLARE.md).
import { NextResponse, type NextRequest } from "next/server";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { registrarServidor } from "@/lib/registroServidor";
import { cuentaDeLaClave, pagosRecibidos } from "@/lib/mercadoPago";

export const dynamic = "force-dynamic";
const POR_PAGINA = 50; // lo máximo que da Mercado Pago por pedido
const PAGINAS = 6;

const responder = (cuerpo: unknown, status = 200) => NextResponse.json(cuerpo, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(req: NextRequest) {
  const supabase = await supabaseServidor();
  const { data: esStaff } = await supabase.rpc("es_staff");
  if (!esStaff) return responder({ error: "Tenés que entrar con tu cuenta del local." }, 401);

  const desde = req.nextUrl.searchParams.get("desde") ?? "";
  const hasta = req.nextUrl.searchParams.get("hasta") ?? "";
  const dias = (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;
  if (!/^\d{4}-\d\d-\d\d$/.test(desde) || !/^\d{4}-\d\d-\d\d$/.test(hasta) || !(dias >= 0 && dias <= 31)) {
    return responder({ error: "Elegí un período de hasta un mes." }, 400);
  }

  const clave = process.env.MERCADOPAGO_ACCESS_TOKEN?.trim();
  if (!clave) return responder({ sinConectar: true });
  const cuenta = cuentaDeLaClave(clave);
  if (!cuenta) return responder({ error: "La clave de Mercado Pago cargada en Cloudflare no parece un Access Token de producción." }, 502);

  try {
    const crudos: unknown[] = [];
    let total = 0;
    for (let p = 0; p < PAGINAS; p++) {
      const url = new URL("https://api.mercadopago.com/v1/payments/search");
      url.search = new URLSearchParams({
        sort: "date_created", criteria: "desc", range: "date_created",
        begin_date: `${desde}T00:00:00.000-03:00`, end_date: `${hasta}T23:59:59.999-03:00`,
        limit: String(POR_PAGINA), offset: String(p * POR_PAGINA),
      }).toString();
      const r = await fetch(url, { headers: { Authorization: `Bearer ${clave}` }, cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (r.status === 401 || r.status === 403) {
        return responder({ error: "Mercado Pago no aceptó la clave: hay que renovarla y volver a cargarla en Cloudflare." }, 502);
      }
      if (!r.ok) throw new Error(`Mercado Pago respondió ${r.status}`);
      const d = (await r.json()) as { results?: unknown[]; paging?: { total?: number } };
      const lote = Array.isArray(d.results) ? d.results : [];
      crudos.push(...lote);
      total = d.paging?.total ?? crudos.length;
      if (lote.length < POR_PAGINA || crudos.length >= total) break;
    }
    return responder({ pagos: pagosRecibidos(crudos, cuenta), incompleto: crudos.length < total });
  } catch (e) {
    await registrarServidor(supabase, { evento: "mercado_pago", mensaje: `No se pudieron consultar los pagos: ${(e as Error).message}`, pantalla: "/panel/mercado-pago" });
    return responder({ error: "Mercado Pago no respondió. Probá de nuevo en un rato." }, 502);
  }
}
