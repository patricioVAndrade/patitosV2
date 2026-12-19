// La web de clientes de DyG Juguetes y Regalos (una aplicación hecha con ScriptCase).
//
// · No deja consultar desde otro sitio (no tiene CORS), así que la consulta la hace nuestro servidor,
//   entrando con el usuario y la contraseña del local (secretos DYG_USUARIO y DYG_CLAVE en Cloudflare).
// · Entrar: GET /DyG/app_Login/ (da la cookie de sesión y el csrf_token) y POST del mismo formulario
//   con login, pswd y nmgp_opcao=alterar.
// · Buscar: POST /DyG/CatalogoArticulos/CatalogoArticulos.php con search_fld (busca en el código y en
//   la descripción). Cada artículo trae código de 6 cifras ("014844"), descripción, precio de lista
//   (sin el 10% de la factura) y foto (un archivo temporal que se puede bajar sin la sesión).
// · No tiene códigos de barras: no los muestra ni se puede buscar por ellos.
// · Las páginas vienen en ISO-8859-1.
import type { ArticuloCoronel } from "./coronel";

export const DYG = { origen: "https://dyg.ddns.net", hostFotos: "dyg.ddns.net" } as const;

/**
 * El descuento de la factura de DyG («D/R»): el precio de la web es el «P.Unit.» de la factura y el costo
 * («P.U. Final») es ese precio menos este descuento (fue 10% en todas las facturas que vimos).
 */
export const DESCUENTO_DYG = 0.1;

/** Un artículo de la web de DyG, con la misma forma que los de Coronel para usar las mismas pantallas. */
export type ArticuloDyg = ArticuloCoronel;

/** "014844" o "14844" → "14844" (como viene en la factura y como lo guardamos). */
export const codigoDyg = (codigo: string) => {
  const d = codigo.replace(/\D/g, "");
  return d ? String(Number(d)) : "";
};
/** Cómo lo busca la web: 6 cifras con ceros adelante. */
export const codigoWebDyg = (codigo: string) => codigoDyg(codigo).padStart(6, "0");

const texto = (html: string) =>
  html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/\s+/g, " ").trim();

