// Baja la foto de un artículo de la web del proveedor (por ahora Coronel) para que el panel la
// pueda comprimir y ponerle la marca de agua. Sólo personal del local y sólo del servidor de fotos
// del proveedor: no es un «proxy» abierto. (Coronel sirve las fotos en el puerto 70: en
// Cloudflare eso necesita la opción allow_custom_ports de wrangler.jsonc.)
import { NextResponse, type NextRequest } from "next/server";
import { supabaseServidor } from "@/lib/supabase/servidor";
import { CORONEL } from "@/lib/proveedores/coronel";

const PERMITIDOS = new Set([CORONEL.hostFotos]);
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

  // Su servidor de fotos también responde sin cifrar en el mismo puerto (el navegador las carga de las dos
  // formas). Si por https no se puede (p. ej. el certificado no le sirve al servidor de Cloudflare), se
  // prueba así: son fotos públicas de productos, y igual se controla que sea una imagen y su tamaño.
  // redirect «manual»: si el servidor manda a otro lado, no se sigue (queda como respuesta 3xx y se descarta
  // abajo). En Cloudflare «error» no se puede usar sin otra opción de compatibilidad.
  const pedir = (u: URL) => fetch(u, { headers: { "User-Agent": "PatitosBebe/1.0 (panel interno)" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  let r: Response;
  try {
    r = await pedir(url);
  } catch (e1) {
    try {
      const sinCifrar = new URL(url);
      sinCifrar.protocol = "http:";
      r = await pedir(sinCifrar);
    } catch (e2) {
      const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);
      return new NextResponse(`El proveedor no respondió (${motivo(e1)} / ${motivo(e2)})`, { status: 502 });
    }
  }
  const tipo = r.headers.get("content-type") ?? "";
  if (!r.ok || !tipo.startsWith("image/")) return new NextResponse("No hay foto", { status: 404 });
  const bytes = await r.arrayBuffer();
  if (bytes.byteLength > MAXIMO) return new NextResponse("Foto demasiado grande", { status: 413 });
  return new NextResponse(bytes, { headers: { "Content-Type": tipo, "Cache-Control": "private, max-age=3600" } });
}
