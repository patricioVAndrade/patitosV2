// Descargas en Excel (.xlsx) desde el panel. La librería se carga solo al descargar.
export type ColumnaExcel = { titulo: string; ancho?: number; formato?: string };
export type HojaExcel = { nombre: string; columnas: ColumnaExcel[]; filas: (string | number | null)[][] };

export const FORMATO_PESOS = '"$"#,##0.00';

/** Arma y descarga un .xlsx con una o varias hojas (encabezado en negrita, columnas con ancho). */
export async function descargarExcel(archivo: string, hojas: HojaExcel[]) {
  const { default: escribir } = await import("write-excel-file/browser");
  const datos = hojas.map((h) => ({
    sheet: h.nombre.slice(0, 31),
    stickyRowsCount: 1,
    columns: h.columnas.map((c) => ({ width: c.ancho ?? 14 })),
    data: [
      h.columnas.map((c) => ({ value: c.titulo, fontWeight: "bold" as const, backgroundColor: "#FFE9A8" })),
      ...h.filas.map((f) => f.map((v, i) => (v === null || v === undefined || v === ""
        ? null
        : typeof v === "number"
          ? { value: v, type: Number, ...(h.columnas[i]?.formato ? { format: h.columnas[i]!.formato } : {}) }
          : { value: String(v), type: String }))),
    ],
  }));
  await escribir(datos as never).toFile(archivo.endsWith(".xlsx") ? archivo : `${archivo}.xlsx`);
}
