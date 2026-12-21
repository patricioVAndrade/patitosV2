// Lee fotos de facturas con un modelo de IA con visión de Cloudflare Workers AI (incluido en la
// cuenta de Cloudflare, con un cupo gratis por día). Solo para el personal. Las fotos no se guardan:
// se mandan al modelo y se devuelve lo que leyó; la revisión y la carga pasan en el navegador.
import { NextResponse, type NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { registrarServidor } from "@/lib/registroServidor";
import { ESQUEMA_IA, PEDIDO_IA, jsonDeRespuesta, type HojaLeida } from "@/lib/facturas/foto";

const MODELO = "@cf/qwen/qwen3.8-27b";
const MAX_FOTOS = 8; // hasta 4 hojas; una hoja con muchos renglones puede llegar partida en dos
const MAX_BYTES = 6 * 1024 * 1024;

type Ai = { run(modelo: string, entrada: Record<string, unknown>): Promise<unknown> };

function respuestaTexto(r: unknown): string {
  const x = r as { response?: unknown; choices?: { message?: { content?: unknown } }[] };
  const c = x?.choices?.[0]?.message?.content ?? x?.response;
  if (typeof c === "string") return c;
  if (c && typeof c === "object") return JSON.stringify(c);
  throw new Error("La IA respondió algo que no entiendo.");
}

async function leerHoja(ai: Ai, foto: File): Promise<HojaLeida> {
  const b64 = Buffer.from(await foto.arrayBuffer()).toString("base64");
  const entrada = {
    messages: [
      { role: "system", content: PEDIDO_IA },
      {
        role: "user",
        content: [
          { type: "text", text: "Transcribí esta factura al JSON pedido." },
          { type: "image_url", image_url: { url: `data:${foto.type || "image/jpeg"};base64,${b64}` } },
        ],
      },
    ],
    response_format: { type: "json_schema", json_schema: { name: "factura", schema: ESQUEMA_IA } },
    reasoning_effort: "low",
    temperature: 0,
    max_completion_tokens: 12000,
  };
  let r: unknown;
  try {
    r = await ai.run(MODELO, entrada);
  } catch (e) {
    const m = (e as Error).message ?? "";
    // Algunos modelos no aceptan el esquema: se reintenta pidiendo solo «un JSON»
    if (/response_format|json_schema|schema/i.test(m)) r = await ai.run(MODELO, { ...entrada, response_format: { type: "json_object" } });
    else throw e;
  }
  return jsonDeRespuesta(respuestaTexto(r));
}

export async function POST(req: NextRequest) {
  const supabase = await supabaseServidor();
  const { data: esStaff } = await supabase.rpc("es_staff");
  if (!esStaff) return NextResponse.json({ error: "Tenés que entrar con tu cuenta del local." }, { status: 401 });

  let ai: Ai | undefined;
  try {
    ai = (getCloudflareContext().env as unknown as { AI?: Ai }).AI;
  } catch { /* fuera de Cloudflare (desarrollo) */ }
  if (!ai) return NextResponse.json({ error: "La lectura de fotos funciona solo en la página publicada." }, { status: 501 });

  const fotos = (await req.formData()).getAll("fotos").filter((f): f is File => f instanceof File);
  if (!fotos.length) return NextResponse.json({ error: "No llegó ninguna foto." }, { status: 400 });
  if (fotos.length > MAX_FOTOS) return NextResponse.json({ error: `Hasta ${MAX_FOTOS} fotos por factura.` }, { status: 400 });
  if (fotos.some((f) => f.size > MAX_BYTES || !f.type.startsWith("image/"))) {
    return NextResponse.json({ error: "Alguna foto es muy grande o no es una imagen." }, { status: 400 });
  }

  try {
    const hojas: HojaLeida[] = [];
    for (const f of fotos) hojas.push(await leerHoja(ai, f)); // de a una: el orden de las hojas importa
    return NextResponse.json({ hojas });
  } catch (e) {
    const m = (e as Error).message ?? "";
    console.error("factura-foto", m);
    const detalle = m.slice(0, 160);
    await registrarServidor(supabase, { nivel: /4006|daily free allocation|neurons|3040|capacity|too many|rate limit/i.test(m) ? "aviso" : "error",
      evento: "factura_ia", mensaje: `La IA no pudo leer una factura: ${detalle}`, detalle: { error: e, fotos: fotos.map((f) => ({ tipo: f.type, kb: Math.round(f.size / 1024) })) } });
    // cupo diario gratis terminado (Cloudflare: 4006, «daily free allocation» de «neurons»)
    if (/4006|daily free allocation|neurons/i.test(m)) {
      return NextResponse.json({ error: `Se terminó el cupo gratis de lectura de hoy. Se renueva a las 21 h (hora de Argentina). (${detalle})` }, { status: 429 });
    }
    // muchos pedidos o sin capacidad en ese momento: es pasajero
    if (/3040|capacity|too many|rate limit/i.test(m)) {
      return NextResponse.json({ error: `La IA está ocupada en este momento. Probá de nuevo en un minuto. (${detalle})` }, { status: 503 });
    }
    // tardó demasiado (hoja con muchos renglones): el panel la vuelve a mandar partida en dos
    const demorada = /timeout|timed out|3046|3007|408|tiempo/i.test(m);
    return NextResponse.json({ error: `La IA no pudo leer la foto (${m.slice(0, 160)}). Probá de nuevo o con otra foto.`, demorada }, { status: 502 });
  }
}
