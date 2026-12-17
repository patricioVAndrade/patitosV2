import type { ArticuloFactura, Factura, RenglonFactura, TextoPdf } from "./tipos";
import { esCoronel, leerCoronel } from "./coronel";
import { esDyg, leerDyg } from "./dyg";

export type { ArticuloFactura, Factura, RenglonFactura, TextoPdf } from "./tipos";

/** Formatos que sabemos leer. Para sumar un proveedor: un archivo nuevo como coronel.ts y una línea acá. */
const FORMATOS = [
  { nombre: "Coronel", reconoce: esCoronel, leer: leerCoronel },
  { nombre: "DyG", reconoce: esDyg, leer: leerDyg },
];

export class FacturaIlegible extends Error {}

/** Lee una factura a partir del texto del PDF. */
export function leerFactura(textos: TextoPdf[]): Factura {
  if (!textos.some((t) => t.texto.trim())) {
    throw new FacturaIlegible("Este PDF no tiene texto (parece una foto o un escaneo). Por ahora solo puedo leer PDFs con texto, como los de Coronel o DyG.");
  }
  const formato = FORMATOS.find((f) => f.reconoce(textos));
  if (!formato) {
    throw new FacturaIlegible(`Todavía no sé leer facturas con este formato. Por ahora: ${FORMATOS.map((f) => f.nombre).join(", ")}.`);
  }
  return formato.leer(textos);
}

/** Junta los renglones con el mismo código (el mismo artículo pedido en varios modelos o colores). */
export function agruparPorCodigo(renglones: RenglonFactura[]): ArticuloFactura[] {
  const porCodigo = new Map<string, ArticuloFactura>();
  for (const r of renglones) {
    const a = porCodigo.get(r.codigo);
    if (a) {
      a.cantidad += r.cantidad;
      a.costo = Math.max(a.costo, r.costo);
      a.lineas.push(r.linea);
      if (r.adicional && !a.adicionales.includes(r.adicional)) a.adicionales.push(r.adicional);
    } else {
      porCodigo.set(r.codigo, {
        codigo: r.codigo, descripcion: r.descripcion, adicionales: r.adicional ? [r.adicional] : [],
        cantidad: r.cantidad, costo: r.costo, lineas: [r.linea],
      });
    }
  }
  return [...porCodigo.values()];
}

/** Saca el texto (con posiciones) de un PDF, en el navegador. El archivo no se sube a ningún lado. */
export async function textoDePdf(archivo: Blob): Promise<TextoPdf[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs"; // copiado de node_modules al instalar
  const carga = pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) });
  const doc = await carga.promise;
  const textos: TextoPdf[] = [];
  try {
    for (let pagina = 1; pagina <= Math.min(doc.numPages, 50); pagina++) {
      const contenido = await (await doc.getPage(pagina)).getTextContent();
      for (const item of contenido.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        textos.push({ pagina, x: item.transform[4], y: item.transform[5], ancho: item.width, texto: item.str });
      }
    }
  } finally {
    await carga.destroy();
  }
  return textos;
}

/**
 * Pasa las hojas de un PDF a imágenes (para que las lea la IA, como si fueran fotos), cuando el
 * PDF es de un proveedor cuyo formato todavía no sabemos leer o es un escaneo sin texto.
 */
export async function imagenesDePdf(archivo: Blob, maxHojas = 4): Promise<File[]> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.min.mjs";
  const carga = pdfjs.getDocument({ data: new Uint8Array(await archivo.arrayBuffer()) });
  const doc = await carga.promise;
  const hojas: File[] = [];
  try {
    for (let pagina = 1; pagina <= Math.min(doc.numPages, maxHojas); pagina++) {
      const hoja = await doc.getPage(pagina);
      const base = hoja.getViewport({ scale: 1 });
      const vista = hoja.getViewport({ scale: Math.min(3, 2000 / Math.max(base.width, base.height)) });
      const lienzo = document.createElement("canvas");
      lienzo.width = Math.round(vista.width);
      lienzo.height = Math.round(vista.height);
      const ctx = lienzo.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      await hoja.render({ canvasContext: ctx, viewport: vista, canvas: lienzo }).promise;
      const blob = await new Promise<Blob | null>((ok) => lienzo.toBlob(ok, "image/jpeg", 0.9));
      if (blob) hojas.push(new File([blob], `hoja-${pagina}.jpg`, { type: "image/jpeg" }));
    }
  } finally {
    await carga.destroy();
  }
  return hojas;
}
