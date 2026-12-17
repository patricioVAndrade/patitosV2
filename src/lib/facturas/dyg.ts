// Factura de DyG Juguetes y Regalos (PDF con texto). La de su web no se puede bajar, así que este
// formato también sirve para los PDF que se arman pasando a texto la factura impresa.
//
//  Cód.   Cant.   Descripción                                  P.Unit.     D/R     P.U. Final       Total
//  6329   12,000  ** GORRO NAVIDEÑO 6012-A                     $526,130  -%10,00     $473,520   $5.682,200
//  ...
//                                                                              Total:   $1.717.264,730
//
// · Los importes pueden venir con "$" y con 2 o 3 decimales; la cantidad con coma ("12,000").
// · El costo es el «P.U. Final» (con el descuento ya aplicado). El total del renglón es el que manda.
// · El código se guarda como viene en la factura, sin ceros adelante ("014844" en la web = "14844").
import type { Factura, RenglonFactura, TextoPdf } from "./tipos";
import { enLineas } from "./coronel";

type Columnas = { cod: number; cant: number; desc: number; unit: number; fin: number; y: number };

/** ¿Es una factura de DyG? */
export function esDyg(textos: TextoPdf[]): boolean {
  const todo = textos.map((t) => t.texto).join(" ").toUpperCase();
  return /\bD\s*Y\s*G\b|D&G/.test(todo) && /P\.?\s*U\.?\s*FINAL/.test(todo) && /DESCRIPCI[OÓ]N/.test(todo);
}

/** Importe de DyG: "$5.682,200" → 5682.2 · "473,52" → 473.52 · "-%10,00" → null (es el descuento). */
export function importeDyg(texto: string): number | null {
  const t = texto.trim().replace(/^\$\s*/, "");
  if (!/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/.test(t)) return null;
  return Number(t.replace(/\./g, "").replace(",", "."));
}

/** Cantidad de DyG: "12,000" → 12 · "1,500" → 1.5 · "3" → 3. */
export function cantidadDyg(texto: string): number | null {
  const t = texto.trim();
  if (!/^\d+(,\d{1,3})?$/.test(t)) return null;
  return Number(t.replace(",", "."));
}

function columnas(lineas: ReturnType<typeof enLineas>): Columnas | null {
  for (const l of lineas) {
    const x = (re: RegExp) => l.items.find((i) => re.test(i.texto.trim()))?.x;
    const cod = x(/^c[oó]d\.?$/i), cant = x(/^cant\.?$/i), desc = x(/^descripci[oó]n$/i);
    const unit = x(/^p\.?\s*unit\.?$/i), fin = x(/^p\.?\s*u\.?\s*final$/i);
    if (cod !== undefined && cant !== undefined && desc !== undefined && unit !== undefined && fin !== undefined) {
      return { cod, cant, desc, unit, fin, y: l.y };
    }
  }
  return null;
}

