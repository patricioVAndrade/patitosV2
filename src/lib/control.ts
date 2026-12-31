// Controlar boleta: las cuentas de lo que falta, el mensaje para el proveedor y la planilla de reclamo en PDF.
import { moneda } from "./formato";
import { negocio } from "./negocio";
import type { Control, ItemControl } from "./supabase/database.types";

export const DIAS_RECLAMO = 10; // desde la entrega, para avisar de lo que faltó en cajas cerradas (Código Civil y Comercial, arts. 1145 y 1155)

export type Situacion = "sin_contar" | "falta" | "completo" | "de_mas";
export function situacion(i: Pick<ItemControl, "pedida" | "llego">): Situacion {
  return i.llego === 0 ? "sin_contar" : i.llego < i.pedida ? "falta" : i.llego === i.pedida ? "completo" : "de_mas";
}

export function resumenControl(c: Pick<Control, "items" | "de_mas">) {
  const faltan = c.items.filter((i) => i.llego < i.pedida).map((i) => ({ ...i, faltan: i.pedida - i.llego }));
  const fallados = c.items.filter((i) => i.fallados > 0);
  const suma = (l: { n: number; costo: number | null }[]) => Math.round(l.reduce((s, x) => s + x.n * (x.costo ?? 0), 0) * 100) / 100;
  return {
    pedidas: c.items.reduce((s, i) => s + i.pedida, 0),
    contadas: c.items.reduce((s, i) => s + Math.min(i.llego, i.pedida), 0),
    completos: c.items.filter((i) => i.llego >= i.pedida).length,
    faltan, unidadesFaltan: faltan.reduce((s, i) => s + i.faltan, 0),
    fallados, unidadesFalladas: fallados.reduce((s, i) => s + i.fallados, 0),
    sobran: [...c.items.filter((i) => i.llego > i.pedida).map((i) => ({ nombre: i.nombre, sku: i.sku, codigo: i.codigo, sobran: i.llego - i.pedida, figura: true })),
      ...c.de_mas.map((i) => ({ nombre: i.nombre, sku: i.sku, codigo: null, sobran: i.llego, figura: false }))],
    importe: suma([...faltan.map((i) => ({ n: i.faltan, costo: i.costo })), ...fallados.map((i) => ({ n: i.fallados, costo: i.costo }))]),
  };
}

/** Hasta qué día conviene haber avisado, y cuántos días quedan (negativo = ya pasó). */
export function limiteReclamo(recibido: string, hoy: string) {
  const fecha = new Date(Date.parse(`${recibido}T12:00:00Z`) + DIAS_RECLAMO * 86_400_000).toISOString().slice(0, 10);
  return { fecha, quedan: Math.round((Date.parse(fecha) - Date.parse(hoy)) / 86_400_000) };
}
/** «2026-12-31» → «31/12/2026» */
/** «31/12/2026 18:15:32»: en la prueba importa la hora justa. */
const horaExacta = (iso: string) => new Date(iso).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "medium", hour12: false, timeZone: "America/Argentina/Buenos_Aires" }).replace(",", "");
export const fechaDMA = (f: string) => f.split("-").reverse().join("/");
export const numerosFacturas = (c: Pick<Control, "facturas">) => c.facturas.map((f) => (f.numero ? `n.º ${f.numero}` : "sin número")).join(" y ");

/** El mensaje para mandarle al proveedor. */
export function textoReclamo(c: Control): string {
  const r = resumenControl(c);
  const codigo = (x: { codigo: string | null }) => (x.codigo ? `Cód. ${x.codigo} - ` : "");
  return [
    `Hola, les escribimos de ${negocio.nombre} (Coronel Moldes). Controlamos el pedido ${numerosFacturas(c)}, recibido el ${fechaDMA(c.recibido)}, y encontramos diferencias:`,
    r.faltan.length ? `\nFALTAN:\n${r.faltan.map((i) => `• ${codigo(i)}${i.nombre}: facturados ${i.pedida}, llegaron ${i.llego}. Faltan ${i.faltan}.`).join("\n")}` : "",
    r.fallados.length ? `\nLLEGARON CON FALLA:\n${r.fallados.map((i) => `• ${codigo(i)}${i.nombre}: ${i.fallados}${i.falla ? ` (${i.falla})` : ""}.`).join("\n")}` : "",
    c.bultos !== null && c.bultos_dice !== null && c.bultos < c.bultos_dice ? `\nEl remito dice ${c.bultos_dice} bultos y llegaron ${c.bultos}.` : "",
    "\nLes mandamos la planilla del control. ¿Nos confirman cómo lo resolvemos? Gracias.",
  ].filter(Boolean).join("\n");
}

