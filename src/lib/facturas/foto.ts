// Facturas sacadas con el celular: un modelo de IA con visión lee la foto y devuelve los renglones
// en JSON (ver PEDIDO_IA). Acá se ordena lo que devolvió y se controla: cantidad × precio tiene que
// dar el total de cada renglón, y la suma de los renglones el total de la factura. Lo que no cierra
// queda en los avisos, para mirarlo en la revisión antes de cargar nada.
import type { Factura, RenglonFactura } from "./tipos";
import { codigoBarrasValido } from "@/lib/ean13";

/** Lo que el modelo devuelve por cada foto (una hoja de la factura). */
export type HojaLeida = {
  proveedor?: string | null;
  numero?: string | null;
  renglones?: {
    codigo?: string | null;
    descripcion?: string | null;
    adicional?: string | null;
    cantidad?: number | string | null;
    precio_unitario?: number | string | null;
    total?: number | string | null;
    codigo_barras?: string | null;
  }[];
  total_factura?: number | string | null;
};

export const PEDIDO_IA = `Sos un asistente que transcribe facturas y remitos de proveedores de una juguetería de Argentina.
La foto puede estar torcida, con sombras, marcas de resaltador o anotaciones a mano, y puede haber otros papeles alrededor: ignoralos y leé solo la factura principal.

Devolvé SOLO un JSON con esta forma:
{
  "proveedor": nombre de la empresa que EMITE la factura (no el cliente que la recibe) o null si no se ve,
  "numero": número de factura o pedido tal como figura (ej. "0002-00060528") o null,
  "renglones": [
    {
      "codigo": código del artículo del proveedor, sin espacios (si viene en dos partes como "COLO 281997", juntalas: "COLO281997"),
      "descripcion": descripción tal como figura (si sigue en el renglón de abajo, todo junto), sin los asteriscos del principio,
      "adicional": columna de variante/color/modelo si existe, o null,
      "cantidad": cantidad (número),
      "precio_unitario": precio por unidad FINAL, ya con los descuentos (si hay columnas "P.Unit." y "P.U. Final", usá "P.U. Final"),
      "total": total del renglón (número),
      "codigo_barras": código de barras (EAN, de 8 a 14 dígitos) SÓLO si viene en una columna propia, sólo los dígitos. Si viene escrito dentro de la descripción (por ejemplo "… - C.Barra: 7798435050662"), dejalo en la descripción tal cual y acá poné null. Si no figura, null
    }
  ],
  "total_factura": total final impreso al pie, o null si no se ve
}

Reglas:
- Un renglón del JSON por cada renglón de la factura, en el mismo orden. No inventes ni completes renglones que no se leen.
- Cada número va como número JSON con punto decimal y sin separador de miles. En Argentina "24.840,000" es 24840 y "2,000" en la columna de cantidad es 2 (no 2000).
- Leé cada renglón de punta a punta siguiendo la línea: si la foto está torcida, no mezcles el precio de un renglón con la descripción de otro.
- Si un dato no se lee, poné null; no lo adivines.`;

/** Esquema para pedirle al modelo una respuesta con esta forma exacta (JSON Schema). */
export const ESQUEMA_IA = {
  type: "object",
  properties: {
    proveedor: { type: ["string", "null"] },
    numero: { type: ["string", "null"] },
    renglones: {
      type: "array",
      items: {
        type: "object",
        properties: {
          codigo: { type: ["string", "null"] },
          descripcion: { type: ["string", "null"] },
          adicional: { type: ["string", "null"] },
          cantidad: { type: ["number", "null"] },
          precio_unitario: { type: ["number", "null"] },
          total: { type: ["number", "null"] },
          codigo_barras: { type: ["string", "null"] },
        },
        required: ["codigo", "descripcion", "cantidad", "precio_unitario", "total"],
      },
    },
    total_factura: { type: ["number", "null"] },
  },
  required: ["renglones"],
} as const;

