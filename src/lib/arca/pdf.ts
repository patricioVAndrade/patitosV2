// La factura C (o nota de crédito C) en PDF, A4, con el código QR de ARCA. Se arma en el navegador.
import type { jsPDF as Doc } from "jspdf";
import { moneda } from "@/lib/formato";
import type { Comprobante } from "@/lib/supabase/database.types";
import { cuitLindo, FACTURA_C, nombreComprobante, nombreCondicion, nombreDoc, numeroComprobante, urlQr } from "./comun";

export type RenglonFactura = { nombre: string; sku: string | null; precio: number; cantidad: number };
const IZQ = 12, DER = 198, ANCHO = DER - IZQ;
const COL = { codigo: IZQ + 2, nombre: 38, cantidad: 134, precio: 165, subtotal: DER - 2 };
const fecha = (f: string) => f.split("-").reverse().join("/");
const pesos = (n: number) => n.toLocaleString("es-AR", { style: "currency", currency: "ARS", minimumFractionDigits: 2 }).replace(/\s/g, " ");

/** Sin tildes: algunos equipos no las aceptan en el nombre del archivo y lo cambian por «download». */
export const nombreArchivo = (c: Comprobante) => `${nombreComprobante(c.tipo).replace("é", "e")} ${numeroComprobante(c.punto_venta, c.numero!)}.pdf`;

/** Los renglones de la venta más lo que falte para llegar a lo facturado (recargo de la tarjeta, redondeo o descuento). */
export function renglonesFactura(items: RenglonFactura[], importe: number): RenglonFactura[] {
  const dif = Math.round((importe - items.reduce((s, i) => s + i.precio * i.cantidad, 0)) * 100) / 100;
  return dif ? [...items, { nombre: dif > 0 ? "Recargo por forma de pago / redondeo" : "Descuento", sku: null, precio: dif, cantidad: 1 }] : items;
}

function encabezado(doc: Doc, c: Comprobante, formaPago: string, asociada?: string): number {
  const e = c.emisor;
  doc.setDrawColor(60).setLineWidth(0.3).setTextColor(20);
  doc.rect(IZQ, 12, ANCHO, 50);
  doc.line(105, 28, 105, 62);
  doc.setFillColor(255, 255, 255).rect(97, 12, 16, 16, "FD");
  doc.setFont("helvetica", "bold").setFontSize(24).text("C", 105, 21.5, { align: "center" });
  doc.setFontSize(7).text(`COD. ${String(c.tipo).padStart(3, "0")}`, 105, 26, { align: "center" });

  doc.setFontSize(15).text("Patito's Bebé", IZQ + 4, 22);
  const dato = (rotulo: string, valor: string, x: number, y: number, ancho: number) => {
    doc.setFont("helvetica", "bold").setFontSize(8.5).text(rotulo, x, y);
    const w = doc.getTextWidth(`${rotulo} `);
    doc.setFont("helvetica", "normal").text(doc.splitTextToSize(valor, ancho - w).slice(0, 2), x + w, y);
  };
  dato("Razón social:", e.razon_social, IZQ + 4, 35, 85);
  dato("Domicilio comercial:", e.domicilio, IZQ + 4, 43, 85);
  dato("Condición frente al IVA:", e.condicion, IZQ + 4, 56, 85);

  doc.setFont("helvetica", "bold").setFontSize(15).text(nombreComprobante(c.tipo).toUpperCase().replace(/ C$/, ""), 118, 22);
  doc.setFontSize(8).setFont("helvetica", "normal").text("ORIGINAL", DER - 4, 17, { align: "right" });
  const [pv, nro] = numeroComprobante(c.punto_venta, c.numero!).split("-");
  dato("Punto de venta:", `${pv}    Comp. Nro: ${nro}`, 118, 32, 78);
  dato("Fecha de emisión:", fecha(c.fecha!), 118, 38, 78);
  dato("CUIT:", c.cuit, 118, 46, 78);
  dato("Ingresos Brutos:", e.ingresos_brutos, 118, 51, 78);
  dato("Inicio de actividades:", fecha(e.inicio), 118, 56, 78);

  doc.rect(IZQ, 64, ANCHO, asociada ? 21 : 15);
  dato(c.doc_tipo === 99 ? "Documento:" : `${nombreDoc(c.doc_tipo)}:`, c.doc_tipo === 99 ? "-" : cuitLindo(c.doc_nro), IZQ + 4, 70, 70);
  dato("Nombre:", c.nombre || (c.doc_tipo === 99 ? "Consumidor final" : "-"), 85, 70, 110);
  dato("Condición frente al IVA:", nombreCondicion(c.condicion_iva), IZQ + 4, 76, 90);
  dato("Condición de venta:", formaPago === "Fiado" ? "Cuenta corriente" : formaPago, 118, 76, 78);
  if (asociada) dato("Comprobante que anula:", asociada, IZQ + 4, 82, 170);
  return asociada ? 89 : 83;
}

