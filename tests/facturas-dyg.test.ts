import { describe, expect, test } from "vitest";
import { leerFactura, type TextoPdf } from "@/lib/facturas";
import { cantidadDyg, importeDyg } from "@/lib/facturas/dyg";

// Factura con el formato de DyG (datos inventados: ni cliente, ni CUIT, ni precios reales).
const t = (x: number, y: number, texto: string, pagina = 1): TextoPdf => ({ pagina, x, y, ancho: texto.length * 5, texto });
const fila = (y: number, cod: string, cant: string, desc: string, unit: string, fin: string, total: string): TextoPdf[] => [
  t(40, y, cod), t(85, y, cant), t(120, y, desc), t(390, y, unit), t(455, y, "-%10,00"), t(495, y, fin), t(545, y, total),
];

const FACTURA: TextoPdf[] = [
  t(40, 800, "DyG Juguetes y Regalos"), t(400, 800, "FC B 0002-00000001"), t(40, 780, "CLIENTE DE PRUEBA"),
  t(40, 740, "Cód."), t(85, 740, "Cant."), t(120, 740, "Descripción"), t(390, 740, "P.Unit."), t(455, 740, "D/R"),
  t(495, 740, "P.U. Final"), t(545, 740, "Total"),
  ...fila(720, "6329", "12,000", "** GORRO NAVIDEÑO 6012-A", "$526,130", "$473,520", "$5.682,200"),
  ...fila(705, "14844", "2,000", "CASITA DE MUÑECAS DE PRUEBA 128", "$33.252,480", "$29.927,230", "$59.854,460"),
  ...fila(690, "50445", "3", "BINGO 2734 DITOYS", "12.349,12", "11.114,21", "33.342,62"),
  t(120, 680, "MODELOS SURTIDOS"),
  t(420, 60, "Total:"), t(545, 60, "$98.879,280"),
];

describe("factura de DyG", () => {
  test("números con $ y 2 o 3 decimales", () => {
    expect(importeDyg("$5.682,200")).toBe(5682.2);
    expect(importeDyg("473,52")).toBe(473.52);
    expect(importeDyg("-%10,00")).toBeNull();
    expect(cantidadDyg("12,000")).toBe(12);
    expect(cantidadDyg("1,500")).toBe(1.5);
    expect(cantidadDyg("3")).toBe(3);
  });

  test("lee renglones, costo con el descuento y controla el total", () => {
    const f = leerFactura(FACTURA);
    expect(f.proveedor).toBe("DyG");
    expect(f.numero).toBe("0002-00000001");
    expect(f.renglones.map((r) => [r.codigo, r.cantidad, r.costo, r.total])).toEqual([
      ["6329", 12, 473.52, 5682.2],
      ["14844", 2, 29927.23, 59854.46],
      ["50445", 3, 11114.21, 33342.62],
    ]);
    expect(f.renglones[0]!.descripcion).toBe("GORRO NAVIDEÑO 6012-A");
    expect(f.renglones[2]!.descripcion).toBe("BINGO 2734 DITOYS MODELOS SURTIDOS");
    expect(f.control.totalDeclarado).toBe(98879.28);
    expect(f.control.totalLeido).toBe(98879.28);
    expect(f.avisos).toEqual([]);
  });

  test("avisa si el total no cierra y saca los ceros de adelante del código", () => {
    const f = leerFactura([...FACTURA.filter((x) => x.texto !== "$98.879,280"), t(545, 60, "$100.000,00"),
      ...fila(670, "014845", "1,000", "OTRO ARTICULO", "$10,00", "$9,00", "$9,00")]);
    expect(f.renglones.at(-1)!.codigo).toBe("14845");
    expect(f.avisos.join(" ")).toMatch(/suma/);
  });
});