/** Planilla de reclamo: qué falta y qué llegó roto, con el importe, y atrás el registro de cada unidad contada y las fotos. */
export async function planillaReclamo(c: Control, fotos: Blob[]): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const r = resumenControl(c);
  const X = 14, ANCHO = 182, PIE = 280;
  let y = 18;
  const espacio = (alto: number) => { if (y + alto > PIE) { doc.addPage(); y = 18; } };
  const letra = (t: number, negrita = false, gris = false) => { doc.setFont("helvetica", negrita ? "bold" : "normal"); doc.setFontSize(t); doc.setTextColor(gris ? 95 : 20); };

  letra(17, true); doc.text("Planilla de reclamo", X, y);
  letra(10, true); doc.text(negocio.nombre, X + ANCHO, y - 2, { align: "right" });
  letra(8.5, false, true); doc.text(negocio.direccion, X + ANCHO, y + 2.5, { align: "right" });
  y += 11;
  const dato = (t: string, v: string, x: number, ancho: number) => {
    letra(8, false, true); doc.text(t, x, y);
    letra(10.5, true); doc.text(doc.splitTextToSize(v, ancho)[0] as string, x, y + 5);
  };
  dato("Proveedor", c.proveedor, X, 55); dato("Factura o pedido", numerosFacturas(c), X + 60, 62); dato("Recibido", fechaDMA(c.recibido), X + 126, 26);
  dato("Bultos", c.bultos === null && c.bultos_dice === null ? "Sin anotar" : `${c.bultos ?? "?"} de ${c.bultos_dice ?? "?"}`, X + 156, 26);
  y += 12;
  letra(9, false, true);
  const quien = c.contaron.length ? c.contaron.join(" y ") : c.abrio ?? "";
  doc.text(doc.splitTextToSize(`Se contó lo que llegó contra la factura${quien ? `. Contó ${quien}` : ""}${c.primera && c.ultima ? `, del ${horaExacta(c.primera)} al ${horaExacta(c.ultima)}` : ""}. Se revisaron ${r.pedidas} unidades de ${c.items.length} artículos. El detalle está al final.`, ANCHO) as string[], X, y);
  y += 12;

  type Columna = { t: string; ancho: number; der?: boolean };
  const tabla = (titulo: string, cols: Columna[], filas: string[][]) => {
    espacio(22);
    letra(12, true); doc.text(titulo, X, y); y += 3;
    const cabecera = () => {
      doc.setFillColor(238, 240, 244); doc.rect(X, y, ANCHO, 6.5, "F");
      letra(8, true); let x = X + 2;
      for (const k of cols) { doc.text(k.t, k.der ? x + k.ancho - 3 : x, y + 4.4, k.der ? { align: "right" } : undefined); x += k.ancho; }
      y += 6.5;
    };
    cabecera();
    for (const f of filas) {
      letra(9);
      const partes = f.map((v, i) => doc.splitTextToSize(v, cols[i]!.ancho - 3) as string[]);
      const alto = Math.max(...partes.map((p) => Math.min(p.length, 3))) * 4 + 3;
      if (y + alto > PIE) { doc.addPage(); y = 18; cabecera(); letra(9); }
      let x = X + 2;
      partes.forEach((p, i) => { const k = cols[i]!; p.slice(0, 3).forEach((l, n) => doc.text(l, k.der ? x + k.ancho - 3 : x, y + 4.5 + n * 4, k.der ? { align: "right" } : undefined)); x += k.ancho; });
      y += alto;
      doc.setDrawColor(222); doc.setLineWidth(0.15); doc.line(X, y, X + ANCHO, y);
    }
    y += 8;
  };
  const pesos = (n: number | null) => (n === null ? "" : moneda(n));
  if (r.faltan.length) tabla(`Faltan ${r.unidadesFaltan} ${r.unidadesFaltan === 1 ? "unidad" : "unidades"}`,
    [{ t: "Código", ancho: 24 }, { t: "Artículo", ancho: 74 }, { t: "Facturado", ancho: 18, der: true }, { t: "Llegó", ancho: 14, der: true }, { t: "Falta", ancho: 14, der: true }, { t: "Precio", ancho: 18, der: true }, { t: "Importe", ancho: 20, der: true }],
    r.faltan.map((i) => [i.codigo ?? "", `${i.nombre}${i.facturas.length > 1 ? ` (${i.facturas.map((f) => `n.º ${f.numero ?? "?"}: ${f.cantidad}`).join(", ")})` : ""}`, `${i.pedida}`, `${i.llego}`, `${i.faltan}`, pesos(i.costo), pesos(i.costo === null ? null : i.costo * i.faltan)]));
  if (r.fallados.length) tabla(`Llegaron con falla ${r.unidadesFalladas} ${r.unidadesFalladas === 1 ? "unidad" : "unidades"}`,
    [{ t: "Código", ancho: 24 }, { t: "Artículo", ancho: 66 }, { t: "Qué falla tiene", ancho: 54 }, { t: "Cant.", ancho: 14, der: true }, { t: "Importe", ancho: 24, der: true }],
    r.fallados.map((i) => [i.codigo ?? "", i.nombre, i.falla ?? "", `${i.fallados}`, pesos(i.costo === null ? null : i.costo * i.fallados)]));
  if (r.sobran.length) tabla("Llegó de más",
    [{ t: "Código", ancho: 28 }, { t: "Artículo", ancho: 94 }, { t: "", ancho: 40 }, { t: "Cant.", ancho: 20, der: true }],
    r.sobran.map((i) => [i.codigo ?? i.sku ?? "", i.nombre, i.figura ? "más de lo facturado" : "no figura en la factura", `${i.sobran}`]));
  if (!r.faltan.length && !r.fallados.length) { letra(11); doc.text("No faltó nada ni llegó nada con falla.", X, y); y += 10; }
  else if (r.importe > 0) {
    espacio(14);
    doc.setFillColor(255, 243, 214); doc.rect(X, y - 3, ANCHO, 11, "F");
    letra(12, true); doc.text("Total a reclamar", X + 3, y + 4); doc.text(moneda(r.importe), X + ANCHO - 3, y + 4, { align: "right" });
    y += 15;
  }
  if (c.nota) { espacio(14); letra(9.5); const l = doc.splitTextToSize(`Observaciones: ${c.nota}`, ANCHO) as string[]; doc.text(l, X, y); y += l.length * 4.5 + 5; }
  espacio(12);
  letra(8.5, false, true);
  doc.text(doc.splitTextToSize(`Las diferencias se avisan dentro de los ${DIAS_RECLAMO} días de la entrega (hasta el ${fechaDMA(limiteReclamo(c.recibido, c.recibido).fecha)}), según los artículos 1145 y 1155 del Código Civil y Comercial.`, ANCHO) as string[], X, y);
  y += 14;

  // el registro de lo contado, en letra chica
  if (c.lecturas.length) {
    tabla("Registro del control",
      [{ t: "Fecha y hora", ancho: 30 }, { t: "Código leído", ancho: 32 }, { t: "Artículo", ancho: 78 }, { t: "Cant.", ancho: 14, der: true }, { t: "Contó", ancho: 28 }],
      [...c.lecturas].reverse().map((l) => [horaExacta(l.fecha), l.codigo ?? "a mano", `${l.nombre}${l.ya_contada ? " (falla en una ya contada)" : l.fallado ? " (con falla)" : ""}`, l.ya_contada ? "-" : `${l.cantidad}`, l.quien ?? ""]));
  }
  if (fotos.length) {
    doc.addPage(); y = 18;
    letra(12, true); doc.text("Fotos del envío", X, y); y += 5;
    let col = 0;
    for (const f of fotos) {
      const bm = await createImageBitmap(f);
      const k = Math.min(88 / bm.width, 110 / bm.height);
      const datos = new Uint8Array(await f.arrayBuffer());
      if (y + 112 > PIE) { doc.addPage(); y = 18; col = 0; }
      doc.addImage(datos, "JPEG", X + col * 94, y, bm.width * k, bm.height * k);
      bm.close();
      col = 1 - col;
      if (col === 0) y += 114;
    }
  }
  const hojas = doc.getNumberOfPages();
  for (let h = 1; h <= hojas; h++) { doc.setPage(h); letra(8, false, true); doc.text(`Control n.º ${c.id} · hoja ${h} de ${hojas}`, X + ANCHO, 290, { align: "right" }); }
  return doc.output("blob");
}
