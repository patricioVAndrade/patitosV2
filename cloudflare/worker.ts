// Entrada del Worker de Cloudflare: el programa que arma OpenNext (.open-next/worker.js) envuelto con
// la caché de la tienda (src/lib/cacheTienda.ts). Las páginas de la tienda se guardan ya armadas con la
// versión del catálogo; mientras no cambie, se mandan las guardadas sin volver a armarlas.
// Sin las claves (por ejemplo en pruebas), o si algo falla, se arma la página como siempre.
// @ts-ignore: lo arma `opennextjs-cloudflare build`
import handler from "../.open-next/worker.js";
import { claveCache, esCacheable, esGuardable, paraGuardar, paraMandar } from "../src/lib/cacheTienda";

// los pone scripts/desplegar.mjs (wrangler --define) con las variables de la publicación
declare const __SUPABASE_URL__: string | undefined;
declare const __SUPABASE_ANON_KEY__: string | undefined;
declare const __SITIO_URL__: string | undefined;
declare const caches: { default: { match(r: Request): Promise<Response | undefined>; put(r: Request, res: Response): Promise<void> } };
type Contexto = { waitUntil(p: Promise<unknown>): void };
type Manejador = { fetch(req: Request, env: unknown, ctx: Contexto): Promise<Response> };

const SUPABASE = typeof __SUPABASE_URL__ !== "undefined" ? __SUPABASE_URL__ : undefined;
const ANON = typeof __SUPABASE_ANON_KEY__ !== "undefined" ? __SUPABASE_ANON_KEY__ : undefined;
const HOST_TIENDA = typeof __SITIO_URL__ !== "undefined" && __SITIO_URL__ ? new URL(__SITIO_URL__).hostname : undefined;

/** Si la caché no puede funcionar, la tienda anda igual (más lenta): queda en el registro, como mucho cada 10 minutos. */
let ultimoAviso = 0;
let ctxActual: Contexto | null = null;
function avisarFalla(mensaje: string) {
  if (Date.now() - ultimoAviso < 600_000) return;
  ultimoAviso = Date.now();
  const p = fetch(`${SUPABASE}/rest/v1/rpc/registrar_evento`, {
    method: "POST",
    headers: { apikey: ANON!, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p: { nivel: "aviso", origen: "servidor", evento: "cache_tienda", mensaje } }),
  }).catch(() => {});
  ctxActual?.waitUntil(p);
}

/** La versión del catálogo, preguntada como mucho cada 15 segundos por cada copia del programa. */
let version: { valor: string; hasta: number } | null = null;
let pidiendo: Promise<string | null> | null = null;
async function versionCatalogo(): Promise<string | null> {
  if (version && Date.now() < version.hasta) return version.valor;
  pidiendo ??= (async () => {
    try {
      const r = await fetch(`${SUPABASE}/rest/v1/rpc/version_catalogo`, {
        method: "POST", body: "{}",
        headers: { apikey: ANON!, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json" },
        signal: AbortSignal.timeout(3000),
      });
      if (!r.ok) { avisarFalla(`La base respondió ${r.status} al pedir la versión del catálogo`); return null; }
      const valor = (await r.json()) as unknown;
      if (typeof valor !== "string" || !valor) { avisarFalla("La versión del catálogo vino vacía"); return null; }
      version = { valor, hasta: Date.now() + 15_000 };
      return valor;
    } catch (e) {
      avisarFalla(`No se pudo pedir la versión del catálogo: ${e instanceof Error ? e.message : e}`);
      return null;
    } finally {
      pidiendo = null;
    }
  })();
  return pidiendo;
}

export default {
  async fetch(req: Request, env: unknown, ctx: Contexto): Promise<Response> {
    const h = handler as Manejador;
    ctxActual = ctx;
    if (!SUPABASE || !ANON || !HOST_TIENDA || !esCacheable(req, HOST_TIENDA)) return h.fetch(req, env, ctx);
    const v = await versionCatalogo();
    if (!v) return h.fetch(req, env, ctx);
    const clave = new Request(claveCache(req, v));
    try {
      const guardada = await caches.default.match(clave);
      if (guardada) return paraMandar(guardada);
    } catch { /* sin caché: se arma */ }
    const res = await h.fetch(req, env, ctx);
    if (esGuardable(res)) {
      const [paraNavegador, paraCache] = res.body ? res.body.tee() : [null, null];
      ctx.waitUntil(caches.default.put(clave, paraGuardar(new Response(paraCache, res))).catch(() => {}));
      const r = new Response(paraNavegador, res);
      r.headers.set("x-cache-tienda", "MISS");
      return r;
    }
    return res;
  },
};
