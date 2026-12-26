// Datos y reglas de la factura que usan la pantalla, el PDF y el servidor.
import type { Comprobante, ConfigArca } from "@/lib/supabase/database.types";

export const FACTURA_C = 11, NOTA_CREDITO_C = 13;
/** Desde este importe hay que identificar al consumidor final (RG ARCA 5824/2026). */
export const TOPE_SIN_IDENTIFICAR = 10_000_000;
export const CONDICIONES = [
  { id: 5, texto: "Consumidor final" }, { id: 6, texto: "Monotributista" }, { id: 1, texto: "Responsable inscripto" }, { id: 4, texto: "Exento" },
];
export const nombreCondicion = (id: number) => CONDICIONES.find((c) => c.id === id)?.texto ?? "";
export const nombreDoc = (tipo: number) => ({ 80: "CUIT", 86: "CUIL", 96: "DNI" } as Record<number, string>)[tipo] ?? "";

export function cuitValido(c: string): boolean {
  if (!/^\d{11}$/.test(c)) return false;
  const s = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((t, p, i) => t + p * Number(c[i]), 0);
  const v = (11 - (s % 11)) % 11;
  return v !== 10 && v === Number(c[10]);
}
export const cuitLindo = (c: string) => (c.length === 11 ? `${c.slice(0, 2)}-${c.slice(2, 10)}-${c.slice(10)}` : c);

/** Lo que se escribió → el tipo y número que espera ARCA. Vacío = consumidor final sin identificar. */
export function leerDocumento(texto: string, condicion: number): { doc_tipo: number; doc_nro: string } | { error: string } {
  const n = texto.replace(/[\s.\-/]/g, "");
  if (!n) return condicion === 5 ? { doc_tipo: 99, doc_nro: "0" } : { error: "Hace falta el CUIT" };
  if (!/^\d+$/.test(n)) return { error: "Van solo números" };
  if (n.length === 11) {
    if (!cuitValido(n)) return { error: "Ese número no existe: revisá si falta o está cambiado algún dígito" };
    return { doc_tipo: condicion === 5 && n.startsWith("2") ? 86 : 80, doc_nro: n };
  }
  if (condicion !== 5) return { error: "Hace falta el CUIT, de 11 números" };
  if (n.length === 7 || n.length === 8) return { doc_tipo: 96, doc_nro: n };
  return { error: "El CUIL lleva 11 números y el DNI, 7 u 8" };
}

export const numeroComprobante = (puntoVenta: number, numero: number) => `${String(puntoVenta).padStart(5, "0")}-${String(numero).padStart(8, "0")}`;
export const nombreComprobante = (tipo: number) => (tipo === NOTA_CREDITO_C ? "Nota de crédito C" : "Factura C");

/** Lo que lleva el QR (especificación de ARCA, versión 1). */
export function urlQr(c: Comprobante): string {
  const datos = {
    ver: 1, fecha: c.fecha, cuit: Number(c.cuit), ptoVta: c.punto_venta, tipoCmp: c.tipo, nroCmp: c.numero, importe: Number(c.importe), moneda: "PES", ctz: 1,
    ...(c.doc_tipo === 99 ? {} : { tipoDocRec: c.doc_tipo, nroDocRec: Number(c.doc_nro) }), tipoCodAut: "E", codAut: Number(c.cae),
  };
  return `https://www.arca.gob.ar/fe/qr/?p=${btoa(JSON.stringify(datos))}`;
}

export const ARCA_INICIAL: ConfigArca = {
  ambiente: "prueba", cuit: "", razon_social: "", domicilio: "Av. 9 de Julio 255, Coronel Moldes, Córdoba", punto_venta: 0,
  condicion: "Responsable Monotributo", ingresos_brutos: "", inicio: "",
};
/** Qué falta completar para poder facturar (vacío = está todo). */
export function faltaConfigurar(c: ConfigArca): string[] {
  return [
    !cuitValido(c.cuit) && "el CUIT", !c.razon_social.trim() && "el nombre o razón social", !c.domicilio.trim() && "el domicilio",
    !(c.punto_venta >= 1 && c.punto_venta <= 99998) && "el punto de venta", !c.ingresos_brutos.trim() && "Ingresos Brutos", !c.inicio && "el inicio de actividades",
  ].filter((x): x is string => !!x);
}
