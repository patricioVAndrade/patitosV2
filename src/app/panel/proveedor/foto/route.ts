// Baja la foto de un artículo de la web del proveedor (por ahora Coronel) para que el panel la
// pueda comprimir y ponerle la marca de agua. Sólo personal del local y sólo del servidor de fotos
// del proveedor: no es un «proxy» abierto. (Coronel sirve las fotos en el puerto 70: en
// Cloudflare eso necesita la opción allow_custom_ports de wrangler.jsonc.)
import { NextResponse, type NextRequest } from "next/server";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { registrarServidor } from "@/lib/registroServidor";
import { CORONEL } from "@/lib/proveedores/coronel";
import { DYG } from "@/lib/proveedores/dyg";

const PERMITIDOS = new Set<string>([CORONEL.hostFotos, DYG.hostFotos]);
const MAXIMO = 8 * 1024 * 1024;

export async function GET(req: NextRequest) {
  const supabase = await supabaseServidor();
  const { data: esStaff } = await supabase.rpc("es_staff");
  if (!esStaff) return new NextResponse("Sin permiso", { status: 403 });

  let url: URL;
  try {
    url = new URL(req.nextUrl.searchParams.get("url") ?? "");
  } catch {
    return new NextResponse("Dirección inválida", { status: 400 });
  }
  if (url.protocol !== "https:" || !PERMITIDOS.has(url.hostname) || url.username || url.password) {
    return new NextResponse("Sólo fotos del proveedor", { status: 400 });
  }
  // de DyG, sólo sus fotos temporales del catálogo (el resto de su servidor no tiene nada que ver)
  if (url.hostname === DYG.hostFotos && !/^\/scriptcase\/tmp\/[\w.-]+\.(jpe?g|png|gif|webp)$/i.test(url.pathname)) {
    return new NextResponse("Sólo fotos del proveedor", { status: 400 });
  }

  // Su servidor de fotos también responde sin cifrar en el mismo puerto (el navegador las carga de las dos
  // formas): si por https no se puede, se prueba así. Las redirecciones se siguen a mano, sólo dentro del
  // mismo servidor de fotos («error» no se puede usar en Cloudflare sin otra opción de compatibilidad).
  const pedir = async (inicio: URL): Promise<Response> => {
    let u = inicio;
    for (let saltos = 0; saltos < 4; saltos++) {
      const r = await fetch(u, { headers: { "User-Agent": "Mozilla/5.0 (PatitosBebe panel interno)", Accept: "image/*" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
      const destino = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (!destino) return r;
      const siguiente = new URL(destino, u);
      if (!PERMITIDOS.has(siguiente.hostname) || !/^https?:$/.test(siguiente.protocol)) return r;
      u = siguiente;
    }
    throw new Error("demasiadas redirecciones");
  };
  const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);
  const sinCifrar = new URL(url);
  sinCifrar.protocol = "http:";
  let r: Response;
  try {
    r = await pedir(url);
    // 525/526: Cloudflare no acepta el certificado de su servidor (el navegador sí): se pide sin cifrar
    if (r.status >= 520 && r.status <= 530) r = await pedir(sinCifrar);
  } catch (e1) {
    try {
      r = await pedir(sinCifrar);
    } catch (e2) {
      await registrarServidor(supabase, { nivel: "aviso", evento: "foto_proveedor", mensaje: `El proveedor no respondió al pedir una foto (${motivo(e1)} / ${motivo(e2)})`, detalle: { url: url.toString() } });
      return new NextResponse(`El proveedor no respondió (${motivo(e1)} / ${motivo(e2)})`, { status: 502 });
    }
  }
  if (!r.ok) return new NextResponse(`No hay foto (el proveedor respondió ${r.status})`, { status: 404 });
  const bytes = await r.arrayBuffer();
  if (bytes.byteLength > MAXIMO) return new NextResponse("Foto demasiado grande", { status: 413 });
  // se mira el contenido, no sólo lo que dice el servidor (a veces las manda como «application/octet-stream»)
  const tipo = tipoImagen(new Uint8Array(bytes.slice(0, 12)));
  if (!tipo) return new NextResponse(`No hay foto (llegó «${(r.headers.get("content-type") ?? "sin tipo").slice(0, 40)}», ${bytes.byteLength} bytes)`, { status: 404 });
  return new NextResponse(bytes, { headers: { "Content-Type": tipo, "Cache-Control": "private, max-age=3600" } });
}

/** JPEG, PNG, GIF o WebP por sus primeros bytes; null si no es una imagen. */
function tipoImagen(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}
