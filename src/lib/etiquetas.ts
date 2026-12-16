// Hojas A4 de etiquetas con código de barras (PDF, para imprimir en tamaño real).
// Cada etiqueta: el PB, el nombre del artículo, las barras y los números del código.
// Al final, opcional, una hoja con la lista de qué etiqueta es de qué artículo.
import { barrasEan13 } from "./ean13";

export type Formato = {
  nombre: string;
  detalle: string;
  ancho: number; alto: number;          // mm de cada etiqueta
  cols: number; filas: number;
  mx: number; my: number;               // margen izquierdo y de arriba de la hoja (mm)
  gx: number; gy: number;               // espacio entre etiquetas (mm)
  modulo: number;                       // ancho de la barra más fina (mm)
  letra: number;                        // tamaño de letra del nombre (pt)
  lineasNombre: number;
};

// Todas entran en una hoja A4 (210 × 297 mm) dejando margen para impresoras de tinta.
export const FORMATOS = {
  chico: { nombre: "Chico", detalle: "38 × 21 mm", ancho: 38.1, alto: 21.2, cols: 5, filas: 13, mx: 4.75, my: 10.7, gx: 2.5, gy: 0, modulo: 0.25, letra: 5.5, lineasNombre: 1 },
  mediano: { nombre: "Mediano", detalle: "48 × 27 mm", ancho: 48, alto: 27, cols: 4, filas: 10, mx: 6, my: 13.5, gx: 2, gy: 0, modulo: 0.3, letra: 6.5, lineasNombre: 2 },
  grande: { nombre: "Grande", detalle: "64 × 34 mm", ancho: 64, alto: 34, cols: 3, filas: 8, mx: 6, my: 12.5, gx: 3, gy: 0, modulo: 0.38, letra: 8, lineasNombre: 2 },
} satisfies Record<string, Formato>;
export type ClaveFormato = keyof typeof FORMATOS;

export const porHoja = (f: Formato) => f.cols * f.filas;

export type ItemEtiqueta = { sku: string; nombre: string; codigo: string; cantidad: number };
export type Opciones = { inicio?: number; corte?: boolean; lista?: boolean };

const PT = 0.3528; // mm por punto

/** «2000000001234» → «2 000000 001234», como se escribe debajo de las barras. */
export const numerosEan = (c: string) => `${c[0]} ${c.slice(1, 7)} ${c.slice(7)}`;

/** Cuántas hojas hacen falta, contando las etiquetas que se saltean en la primera. */
export function hojasNecesarias(total: number, f: Formato, inicio = 1) {
  return total ? Math.ceil((total + Math.max(0, inicio - 1)) / porHoja(f)) : 0;
}

export async function pdfEtiquetas(items: ItemEtiqueta[], f: Formato, op: Opciones = {}): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const n = porHoja(f);
  const inicio = Math.min(Math.max(1, Math.floor(op.inicio ?? 1)), n);
  const pad = f.alto < 24 ? 1.2 : 1.6;
  const linea = f.letra * PT * 1.15;
  const chica = f.letra * 0.82;
  const posiciones = new Map<string, string[]>();

  let lugar = inicio - 1; // posición en la hoja actual (0 = arriba a la izquierda)
  let hoja = 1;
  for (const it of items) {
    for (let k = 0; k < it.cantidad; k++) {
      if (lugar >= n) { doc.addPage(); hoja++; lugar = 0; }
      const col = lugar % f.cols, fila = Math.floor(lugar / f.cols);
      const x = f.mx + col * (f.ancho + f.gx);
      const y = f.my + fila * (f.alto + f.gy);
      posiciones.set(it.sku, [...(posiciones.get(it.sku) ?? []), `${hoja}-${lugar + 1}`]);
      dibujar(doc, it, f, x, y, pad, linea, chica, op.corte ?? true);
      lugar++;
    }
  }

  if (op.lista ?? true) lista(doc, items, posiciones);
  return doc.output("blob");
}

type Doc = InstanceType<typeof import("jspdf").jsPDF>;

