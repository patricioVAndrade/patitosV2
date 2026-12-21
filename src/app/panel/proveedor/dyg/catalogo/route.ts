// Una búsqueda amplia en la web de DyG (para armar el catálogo completo), devuelta tal cual (ISO-8859-1):
// la lee el navegador, porque son varios MB y leerla acá se pasaría del tiempo de CPU de Cloudflare.
// DyG puede tardar más de un minuto: mientras tanto se mandan espacios para que no se corte la conexión.
// Sólo para el personal. Body: { texto: string }.
import { NextResponse, type NextRequest } from "next/server";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { registrarServidor } from "@/lib/registroServidor";
import { SesionDyg } from "@/lib/proveedores/dyg";
import { secretoDyg } from "@/lib/proveedores/dygServidor";

export async function POST(req: NextRequest) {
  const supabase = await supabaseServidor();
  const { data: esStaff } = await supabase.rpc("es_staff");
  if (!esStaff) return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  const usuario = secretoDyg("DYG_USUARIO"), clave = secretoDyg("DYG_CLAVE");
  if (!usuario || !clave) {
    return NextResponse.json({ error: "Falta cargar el usuario y la contraseña de DyG en Cloudflare (DYG_USUARIO y DYG_CLAVE)" }, { status: 503 });
  }
  const cuerpo = (await req.json().catch(() => null)) as { texto?: unknown } | null;
  const texto = typeof cuerpo?.texto === "string" ? cuerpo.texto.trim().slice(0, 30) : "";
  if (!texto) return NextResponse.json({ error: "Nada para buscar" }, { status: 400 });

  const sesion = new SesionDyg();
  try {
    await sesion.entrar(usuario, clave);
  } catch (e) {
    await registrarServidor(supabase, { evento: "dyg", mensaje: `No se pudo entrar a la web de DyG (catálogo): ${e instanceof Error ? e.message : e}`, detalle: e });
    return NextResponse.json({ error: `No se pudo entrar a la web de DyG: ${e instanceof Error ? e.message : e}` }, { status: 502 });
  }

  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const w = writable.getWriter();
  const espacio = new Uint8Array([32]);
  void (async () => {
    const latido = setInterval(() => { void w.write(espacio).catch(() => {}); }, 10_000);
    try {
      await w.write(espacio);
      const r = await sesion.buscarCrudo(texto);
      clearInterval(latido);
      const lector = r.body!.getReader();
      for (;;) {
        const { done, value } = await lector.read();
        if (done) break;
        await w.write(value);
      }
      // marca de fin: si la conexión se corta antes, el navegador lo sabe
      await w.write(new TextEncoder().encode("<!--fin-catalogo-dyg-->"));
    } catch (e) {
      await registrarServidor(supabase, { evento: "dyg", mensaje: `Falló el catálogo de DyG («${texto}»): ${e instanceof Error ? e.message : e}`, detalle: e });
      await w.write(new TextEncoder().encode(`<!--error-catalogo-dyg:${e instanceof Error ? e.message : e}-->`)).catch(() => {});
    } finally {
      clearInterval(latido);
      await w.close().catch(() => {});
    }
  })();
  return new Response(readable, { headers: { "Content-Type": "text/html; charset=iso-8859-1", "Cache-Control": "no-store" } });
}
