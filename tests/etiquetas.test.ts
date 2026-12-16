import { describe, expect, test } from "vitest";
import { barrasEan13, codigoBarrasValido, digitoEan13, esEan13, franjasEan13 } from "@/lib/ean13";
import { FORMATOS, hojasNecesarias, numerosEan, pdfEtiquetas, porHoja } from "@/lib/etiquetas";
import { codigoInterno } from "@/lib/etiquetasLista";

describe("EAN-13", () => {
  test("dígito verificador y validación", () => {
    expect(digitoEan13("779843505066")).toBe(2);
    expect(esEan13("7798435050662")).toBe(true);
    expect(esEan13("7798435050663")).toBe(false);
    expect(esEan13("PB-000123")).toBe(false);
  });

  test("las barras: 95 franjas, guardas y la primera cifra en la paridad", () => {
    const f = franjasEan13("4006381333931"); // ejemplo clásico de EAN-13
    expect(f).toHaveLength(95);
    expect(f.startsWith("101")).toBe(true);
    expect(f.slice(45, 50)).toBe("01010");
    expect(f.endsWith("101")).toBe(true);
    // las barras sumadas ocupan lo mismo que los «1»
    expect(barrasEan13("4006381333931").reduce((s, [, a]) => s + a, 0)).toBe([...f].filter((c) => c === "1").length);
  });

  test("código interno: 20 + número del PB + verificador (igual que la base)", () => {
    expect(codigoInterno("PB-000123", digitoEan13)).toBe("2000000001234");
    expect(esEan13(codigoInterno("PB-001870", digitoEan13))).toBe(true);
    expect(numerosEan("2000000001234")).toBe("2 000000 001234");
  });
});

describe("hojas de etiquetas", () => {
  test("cada tamaño entra en una hoja A4", () => {
    for (const f of Object.values(FORMATOS)) {
      expect(f.mx * 2 + f.cols * f.ancho + (f.cols - 1) * f.gx).toBeLessThanOrEqual(210.01);
      expect(f.my * 2 + f.filas * f.alto + (f.filas - 1) * f.gy).toBeLessThanOrEqual(297.01);
      // el código entra a lo ancho con su margen en blanco
      expect(f.modulo * (95 + 14)).toBeLessThan(f.ancho);
    }
    expect([porHoja(FORMATOS.chico), porHoja(FORMATOS.mediano), porHoja(FORMATOS.grande)]).toEqual([65, 40, 24]);
  });

  test("hojas necesarias, contando las que se saltean", () => {
    expect(hojasNecesarias(40, FORMATOS.mediano)).toBe(1);
    expect(hojasNecesarias(40, FORMATOS.mediano, 2)).toBe(2);
    expect(hojasNecesarias(0, FORMATOS.mediano)).toBe(0);
  });

  test("arma el PDF: hojas de etiquetas y la lista", async () => {
    const pdf = await pdfEtiquetas(
      [{ sku: "PB-000123", nombre: "Perfume de prueba con un nombre muy largo que no entra", codigo: "2000000001234", cantidad: 30 },
       { sku: "PB-000124", nombre: "Pelota", codigo: "7798435050662", cantidad: 1 }],
      FORMATOS.grande, { inicio: 5 },
    );
    const texto = await pdf.text();
    expect(texto.startsWith("%PDF")).toBe(true);
    // 4 salteadas + 31 etiquetas = 35 → 2 hojas de 24, más la lista
    expect(texto.match(/\/Type \/Page\b/g)).toHaveLength(3);
  });
});

test("código de barras válido: EAN-8, UPC-A, EAN-13 y GTIN-14 con su verificador", () => {
  expect(codigoBarrasValido("96385074")).toBe(true);        // EAN-8
  expect(codigoBarrasValido("036000291452")).toBe(true);    // UPC-A
  expect(codigoBarrasValido("7798435050662")).toBe(true);   // EAN-13
  expect(codigoBarrasValido("00012345678905")).toBe(true);  // GTIN-14
  expect(codigoBarrasValido("7798435050663")).toBe(false);  // un número cambiado
  expect(codigoBarrasValido("779843505066")).toBe(false);   // le falta uno
  expect(codigoBarrasValido("77984350506")).toBe(false);    // 11 números: no es un código de producto
});
