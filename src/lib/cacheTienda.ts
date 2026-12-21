// Caché de las páginas de la tienda en Cloudflare (lo usa cloudflare/worker.ts).
// Cada página se guarda ya armada junto con la «versión del catálogo» (supabase: version_catalogo()),
// que cambia con cualquier cambio en lo que muestra la tienda: mientras no cambie, se sirve la guardada.

/** Lo que va a la caché: sólo la tienda (no el panel), y sólo pedidos que no cambian nada. */
export function esCacheable(req: Request, hostTienda: string): boolean {
  if (req.method !== "GET") return false;
  const u = new URL(req.url);
  if (u.hostname !== hostTienda) return false;
  const p = u.pathname;
  if (p.startsWith("/_next/") || p.startsWith("/panel") || p.startsWith("/auth") || p.startsWith("/ingresar")) return false;
  if (p.startsWith("/api/") && p !== "/api/catalogo") return false;
  return true;
}

/** Los encabezados con los que Next decide qué parte de la página manda (navegación dentro de la tienda). */
const ENCABEZADOS_NEXT = ["rsc", "next-router-prefetch", "next-router-segment-prefetch", "next-router-state-tree", "next-url"];

/** Un número corto que identifica un texto (no hace falta que sea seguro, sólo que no se repita). */
function resumen(texto: string): string {
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 + c, 2246822519);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

/** La clave en la caché: la dirección, la versión del catálogo y lo que pidió Next. */
export function claveCache(req: Request, version: string): string {
  const u = new URL(req.url);
  const next = ENCABEZADOS_NEXT.map((h) => `${h}=${req.headers.get(h) ?? ""}`).join("&");
  u.searchParams.set("__v", version);
  u.searchParams.set("__n", resumen(next));
  return u.toString();
}

/** Lo que se guarda: respuestas buenas, sin cookies, de página o datos. */
export function esGuardable(res: Response): boolean {
  if (res.status !== 200 || res.headers.has("set-cookie")) return false;
  const tipo = res.headers.get("content-type") ?? "";
  return /text\/html|text\/x-component|application\/json|application\/xml|text\/xml/.test(tipo);
}

/** Cuánto vale lo guardado aunque no cambie el catálogo (por las dudas). */
export const DURACION_CACHE = 6 * 60 * 60;

/** La copia que se guarda: con duración para Cloudflare, y lo que le decía al navegador aparte. */
export function paraGuardar(res: Response): Response {
  const copia = new Response(res.body, res);
  copia.headers.set("x-cc-original", res.headers.get("cache-control") ?? "");
  copia.headers.set("x-vary-original", res.headers.get("vary") ?? "");
  copia.headers.set("cache-control", `public, max-age=${DURACION_CACHE}`);
  copia.headers.delete("vary");
  return copia;
}

/** La guardada, como se la manda al navegador (con lo que le decía Next: que no la guarde él). */
export function paraMandar(guardada: Response): Response {
  const r = new Response(guardada.body, guardada);
  const cc = r.headers.get("x-cc-original");
  const vary = r.headers.get("x-vary-original");
  if (cc) r.headers.set("cache-control", cc); else r.headers.delete("cache-control");
  if (vary) r.headers.set("vary", vary);
  r.headers.delete("x-cc-original");
  r.headers.delete("x-vary-original");
  r.headers.delete("age");
  r.headers.delete("cf-cache-status");
  r.headers.set("x-cache-tienda", "HIT");
  return r;
}