/** "P. Lista: $ 33 252,48" → 33252.48 */
export function precioDyg(t: string): number | null {
  const m = t.replace(/\s+/g, "").match(/(\d[\d.]*)(?:,(\d+))?$/);
  if (!m) return null;
  const n = Number(`${m[1]!.replace(/\./g, "")}.${m[2] ?? "0"}`);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

/**
 * Los artículos de una página de resultados del catálogo. De una sola pasada por campo: una búsqueda amplia
 * («A») trae miles de artículos y varios MB de HTML.
 */
export function leerCatalogoDyg(html: string, origen: string = DYG.origen): ArticuloDyg[] {
  const campos = new Map<string, Record<string, string>>();
  for (const m of html.matchAll(/id="id_sc_field_(descripcioncodigo|descripcioncatalogo|precioventa)_(\d+)"[^>]*>(?:\s*<span[^>]*>)?([^<]*)/g)) {
    const c = campos.get(m[2]!) ?? {};
    c[m[1]!] ??= texto(m[3]!);
    campos.set(m[2]!, c);
  }
  // la foto grande está en el link (nm_mostra_img('…', alto, ancho)); si no, la miniatura
  const fotos = new Map<string, string>();
  for (const m of html.matchAll(/id="id_sc_field_fot_foto_(\d+)"/g)) {
    const resto = html.slice(m.index!, m.index! + 1500);
    const fin = resto.indexOf("</span></span>");
    const trozo = fin > 0 ? resto.slice(0, fin) : resto.slice(0, 600);
    const ruta = trozo.match(/nm_mostra_img\('([^']+)'/)?.[1] ?? trozo.match(/<img[^>]*src="([^"]+)"/)?.[1];
    if (ruta && !fotos.has(m[1]!)) fotos.set(m[1]!, ruta);
  }
  const out: ArticuloDyg[] = [];
  const vistos = new Set<string>();
  for (const [n, c] of campos) {
    const codigo = codigoDyg((c.descripcioncodigo ?? "").replace(/^.*?:/, ""));
    if (!codigo || vistos.has(codigo)) continue;
    vistos.add(codigo);
    const ruta = fotos.get(n);
    const foto = ruta && /^\/scriptcase\/tmp\/[\w.-]+\.(jpe?g|png|gif|webp)$/i.test(ruta) ? [new URL(ruta, origen).toString()] : [];
    out.push({ codigo, nombre: (c.descripcioncatalogo ?? "").toUpperCase(), marca: null, rubro: null, precioLista: precioDyg(c.precioventa ?? ""), barras: [], fotos: foto, modelos: [], fuente: "dyg" });
  }
  return out;
}

/**
 * Un formulario en ISO-8859-1, como lo manda el navegador en una página de DyG. Con URLSearchParams
 * (UTF-8) la «Ñ» llega como dos letras raras y «MUÑECA» no encuentra nada.
 */
export function formularioLatin1(datos: Record<string, string>): string {
  const cod = (t: string) => [...t].map((ch) => {
    if (/[A-Za-z0-9*\-._]/.test(ch)) return ch;
    if (ch === " ") return "+";
    const n = ch.charCodeAt(0);
    return n < 256 ? `%${n.toString(16).toUpperCase().padStart(2, "0")}` : "%3F";
  }).join("");
  return Object.entries(datos).map(([k, v]) => `${cod(k)}=${cod(v)}`).join("&");
}

/** El formulario de entrada: los campos ocultos (csrf_token, script_case_init…) para mandarlos de vuelta. */
export function camposLoginDyg(html: string): Record<string, string> | null {
  const form = html.match(/<form[^>]*name=["']?F1["']?[^>]*>([\s\S]*?)<\/form>/i)?.[1];
  if (!form || !/name=["']?login["']?/i.test(form)) return null;
  const campos: Record<string, string> = {};
  for (const i of form.matchAll(/<input[^>]*type=["']?hidden["']?[^>]*>/gi)) {
    const nombre = i[0].match(/name=["']([^"']+)["']/i)?.[1];
    if (!nombre) continue;
    campos[nombre] = i[0].match(/value=["']([^"']*)["']/i)?.[1] ?? "";
  }
  return campos;
}

type Pedir = (url: string, init?: RequestInit) => Promise<Response>;

/** Una sesión en la web de DyG: guarda las cookies entre pedidos. */
export class SesionDyg {
  private cookies = new Map<string, string>();
  constructor(private pedir: Pedir = fetch, private origen: string = DYG.origen) {}

  private async ir(ruta: string, init: RequestInit = {}): Promise<{ r: Response; html: string }> {
    const headers = new Headers(init.headers);
    headers.set("User-Agent", "Mozilla/5.0 (PatitosBebe panel interno)");
    if (this.cookies.size) headers.set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    let url = new URL(ruta, this.origen).toString();
    let r: Response = await this.pedir(url, { ...init, headers, redirect: "manual", signal: init.signal ?? AbortSignal.timeout(25_000) });
    for (let saltos = 0; ; saltos++) {
      for (const c of r.headers.getSetCookie?.() ?? (r.headers.get("set-cookie") ? [r.headers.get("set-cookie")!] : [])) {
        const [par] = c.split(";");
        const i = par!.indexOf("=");
        if (i > 0) this.cookies.set(par!.slice(0, i).trim(), par!.slice(i + 1).trim());
      }
      const destino = r.status >= 300 && r.status < 400 ? r.headers.get("location") : null;
      if (!destino || saltos >= 4) break;
      const u = new URL(destino, url);
      if (u.origin !== new URL(this.origen).origin) break;
      url = u.toString();
      headers.set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
      r = await this.pedir(url, { headers, redirect: "manual", signal: AbortSignal.timeout(25_000) });
    }
    const html = new TextDecoder("iso-8859-1").decode(await r.arrayBuffer());
    return { r, html };
  }

  /** Entra con el usuario del local. Tira un error claro si no se pudo. */
  async entrar(usuario: string, clave: string) {
    const { html } = await this.ir("/DyG/app_Login/");
    const campos = camposLoginDyg(html);
    if (!campos) throw new Error("La página de entrada de DyG cambió o no respondió");
    const cuerpo = formularioLatin1({ ...campos, nmgp_opcao: "alterar", login: usuario, pswd: clave });
    const { html: despues } = await this.ir("/DyG/app_Login/", {
      method: "POST", body: cuerpo, headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    if (/name=["']?pswd["']?/i.test(despues) && /(inv[aá]lid|incorrect|no autorizado|error)/i.test(texto(despues))) {
      throw new Error("DyG no aceptó el usuario o la contraseña (revisá los secretos DYG_USUARIO y DYG_CLAVE)");
    }
    // abrir el menú termina de armar la sesión (como cuando se entra desde el navegador)
    await this.ir("/DyG/MenuIntranet/");
  }

  /** Busca por código o por texto. */
  async buscar(q: string): Promise<ArticuloDyg[]> {
    const { html } = await this.ir("/DyG/CatalogoArticulos/CatalogoArticulos.php", {
      method: "POST", body: formularioLatin1({ search_fld: q }), headers: { "Content-Type": "application/x-www-form-urlencoded" },
    });
    if (/usuario no autorizado/i.test(html)) throw new Error("DyG no dejó buscar: revisá el usuario y la contraseña (secretos DYG_USUARIO y DYG_CLAVE)");
    return leerCatalogoDyg(html, this.origen);
  }

  /**
   * La página de una búsqueda tal cual (ISO-8859-1), sin leerla: para las búsquedas amplias (todo el catálogo),
   * que pesan varios MB y las lee el navegador. Puede tardar más de un minuto.
   */
  async buscarCrudo(q: string): Promise<Response> {
    const headers = new Headers({ "User-Agent": "Mozilla/5.0 (PatitosBebe panel interno)", "Content-Type": "application/x-www-form-urlencoded" });
    headers.set("Cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    const r = await this.pedir(new URL("/DyG/CatalogoArticulos/CatalogoArticulos.php", this.origen).toString(), {
      method: "POST", body: formularioLatin1({ search_fld: q }), headers, redirect: "manual", signal: AbortSignal.timeout(180_000),
    });
    if (!r.ok || !r.body) throw new Error(`DyG respondió ${r.status}`);
    return r;
  }

  /** El artículo con ese código, o null si la web no lo muestra (sin stock u oculto). */
  async articulo(codigo: string): Promise<ArticuloDyg | null> {
    const lista = await this.buscar(codigoWebDyg(codigo));
    return lista.find((a) => a.codigo === codigoDyg(codigo)) ?? null;
  }
}
