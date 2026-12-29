// Precios para la góndola: hojas A4 con cartelitos (nombre, precio grande, PB y fecha) para recortar
// y poner en portaprecios. `componer()` decide dónde va cada texto; con eso se dibujan el PDF y la
// vista previa, así lo que se ve es lo que sale.
import { moneda } from "./formato";

export type Medida = { ancho: number; alto: number }; // mm del papel que entra en el portaprecio
export const MEDIDAS = {
  chico: { nombre: "Chico", ancho: 60, alto: 30 },
  mediano: { nombre: "Mediano", ancho: 80, alto: 40 },
  grande: { nombre: "Grande", ancho: 100, alto: 50 },
} as const satisfies Record<string, Medida & { nombre: string }>;
export type ClaveMedida = keyof typeof MEDIDAS;

const LIMITES = { ancho: [35, 200], alto: [18, 200] } as const;
/** La medida escrita a mano, dentro de lo que entra en la hoja y se puede leer. */
export function medidaValida(m: Medida): Medida {
  const entre = (n: number, [min, max]: readonly [number, number]) => Math.min(max, Math.max(min, Math.round((Number(n) || min) * 10) / 10));
  return { ancho: entre(m.ancho, LIMITES.ancho), alto: entre(m.alto, LIMITES.alto) };
}

const A4 = { corto: 210, largo: 297, margen: 5 }; // el margen que casi todas las impresoras respetan
export type Hoja = { acostada: boolean; ancho: number; alto: number; cols: number; filas: number; mx: number; my: number };

/** Cómo entran más cartelitos: con la hoja parada o acostada. Van pegados, para cortar una sola vez. */
export function armarHoja(m: Medida): Hoja {
  const probar = (acostada: boolean): Hoja => {
    const ancho = acostada ? A4.largo : A4.corto, alto = acostada ? A4.corto : A4.largo;
    const cols = Math.floor((ancho - 2 * A4.margen + 0.01) / m.ancho), filas = Math.floor((alto - 2 * A4.margen + 0.01) / m.alto);
    return { acostada, ancho, alto, cols, filas, mx: (ancho - cols * m.ancho) / 2, my: (alto - filas * m.alto) / 2 };
  };
  const parada = probar(false), acostada = probar(true);
  return acostada.cols * acostada.filas > parada.cols * parada.filas ? acostada : parada;
}
export const cartelesPorHoja = (h: Hoja) => h.cols * h.filas;

export type Cartel = { sku: string; nombre: string; precio: number; antes: number | null };
export type OpcionesCartel = { pb: boolean; fecha: string | null };
export type Texto = { texto: string; x: number; y: number; tam: number; negrita: boolean; lado: "izq" | "centro" | "der"; tachado?: number; blanco?: boolean };
export type Composicion = { textos: Texto[]; fondos: { x: number; y: number; ancho: number; alto: number }[] };
/** Ancho en mm de un texto en Helvetica/Arial, con el tamaño de letra también en mm. */
export type Medir = (texto: string, tam: number, negrita: boolean) => number;

const CAPITAL = 0.72; // alto de los números respecto del tamaño de letra
const tope = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Las letras del PDF son las de Windows (Latin-1): las comillas de pulgadas y los guiones raros se cambian. */
export function textoImprimible(t: string): string {
  return t.normalize("NFC").replace(/[″“”]/g, '"').replace(/[′‘’]/g, "'").replace(/[–—]/g, "-").replace(/…/g, "...")
    .replace(/[^\x20-\x7e\xa1-\xff]/g, " ").replace(/\s+/g, " ").trim();
}

/** Parte el nombre en renglones; null si no entra en `max`. */
function partir(texto: string, ancho: number, max: number, tam: number, medir: Medir): string[] | null {
  const r: string[] = [];
  let actual = "";
  for (const palabra of texto.split(" ")) {
    const junto = actual ? `${actual} ${palabra}` : palabra;
    if (medir(junto, tam, true) <= ancho) { actual = junto; continue; }
    if (actual) r.push(actual);
    if (medir(palabra, tam, true) > ancho) return null;
    actual = palabra;
  }
  if (actual) r.push(actual);
  return r.length <= max ? r : null;
}

