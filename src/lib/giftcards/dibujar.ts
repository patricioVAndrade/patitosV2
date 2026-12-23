// Dibuja una gift card (para verla en pantalla y para imprimir) y arma el PDF: dos por hoja A4, una arriba de la otra.
import { barrasCode128 } from "@/lib/code128";
import { moneda } from "@/lib/formato";
import { fechaVence, giftLinda } from "./codigo";
import { ALTO, ANCHO, disenoPorId } from "./disenos";
import type { GiftCard } from "@/lib/supabase/database.types";

export type DatosGift = Pick<GiftCard, "codigo" | "para" | "de" | "monto" | "vence" | "diseno">;

const TINTA = "#1f2a44";
const TITULO = '"Bagel Fat One", Fredoka, sans-serif';
const TEXTO = "Fredoka, sans-serif";
const PIE = ["Un solo uso, hasta", "la fecha indicada.", "Av. 9 de Julio 255,", "Coronel Moldes", "@patitosbebe"];

function imagen(src: string): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => mal(new Error("No se pudo cargar el dibujo de la gift card"));
    i.src = src;
  });
}
const cache = new Map<string, Promise<HTMLImageElement>>();
function unaVez(clave: string, src: () => string): Promise<HTMLImageElement> {
  let p = cache.get(clave);
  if (!p) { p = imagen(src()); p.catch(() => cache.delete(clave)); cache.set(clave, p); }
  return p;
}
const arteDe = (id: string) => unaVez(`arte ${id}`, () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ANCHO * 3}" height="${ALTO * 3}" viewBox="0 0 ${ANCHO} ${ALTO}">${disenoPorId(id).arte}</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
});

/** La tarjeta en un canvas. `escala`: 1 = 680 px de ancho; para imprimir, 2.6 (unos 250 puntos por pulgada). */
export async function dibujarGift(g: DatosGift, escala: number): Promise<HTMLCanvasElement> {
  const d = disenoPorId(g.diseno);
  const [arte, logo] = await Promise.all([
    arteDe(d.id), unaVez("logo", () => "/logo.png"),
    document.fonts.load(`40px ${TITULO}`), document.fonts.load(`600 24px ${TEXTO}`), document.fonts.load(`500 17px ${TEXTO}`), document.fonts.load(`14px ${TEXTO}`),
  ]);
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(ANCHO * escala);
  lienzo.height = Math.round(ALTO * escala);
  const c = lienzo.getContext("2d");
  if (!c) throw new Error("Este navegador no puede dibujar la gift card");
  c.scale(escala, escala);
  c.fillStyle = "#fff";
  c.fillRect(0, 0, ANCHO, ALTO);
  c.drawImage(arte, 0, 0, ANCHO, ALTO);
  c.drawImage(logo, d.logo.x, d.logo.y, d.logo.ancho, (d.logo.ancho * logo.naturalHeight) / logo.naturalWidth);
  c.textBaseline = "top";

  const renglones = (t: NonNullable<typeof d.sub>, fuente: string) => {
    c.font = fuente;
    c.fillStyle = t.color ?? TINTA;
    c.textAlign = t.centro ? "center" : "left";
    t.lineas.forEach((l, i) => c.fillText(l, t.x, t.y + i * t.tam * 1.05));
  };
  renglones(d.titulo, `${d.titulo.tam}px ${TITULO}`);
  if (d.sub) renglones(d.sub, d.sub.centro ? `${d.sub.tam}px ${TITULO}` : `500 ${d.sub.tam}px ${TEXTO}`);

  // los datos; lo que no se cargó queda con el renglón vacío para completarlo a mano
  const campo = (rotulo: string, valor: string, x: number, y: number, ancho: number, tam = 23) => {
    c.textAlign = "left";
    c.fillStyle = "#4a5266";
    c.font = `14px ${TEXTO}`;
    c.fillText(rotulo, x, y);
    c.fillStyle = TINTA;
    c.fillRect(x, y + 48, ancho, 2);
    if (!valor) return;
    do { c.font = `600 ${tam}px ${TEXTO}`; } while (c.measureText(valor).width > ancho && --tam > 9);
    c.textBaseline = "alphabetic";
    c.fillText(valor, x, y + 41);
    c.textBaseline = "top";
  };
  const { x, y, ancho } = d.campos;
  const izq = Math.round(ancho * 0.42) - 9;
  campo("Para", g.para ?? "", x, y, ancho);
  campo("De parte de", g.de ?? "", x, y + 60, ancho);
  campo("Vale por", moneda(g.monto), x, y + 120, izq, 25);
  campo("Válida hasta", fechaVence(g.vence), x + izq + 18, y + 120, ancho - izq - 18);

  // las barras van en puntos enteros, para que el lector las tome bien
  const { barras, modulos } = barrasCode128(g.codigo);
  const b = d.barras;
  const modulo = Math.max(1, Math.floor((b.ancho * escala) / (modulos + 20)));
  const bx = Math.round((b.x + b.ancho / 2) * escala - (modulos * modulo) / 2);
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = "#fff";
  c.fillRect(bx - 10 * modulo, Math.round(b.y * escala), (modulos + 20) * modulo, Math.round(b.alto * escala));
  c.fillStyle = "#000";
  for (const [desde, n] of barras) c.fillRect(bx + desde * modulo, Math.round(b.y * escala), n * modulo, Math.round(b.alto * escala));
  c.restore();
  c.fillStyle = "#000";
  c.textAlign = "center";
  c.font = "600 16px ui-monospace, Consolas, monospace";
  c.fillText(giftLinda(g.codigo), b.x + b.ancho / 2, b.y + b.alto + 5);

  c.textAlign = "left";
  c.fillStyle = d.pie.color ?? TINTA;
  c.font = `11px ${TEXTO}`;
  PIE.forEach((l, i) => c.fillText(l, d.pie.x, d.pie.y + i * 14.5));
  return lienzo;
}

/** Tamaño impreso, en mm: dos entran en una A4 con margen y marcas de corte. */
const W = 180, H = (W * ALTO) / ANCHO, MX = (210 - W) / 2, ARRIBA = [21, 159.5];

export async function pdfGiftCards(tarjetas: DatosGift[]): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  for (const [i, g] of tarjetas.entries()) {
    if (i && i % 2 === 0) doc.addPage();
    const y = ARRIBA[i % 2]!;
    doc.addImage((await dibujarGift(g, 2.6)).toDataURL("image/jpeg", 0.93), "JPEG", MX, y, W, H, undefined, "FAST");
    doc.setDrawColor(130);
    doc.setLineWidth(0.2);
    for (const [cx, dx] of [[MX, -1], [MX + W, 1]] as const) for (const [cy, dy] of [[y, -1], [y + H, 1]] as const) {
      doc.line(cx + dx * 1.2, cy, cx + dx * 5.2, cy);
      doc.line(cx, cy + dy * 1.2, cx, cy + dy * 5.2);
    }
  }
  return doc.output("blob");
}
