// Outlet: el precio con descuento, el mensaje del cliente y la etiqueta que se pega encima del código original.
import { barrasEan13 } from "./ean13";
import { FORMATOS, numerosEan, porHoja } from "./etiquetas";
import { moneda } from "./formato";

export const DESCUENTOS = [10, 20, 30, 40, 50];
/** Precio con el descuento, terminado en 500 o 000 y para arriba, como los demás precios, pero siempre menor que el de lista. */
export function precioOutlet(lista: number, porcentaje: number): number {
  const p = lista * (1 - porcentaje / 100);
  if (p < 1000) return Math.max(Math.round(p), 1);
  const arriba = Math.ceil(p / 500) * 500;
  return arriba < lista ? arriba : arriba - 500;
}
export const descuento = (lista: number | null, precio: number) => (lista && lista > precio ? Math.round((1 - precio / lista) * 100) : null);

/** Lo que manda el cliente desde la web: con el número de outlet, para saber qué unidad es. */
export const mensajeOutlet = (p: { id: number; nombre: string; sku: string; falla: string }, sitioUrl: string) =>
  `Hola! Me interesa este de OUTLET: ${p.nombre} (Cód: ${p.sku}, outlet ${p.id})\nFalla: ${p.falla}\n${sitioUrl}/outlet`;

export type EtiquetaOutlet = { codigo: string; sku: string; nombre: string; falla: string; precio: number; antes: number | null; cantidad: number };
const PT = 0.3528;

/** Etiquetas de 64 × 34 mm (24 por hoja): dicen OUTLET bien visible, la falla, el precio y su código de barras. */
export async function pdfOutlet(items: EtiquetaOutlet[], inicio = 1, corte = true): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const f = FORMATOS.grande;
  const n = porHoja(f);
  let lugar = Math.min(Math.max(1, Math.floor(inicio)), n) - 1;
  const recortar = (t: string, ancho: number, max: number) => {
    const l = doc.splitTextToSize(t.replace(/\s+/g, " ").trim(), ancho) as string[];
    if (l.length <= max) return l;
    let u = `${l[max - 1]}…`;
    while (u.length > 2 && doc.getTextWidth(u) > ancho) u = `${u.slice(0, -2).trimEnd()}…`;
    return [...l.slice(0, max - 1), u];
  };
  for (const it of items) for (let k = 0; k < it.cantidad; k++) {
    if (lugar >= n) { doc.addPage(); lugar = 0; }
    const x = f.mx + (lugar % f.cols) * (f.ancho + f.gx), y = f.my + Math.floor(lugar / f.cols) * (f.alto + f.gy);
    lugar++;
    if (corte) { doc.setDrawColor(190); doc.setLineWidth(0.1); doc.rect(x, y, f.ancho, f.alto); }
    const pad = 2, w = f.ancho - 2 * pad;
    doc.setFillColor(0, 0, 0); doc.rect(x, y, f.ancho, 6, "F");
    doc.setTextColor(255); doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.text("OUTLET", x + pad, y + 4.4);
    doc.setFontSize(7); doc.setFont("helvetica", "normal"); doc.text(it.sku, x + f.ancho - pad, y + 4.1, { align: "right" });
    doc.setTextColor(0);
    let cy = y + 6;
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5);
    for (const l of recortar(it.nombre, w, 1)) { cy += 7.5 * PT * 1.25; doc.text(l, x + pad, cy); }
    doc.setFont("helvetica", "normal"); doc.setFontSize(7);
    for (const l of recortar(`Falla: ${it.falla}`, w, 2)) { cy += 7 * PT * 1.2; doc.text(l, x + pad, cy); }
    // abajo: el código a la izquierda y el precio a la derecha
    const modulo = 0.32, by = y + 18, alto = 10.5, bx = x + pad + 7 * modulo;
    for (const [desde, ancho] of barrasEan13(it.codigo)) doc.rect(bx + desde * modulo, by, ancho * modulo, alto, "F");
    doc.setFontSize(6.5); doc.text(numerosEan(it.codigo), bx + 47.5 * modulo, by + alto + 2.7, { align: "center" });
    const px = x + f.ancho - pad;
    if (it.antes) {
      const t = `Antes ${moneda(it.antes)}`;
      doc.setFontSize(7); doc.text(t, px, by + 2.8, { align: "right" });
      const largo = doc.getTextWidth(moneda(it.antes));
      doc.setDrawColor(0); doc.setLineWidth(0.25); doc.line(px - largo, by + 1.9, px, by + 1.9);
    }
    const precio = moneda(it.precio);
    doc.setFont("helvetica", "bold");
    let t = 15;
    doc.setFontSize(t);
    while (doc.getTextWidth(precio) > 23 && t > 8) doc.setFontSize(--t);
    doc.text(precio, px, by + 9.6, { align: "right" });
  }
  return doc.output("blob");
}