/** Un número como lo pueda devolver el modelo: 24840, "24840.5", "24.840,50", "$ 24.840". */
export function numeroIA(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let s = v.replace(/[^\d.,-]/g, "");
  if (!s) return null;
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", "."); // formato argentino
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // "24.840" = veinticuatro mil
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Saca el JSON de la respuesta del modelo (a veces viene con texto o ```json alrededor). */
export function jsonDeRespuesta(texto: string): HojaLeida {
  const sinCerco = texto.replace(/```(?:json)?/gi, "");
  const desde = sinCerco.indexOf("{");
  const hasta = sinCerco.lastIndexOf("}");
  if (desde < 0 || hasta <= desde) throw new Error("La IA no devolvió los renglones.");
  return JSON.parse(sinCerco.slice(desde, hasta + 1)) as HojaLeida;
}

/** Código de barras escrito dentro de la descripción: "C.Barra: 7798435050662", "Cód. barras 779…", "EAN: 779…". */
const BARRA_EN_TEXTO = /\s*[-–]?\s*\b(?:C(?:[OÓ]D)?\.?\s*(?:DE\s+)?BARRAS?|EAN(?:[- ]?13)?)(?:\s*:\s*(\d[\d ]{6,16}\d)?|\s+(\d[\d ]{6,16}\d))\s*$/i;

/** Separa el código de barras que viene al final de la descripción (y lo saca del nombre). */
export function barrasDeDescripcion(texto: string): { descripcion: string; barras: string | null } {
  const m = texto.match(BARRA_EN_TEXTO);
  if (!m || m.index === undefined) return { descripcion: texto, barras: null };
  const digitos = (m[1] ?? m[2] ?? "").replace(/\D/g, "");
  return { descripcion: texto.slice(0, m.index).trim(), barras: digitos.length >= 8 && digitos.length <= 14 ? digitos : null };
}