function acortar(texto: string, ancho: number, tam: number, medir: Medir): string {
  let t = texto;
  while (t.length > 1 && medir(`${t}...`, tam, true) > ancho) t = t.slice(0, -1).trimEnd();
  return `${t}...`;
}

export function componer(c: Cartel, m: Medida, op: OpcionesCartel, medir: Medir): Composicion {
  const pad = tope(m.alto * 0.06, 1.4, 4), w = m.ancho - 2 * pad, centro = m.ancho / 2;
  const textos: Texto[] = [], fondos: Composicion["fondos"] = [];

  // nombre: hasta dos renglones; si no entra se achica un poco, y recién después se corta
  const nombre = textoImprimible(c.nombre) || c.sku;
  const base = tope(m.alto * 0.115, 2.6, 7), max = m.alto >= 24 ? 2 : 1;
  let tam = base, renglones = partir(nombre, w, max, tam, medir);
  while (!renglones && tam > base * 0.72) { tam -= base * 0.04; renglones = partir(nombre, w, max, tam, medir); }
  if (!renglones) {
    renglones = [];
    let resto = nombre;
    while (renglones.length < max - 1) {
      let n = resto.length;
      while (n > 1 && medir(resto.slice(0, n), tam, true) > w) n--;
      const corte = resto.lastIndexOf(" ", n);
      const hasta = n < resto.length && corte > 0 ? corte : n;
      renglones.push(resto.slice(0, hasta).trim());
      resto = resto.slice(hasta).trim();
    }
    if (resto) renglones.push(medir(resto, tam, true) > w ? acortar(resto, w, tam, medir) : resto);
  }
  let y = pad;
  for (const r of renglones) {
    textos.push({ texto: r, x: centro, y: y + tam * 0.8, tam, negrita: true, lado: "centro" });
    y += tam * 1.12;
  }

  // abajo: PB a la izquierda y de cuándo es el precio a la derecha
  let piso = m.alto - pad;
  const chica = tope(m.alto * 0.065, 1.9, 3.2);
  if (op.pb) textos.push({ texto: c.sku, x: pad, y: piso, tam: chica, negrita: false, lado: "izq" });
  if (op.fecha) textos.push({ texto: op.fecha, x: m.ancho - pad, y: piso, tam: chica, negrita: false, lado: "der" });
  if (op.pb || op.fecha) piso -= chica * 1.1;

  // oferta: «OFERTA» en negro y el precio de antes tachado
  if (c.antes !== null && c.antes > c.precio) {
    const antes = `Antes $${numero(c.antes)}`;
    const t = Math.min(tope(m.alto * 0.095, 2.4, 5.5), w / (medir("OFERTA", 1, true) + medir(antes, 1, false) + 1.3)), aire = t * 0.35;
    const a1 = medir("OFERTA", t, true) + 2 * aire, a2 = medir(antes, t, false), x0 = centro - (a1 + t * 0.6 + a2) / 2;
    fondos.push({ x: x0, y: piso - t * 1.15, ancho: a1, alto: t * 1.15 });
    textos.push({ texto: "OFERTA", x: x0 + aire, y: piso - t * 0.22, tam: t, negrita: true, lado: "izq", blanco: true });
    textos.push({ texto: antes, x: x0 + a1 + t * 0.6, y: piso - t * 0.22, tam: t, negrita: false, lado: "izq", tachado: a2 });
    piso -= t * 1.4;
  }

  // el precio, lo más grande que entre en lo que queda
  const n = numero(c.precio), PESOS = 0.55;
  const lugar = piso - y;
  const ancho1 = medir(n, 1, true) + medir("$", PESOS, true) + 0.08;
  const grande = Math.min((lugar * 0.86) / CAPITAL, w / ancho1);
  const alto = grande * CAPITAL, abajo = y + (lugar + alto) / 2, x0 = centro - (grande * ancho1) / 2;
  textos.push({ texto: "$", x: x0, y: abajo - alto + grande * PESOS * CAPITAL, tam: grande * PESOS, negrita: true, lado: "izq" });
  textos.push({ texto: n, x: x0 + grande * ancho1, y: abajo, tam: grande, negrita: true, lado: "der" });
  return { textos, fondos };
}
const numero = (n: number) => moneda(n).replace(/[^\d.]/g, "");