function dibujar(doc: Doc, it: ItemEtiqueta, f: Formato, x: number, y: number, pad: number, linea: number, chica: number, corte: boolean) {
  const w = f.ancho - 2 * pad;
  if (corte) {
    doc.setDrawColor(190);
    doc.setLineWidth(0.1);
    doc.rect(x, y, f.ancho, f.alto);
  }
  let cy = y + pad;

  // PB (chico, gris) y el nombre (negrita, recortado a las líneas que entran)
  doc.setFont("helvetica", "normal");
  doc.setFontSize(chica);
  doc.setTextColor(90);
  cy += chica * PT;
  doc.text(it.sku, x + pad, cy);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(f.letra);
  doc.setTextColor(0);
  for (const l of lineas(doc, it.nombre, w, f.lineasNombre)) {
    cy += linea;
    doc.text(l, x + pad, cy);
  }

  // barras: centradas, con su margen en blanco a los costados
  const numerosAlto = chica * PT * 1.25;
  const modulo = Math.min(f.modulo, w / (95 + 14));
  const anchoBarras = 95 * modulo;
  const bx = x + (f.ancho - anchoBarras) / 2;
  const by = cy + 0.8;
  const alto = Math.max(3, y + f.alto - pad - numerosAlto - by);
  doc.setFillColor(0, 0, 0);
  for (const [desde, ancho] of barrasEan13(it.codigo)) doc.rect(bx + desde * modulo, by, ancho * modulo, alto, "F");

  // los números debajo
  doc.setFont("helvetica", "normal");
  doc.setFontSize(chica);
  doc.text(numerosEan(it.codigo), x + f.ancho / 2, by + alto + chica * PT * 1.05, { align: "center" });
}

/** Parte el texto en las líneas que entran en el ancho; la última termina en «…» si sobra. */
function lineas(doc: Doc, texto: string, ancho: number, max: number): string[] {
  const todas: string[] = doc.splitTextToSize(texto.replace(/\s+/g, " ").trim(), ancho);
  if (todas.length <= max) return todas;
  const r = todas.slice(0, max);
  let ultima = `${r[max - 1]}…`;
  while (ultima.length > 2 && doc.getTextWidth(ultima) > ancho) ultima = `${ultima.slice(0, -2).trimEnd()}…`;
  r[max - 1] = ultima;
  return r;
}

/** Hoja final: qué artículo es cada etiqueta (hoja-posición, contando de izquierda a derecha). */
function lista(doc: Doc, items: ItemEtiqueta[], posiciones: Map<string, string[]>) {
  doc.addPage();
  let y = 18;
  const fila = (cols: string[], negrita = false) => {
    if (y > 282) { doc.addPage(); y = 18; }
    doc.setFont("helvetica", negrita ? "bold" : "normal");
    doc.setFontSize(9);
    const xs = [12, 34, 125, 158, 172];
    cols.forEach((c, i) => {
      const max = (xs[i + 1] ?? 200) - xs[i]! - 2;
      const t: string[] = doc.splitTextToSize(c, max);
      doc.text(t[0]! + (t.length > 1 ? "…" : ""), xs[i]!, y);
    });
    y += 6;
  };
  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.text("Qué etiqueta es de qué artículo", 12, y);
  y += 6;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(90);
  doc.text("Posición = hoja-número de etiqueta, contando de izquierda a derecha y de arriba hacia abajo.", 12, y);
  doc.setTextColor(0);
  y += 8;
  fila(["PB", "Artículo", "Código de barras", "Cant.", "Posición"], true);
  for (const it of items) {
    const p = posiciones.get(it.sku) ?? [];
    fila([it.sku, it.nombre, it.codigo, String(it.cantidad), rango(p)]);
  }
}

/** ["1-1","1-2","1-3","2-1"] → "1-1 a 1-3, 2-1" */
function rango(p: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < p.length; i++) {
    let j = i;
    const [h, n] = p[i]!.split("-").map(Number);
    while (j + 1 < p.length) {
      const [h2, n2] = p[j + 1]!.split("-").map(Number);
      if (h2 !== h || n2 !== n! + (j + 1 - i)) break;
      j++;
    }
    out.push(j > i ? `${p[i]} a ${p[j]}` : p[i]!);
    i = j;
  }
  return out.join(", ");
}