function titulos(doc: Doc, y: number): number {
  doc.setFillColor(235, 235, 235).rect(IZQ, y, ANCHO, 7, "FD");
  doc.setFont("helvetica", "bold").setFontSize(8.5);
  doc.text("Código", COL.codigo, y + 4.8);
  doc.text("Producto", COL.nombre, y + 4.8);
  doc.text("Cantidad", COL.cantidad, y + 4.8, { align: "right" });
  doc.text("Precio unit.", COL.precio, y + 4.8, { align: "right" });
  doc.text("Subtotal", COL.subtotal, y + 4.8, { align: "right" });
  return y + 12;
}

export async function pdfFactura(c: Comprobante, items: RenglonFactura[], formaPago: string, factura?: Comprobante): Promise<Blob> {
  const [{ jsPDF }, { default: qrcode }] = await Promise.all([import("jspdf"), import("qrcode-generator")]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const asociada = factura ? `${nombreComprobante(FACTURA_C)} ${numeroComprobante(factura.punto_venta, factura.numero!)} del ${fecha(factura.fecha!)}` : undefined;
  const PIE = 232; // desde acá, el total y el QR

  let y = titulos(doc, encabezado(doc, c, formaPago, asociada));
  for (const r of renglonesFactura(items, Number(c.importe))) {
    doc.setFont("helvetica", "normal").setFontSize(8.5);
    const nombre = doc.splitTextToSize(r.nombre, 82) as string[];
    if (y + nombre.length * 4 > PIE - 4) { doc.addPage(); y = titulos(doc, encabezado(doc, c, formaPago, asociada)); doc.setFont("helvetica", "normal").setFontSize(8.5); }
    doc.text(r.sku ?? "", COL.codigo, y);
    doc.text(nombre, COL.nombre, y);
    doc.text(String(r.cantidad), COL.cantidad, y, { align: "right" });
    doc.text(pesos(r.precio), COL.precio, y, { align: "right" });
    doc.text(pesos(r.precio * r.cantidad), COL.subtotal, y, { align: "right" });
    y += nombre.length * 4 + 2;
  }

  doc.setDrawColor(60).rect(IZQ, PIE, ANCHO, 21);
  const total = pesos(Number(c.importe));
  ([["Subtotal:", total], ["Importe otros tributos:", pesos(0)], ["Importe total:", total]] as const).forEach(([t, v], i) => {
    doc.setFont("helvetica", "bold").setFontSize(i === 2 ? 11 : 9);
    doc.text(t, 160, PIE + 6 + i * 6, { align: "right" });
    doc.text(v, COL.subtotal, PIE + 6 + i * 6, { align: "right" });
  });

  const qr = qrcode(0, "M");
  qr.addData(urlQr(c));
  qr.make();
  const n = qr.getModuleCount(), m = 32 / n;
  doc.setFillColor(0, 0, 0);
  for (let f = 0; f < n; f++) for (let k = 0; k < n; k++) if (qr.isDark(f, k)) doc.rect(IZQ + 2 + k * m, PIE + 24 + f * m, m + 0.02, m + 0.02, "F");
  doc.setFont("helvetica", "bold").setFontSize(10).text("Comprobante autorizado", 50, PIE + 32);
  doc.setFontSize(9).text(`CAE N°: ${c.cae}`, COL.subtotal, PIE + 32, { align: "right" });
  doc.text(`Vencimiento del CAE: ${fecha(c.cae_vence!)}`, COL.subtotal, PIE + 38, { align: "right" });

  const hojas = doc.getNumberOfPages();
  for (let h = 1; h <= hojas; h++) {
    doc.setPage(h);
    if (hojas > 1) doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(20).text(`Hoja ${h} de ${hojas}`, 105, 292, { align: "center" });
    if (c.ambiente === "prueba") {
      doc.setFont("helvetica", "bold").setFontSize(30).setTextColor(205, 60, 60).text(["COMPROBANTE DE PRUEBA", "SIN VALIDEZ"], 105, 165, { align: "center" });
    }
  }
  doc.setProperties({ title: `${nombreComprobante(c.tipo)} ${numeroComprobante(c.punto_venta, c.numero!)} · ${moneda(Number(c.importe))}` });
  return doc.output("blob");
}