const limpiar = (t: string) => t.replace(/^[*\s]+/, "").replace(/"/g, "″").replace(/\s+/g, " ").trim().toUpperCase();
const redondear = (n: number) => Math.round(n * 100) / 100;
/** ¿Dan lo mismo? Con margen para los centavos que redondea cada proveedor. */
const cierra = (a: number, b: number) => Math.abs(a - b) <= Math.max(2, Math.abs(b) * 0.005);
const pesos = (n: number) => n.toLocaleString("es-AR", { maximumFractionDigits: 2 });

/** Código de barras leído que no cierra con su dígito verificador: no se guarda. */
export type Dudoso = { codigo: string; descripcion: string; leido: string };

/** Junta las hojas leídas (una por foto) en una factura, con los controles. */
export function facturaDeFotos(hojas: HojaLeida[]): Factura & { barras: Record<string, string>; dudosos: Dudoso[] } {
  const avisos: string[] = [];
  const renglones: RenglonFactura[] = [];
  const barras: Record<string, string> = {};
  const dudosos: Dudoso[] = [];
  let linea = 0;
  let totalDeclarado: number | null = null;

  for (const hoja of hojas) {
    for (const r of hoja.renglones ?? []) {
      linea++;
      const codigo = (r.codigo ?? "").toUpperCase().replace(/[^A-Z0-9\-/.]/g, "");
      const leida = barrasDeDescripcion(limpiar(r.descripcion ?? ""));
      const descripcion = leida.descripcion;
      let cantidad = numeroIA(r.cantidad);
      let costo = numeroIA(r.precio_unitario);
      const total = numeroIA(r.total);
      const nombre = descripcion || `renglón ${linea}`;

      if (!codigo) {
        avisos.push(`Renglón ${linea} (${nombre}): no se leyó el código, no se carga.`);
        continue;
      }
      // Completar con los otros dos datos lo que falte
      if (costo === null && cantidad && total !== null) costo = redondear(total / cantidad);
      if (cantidad === null && costo && total !== null) cantidad = Math.round(total / costo);
      if (cantidad === null || costo === null || cantidad <= 0 || costo < 0) {
        avisos.push(`Renglón ${linea} (${nombre}): no se leyó bien la cantidad o el precio, no se carga.`);
        continue;
      }
      if (total !== null && !cierra(cantidad * costo, total)) {
        const otra = costo > 0 ? total / costo : 0;
        if (otra >= 1 && Math.abs(otra - Math.round(otra)) < 0.01) {
          // el total y el precio cierran con otra cantidad: es la cantidad la que se leyó mal
          avisos.push(`Renglón ${linea} (${nombre}): la cantidad se leyó ${cantidad}; con el precio y el total da ${Math.round(otra)}. Revisalo.`);
          cantidad = Math.round(otra);
        } else {
          avisos.push(`Renglón ${linea} (${nombre}): ${cantidad} × $${pesos(costo)} no da el total de $${pesos(total)}. Revisalo con la factura.`);
        }
      }
      // el de la columna, o si no el que venía escrito en la descripción; sólo si cierra el dígito
      // verificador (un número mal leído guardaría un código equivocado)
      const leidos = [(r.codigo_barras ?? "").replace(/\D/g, ""), leida.barras ?? ""].filter((x) => x.length >= 8 && x.length <= 14);
      const bueno = leidos.find(codigoBarrasValido);
      if (bueno) barras[codigo] = bueno;
      else if (leidos.length) dudosos.push({ codigo, descripcion: nombre, leido: leidos[0]! });
      renglones.push({
        linea, codigo, descripcion: descripcion || codigo, adicional: r.adicional ? limpiar(r.adicional) || null : null,
        cantidad, costo: redondear(costo), total: redondear(total ?? cantidad * costo),
      });
    }
    const t = numeroIA(hoja.total_factura);
    if (t !== null) totalDeclarado = t; // el pie está en la última hoja
  }

  if (!renglones.length) avisos.unshift("No se pudo leer ningún renglón. Probá con otra foto: derecha, con buena luz y que se vea la hoja entera.");
  const totalLeido = redondear(renglones.reduce((s, r) => s + r.total, 0));
  if (totalDeclarado === null) {
    avisos.push("No se ve el total al pie: fijate que estén todas las hojas.");
  } else if (!cierra(totalLeido, totalDeclarado)) {
    avisos.push(`La suma de los renglones da $${pesos(totalLeido)} y la factura dice $${pesos(totalDeclarado)}: falta algún renglón o hay uno mal leído.`);
  }
  const primera = hojas.find((h) => h.proveedor?.trim()) ?? hojas[0];
  return {
    proveedor: primera?.proveedor?.trim() ?? "",
    numero: hojas.find((h) => h.numero?.trim())?.numero?.trim() ?? null,
    renglones,
    // Si cierra el total con lo leído, damos por completa la cantidad de renglones
    control: { renglonesDeclarados: totalDeclarado !== null && cierra(totalLeido, totalDeclarado) ? renglones.length : null, totalDeclarado, totalLeido },
    avisos,
    barras,
    dudosos,
  };
}

/** La foto de una hoja partida en dos (arriba y abajo, con una franja en común): se juntan los renglones. */
export const PARTE_ARRIBA = 0.56;
export const PARTE_ABAJO = 0.44; // desde dónde empieza la de abajo (la franja 44%–56% sale en las dos)

const claveRenglon = (x: NonNullable<HojaLeida["renglones"]>[number]) =>
  [(x.codigo ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""), (x.adicional ?? "").trim().toUpperCase()].join("|");
/** Qué tan completo vino un renglón (en la franja en común, uno de los dos puede estar cortado). */
const completo = (x: NonNullable<HojaLeida["renglones"]>[number]) =>
  [x.codigo, x.cantidad, x.precio_unitario, x.total].filter((v) => v !== null && v !== undefined && v !== "").length * 1000 + (x.descripcion ?? "").length;

/**
 * Junta lo leído de las dos mitades de una hoja: los renglones de la franja en común salen en las dos,
 * así que se busca la mayor coincidencia entre el final de la de arriba y el principio de la de abajo
 * (por código y modelo) y de cada par repetido queda el que vino más completo.
 */
export function unirMitades(arriba: HojaLeida, abajo: HojaLeida): HojaLeida {
  const a = arriba.renglones ?? [];
  const b = abajo.renglones ?? [];
  let k = 0;
  for (let n = Math.min(a.length, b.length, 10); n > 0; n--) {
    if (a.slice(-n).every((x, i) => claveRenglon(x) === claveRenglon(b[i]!))) { k = n; break; }
  }
  const comunes = Array.from({ length: k }, (_, i) => {
    const x = a[a.length - k + i]!, y = b[i]!;
    return completo(y) > completo(x) ? y : x;
  });
  return {
    proveedor: arriba.proveedor ?? abajo.proveedor ?? null,
    numero: arriba.numero ?? abajo.numero ?? null,
    renglones: [...a.slice(0, a.length - k), ...comunes, ...b.slice(k)],
    total_factura: abajo.total_factura ?? arriba.total_factura ?? null,
  };
}