const PT = 0.3528; // mm por punto

export async function pdfGondola(carteles: Cartel[], m: Medida, op: OpcionesCartel): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const h = armarHoja(m), n = cartelesPorHoja(h);
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: h.acostada ? "landscape" : "portrait" });
  const letra = (tam: number, negrita: boolean) => { doc.setFont("helvetica", negrita ? "bold" : "normal"); doc.setFontSize(tam / PT); };
  const medir: Medir = (t, tam, negrita) => { letra(tam, negrita); return doc.getTextWidth(t); };
  carteles.forEach((c, i) => {
    if (i && i % n === 0) doc.addPage();
    const x = h.mx + (i % h.cols) * m.ancho, y = h.my + Math.floor((i % n) / h.cols) * m.alto;
    doc.setDrawColor(170);
    doc.setLineWidth(0.1);
    doc.rect(x, y, m.ancho, m.alto);
    const { textos, fondos } = componer(c, m, op, medir);
    doc.setFillColor(0, 0, 0);
    for (const f of fondos) doc.rect(x + f.x, y + f.y, f.ancho, f.alto, "F");
    for (const t of textos) {
      letra(t.tam, t.negrita);
      doc.setTextColor(t.blanco ? 255 : 0);
      doc.text(t.texto, x + t.x, y + t.y, { align: t.lado === "izq" ? "left" : t.lado === "der" ? "right" : "center" });
      if (t.tachado) {
        doc.setDrawColor(0);
        doc.setLineWidth(t.tam * 0.07);
        doc.line(x + t.x, y + t.y - t.tam * 0.27, x + t.x + t.tachado, y + t.y - t.tam * 0.27);
      }
    }
  });
  return doc.output("blob");
}

// ------------------------------------------------------------------ lo guardado en el equipo
export const CLAVE_GONDOLA = "patitos.gondola";
const CLAVE_ENVIO = "patitos.gondola.agregar";
const CLAVE_IMPRESOS = "patitos.gondola.impresos";

/** Manda artículos (desde Artículos) a la pantalla de precios para la góndola. */
export function mandarAGondola(ids: string[]) {
  try { localStorage.setItem(CLAVE_ENVIO, JSON.stringify([...new Set([...leer<string[]>(CLAVE_ENVIO, []), ...ids])])); } catch { /* sin espacio: no pasa nada */ }
}
export function tomarEnvioGondola(): string[] {
  const ids = leer<string[]>(CLAVE_ENVIO, []);
  try { localStorage.removeItem(CLAVE_ENVIO); } catch { /* nada */ }
  return ids;
}

/** Con qué precio se imprimió cada artículo la última vez, para avisar cuando cambia. */
export type Impresos = Record<string, { precio: number; antes: number | null }>;
export const leerImpresos = () => leer<Impresos>(CLAVE_IMPRESOS, {});
export function guardarImpresos(i: Impresos) {
  try { localStorage.setItem(CLAVE_IMPRESOS, JSON.stringify(i)); } catch { /* sin espacio: no avisa, nada más */ }
}
export const cambioPrecio = (antes: Impresos[string], hoy: { precio: number | null; antes: number | null }) =>
  hoy.precio !== null && (hoy.precio !== antes.precio || hoy.antes !== antes.antes);

function leer<T>(clave: string, si: T): T {
  try { return (JSON.parse(localStorage.getItem(clave) ?? "null") as T | null) ?? si; } catch { return si; }
}