const limpiar = (t: string) => t.replace(/^\*+\s*/, "").replace(/"/g, "″").replace(/\s+/g, " ").trim().toUpperCase();

export function leerDyg(textos: TextoPdf[]): Factura {
  const avisos: string[] = [];
  const renglones: RenglonFactura[] = [];
  let totalDeclarado: number | null = null;
  let renglonesDeclarados: number | null = null;
  let actual: RenglonFactura | null = null;

  const todo = textos.filter((t) => t.pagina === 1).sort((a, b) => b.y - a.y || a.x - b.x).map((t) => t.texto).join(" ");
  const numero = todo.match(/FC\s*[AB]?\s*(\d{4}\s*-\s*\d{8})/i)?.[1]?.replace(/\s+/g, "") ?? null;

  const paginas = [...new Set(textos.map((t) => t.pagina))].sort((a, b) => a - b);
  for (const pagina of paginas) {
    const lineas = enLineas(textos.filter((t) => t.pagina === pagina));
    const col = columnas(lineas);
    if (!col) continue;
    const margen = 8;

    for (const linea of lineas) {
      if (linea.y >= col.y - 1) continue; // encabezado y lo de arriba
      const texto = linea.items.map((i) => i.texto).join(" ").trim();
      if (/^p[aá]gina\s+\d+/i.test(texto)) continue;

      const renglonesPie = texto.match(/cantidad de (?:renglones|[ií]tems):?\s*(\d+)/i);
      if (renglonesPie) renglonesDeclarados = Number(renglonesPie[1]);
      const totalPie = texto.match(/total(?:\s+final)?:?\s*\$?\s*([\d.]+(?:,\d+)?)\s*$/i);
      if (totalPie && !linea.items.some((i) => i.x < col.desc - margen && /^\d+$/.test(i.texto.trim()))) {
        totalDeclarado = importeDyg(totalPie[1]!) ?? totalDeclarado;
        continue;
      }
      if (renglonesPie || /^(gravado|subtotal|dctos|recs|flete|iva|son pesos)/i.test(texto)) continue;

      const izquierda = linea.items.filter((i) => i.x < col.desc - margen);
      const medio = linea.items.filter((i) => i.x >= col.desc - margen && i.x < col.unit - margen * 3);
      const derecha = linea.items.filter((i) => i.x >= col.unit - margen * 3);

      const codigo = izquierda.find((i) => i.x < col.cant - margen)?.texto.trim() ?? "";
      const cant = cantidadDyg(izquierda.find((i) => i.x >= col.cant - margen)?.texto ?? "");
      if (!/^\d{1,8}$/.test(codigo) || cant === null) {
        // el nombre del renglón anterior que sigue abajo
        if (actual && medio.length && !izquierda.length && !derecha.length) {
          actual.descripcion = limpiar(`${actual.descripcion} ${medio.map((i) => i.texto).join(" ")}`);
        }
        continue;
      }

      // a la derecha: P.Unit., D/R (el descuento, con %), P.U. Final y Total
      const fichas = derecha.flatMap((i) => i.texto.trim().split(/\s+/)).filter((f) => !/%/.test(f) && !/^-/.test(f));
      const numeros = fichas.map(importeDyg).filter((n): n is number => n !== null);
      const total = numeros.at(-1) ?? NaN;
      const final = numeros.length >= 3 ? numeros.at(-2)! : numeros.length === 2 ? numeros[0]! : NaN;
      const costo = Number.isFinite(final) ? final : cant ? Math.round((total / cant) * 100) / 100 : NaN;

      actual = {
        linea: renglones.length + 1,
        codigo: String(Number(codigo)),
        descripcion: limpiar(medio.map((i) => i.texto).join(" ")),
        adicional: null,
        cantidad: cant,
        costo,
        total,
      };
      renglones.push(actual);
      if (!Number.isFinite(actual.costo) || !Number.isFinite(actual.total)) avisos.push(`Renglón ${actual.linea}: no pude leer el precio.`);
      else if (Math.abs(actual.costo * actual.cantidad - actual.total) > Math.max(2, actual.total * 0.002)) {
        avisos.push(`Renglón ${actual.linea}: ${actual.cantidad} × ${actual.costo} no da ${actual.total}.`);
      }
    }
  }

  const totalLeido = Math.round(renglones.reduce((s, r) => s + (Number.isFinite(r.total) ? r.total : 0), 0) * 100) / 100;
  if (renglonesDeclarados !== null && renglonesDeclarados !== renglones.length) {
    avisos.push(`La factura dice ${renglonesDeclarados} renglones y se leyeron ${renglones.length}.`);
  }
  if (totalDeclarado !== null && Math.abs(totalDeclarado - totalLeido) > 1) {
    avisos.push(`La factura suma ${totalDeclarado.toLocaleString("es-AR")} y lo leído suma ${totalLeido.toLocaleString("es-AR")}.`);
  }
  if (!renglones.length) avisos.push("No encontré renglones en la factura.");

  return { proveedor: "DyG", numero, renglones, control: { renglonesDeclarados, totalDeclarado, totalLeido }, avisos };
}
