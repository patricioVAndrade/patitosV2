import { describe, expect, test } from "vitest";
import { barrasDeDescripcion, facturaDeFotos, jsonDeRespuesta, numeroIA, type HojaLeida } from "@/lib/facturas/foto";

// Respuestas de la IA inventadas, con las dos formas de factura que llegan en foto:
// la de Coronel (código en dos partes y código de barras) y una con descuento y "P.U. Final".

describe("numeroIA", () => {
  test("acepta números y textos en formato argentino", () => {
    expect(numeroIA(24840)).toBe(24840);
    expect(numeroIA("24.840,000")).toBe(24840);
    expect(numeroIA("$ 2.234,11")).toBe(2234.11);
    expect(numeroIA("24.840")).toBe(24840);
    expect(numeroIA("12.5")).toBe(12.5);
    expect(numeroIA(null)).toBeNull();
    expect(numeroIA("—")).toBeNull();
  });
});

describe("jsonDeRespuesta", () => {
  test("saca el JSON aunque venga con texto o cercos alrededor", () => {
    expect(jsonDeRespuesta('Acá está:\n```json\n{"renglones": []}\n```').renglones).toEqual([]);
    expect(() => jsonDeRespuesta("No pude leer la imagen")).toThrow();
  });
});

describe("facturaDeFotos", () => {
  const coronel: HojaLeida = {
    proveedor: "Coronel Mayorista", numero: null,
    renglones: [
      { codigo: "AHC 141340", descripcion: "Carpa infantil de prueba 112x112cm", cantidad: 2, precio_unitario: 16398, total: 32796, codigo_barras: "6958868883409" },
      { codigo: "COR272446", descripcion: "Tateti de madera de prueba", cantidad: 6, precio_unitario: 1627.99, total: 9768, codigo_barras: "7790774424104" },
      { codigo: "CON253546", descripcion: "Cinta para regalo de prueba", adicional: "Fucsia", cantidad: 2, precio_unitario: 3448, total: 6896, codigo_barras: null },
    ],
    total_factura: 49460,
  };

  test("factura de Coronel: códigos juntos, controles que cierran y códigos de barras", () => {
    const f = facturaDeFotos([coronel]);
    expect(f.renglones.map((r) => r.codigo)).toEqual(["AHC141340", "COR272446", "CON253546"]);
    expect(f.renglones[0]!.descripcion).toBe("CARPA INFANTIL DE PRUEBA 112X112CM");
    expect(f.renglones[2]!.adicional).toBe("FUCSIA");
    expect(f.avisos).toEqual([]);
    expect(f.control).toEqual({ renglonesDeclarados: 3, totalDeclarado: 49460, totalLeido: 49460 });
    expect(f.barras).toEqual({ AHC141340: "6958868883409", COR272446: "7790774424104" });
    expect(f.proveedor).toBe("Coronel Mayorista");
  });

  test("dos hojas: junta los renglones y toma el total de la última", () => {
    const hoja1: HojaLeida = { numero: "0002-00060529", renglones: [{ codigo: "53758", descripcion: "** TIRO AL BLANCO", cantidad: 2, precio_unitario: 8814.97, total: 17629.94 }] };
    const hoja2: HojaLeida = { renglones: [{ codigo: "53875", descripcion: "JUEGO DE BAÑO", cantidad: "3,000", precio_unitario: "$9.687,600", total: "$29.062,800" }], total_factura: "$46.692,740" };
    const f = facturaDeFotos([hoja1, hoja2]);
    expect(f.renglones.map((r) => [r.linea, r.codigo, r.cantidad, r.costo])).toEqual([[1, "53758", 2, 8814.97], [2, "53875", 3, 9687.6]]);
    expect(f.renglones[0]!.descripcion).toBe("TIRO AL BLANCO"); // sin los asteriscos
    expect(f.numero).toBe("0002-00060529");
    expect(f.avisos).toEqual([]);
    expect(f.control.renglonesDeclarados).toBe(2);
  });

  test("cantidad leída como miles (2,000 → 2000): se corrige con el precio y el total, y avisa", () => {
    const f = facturaDeFotos([{ renglones: [{ codigo: "54313", descripcion: "TAMBOR", cantidad: 2000, precio_unitario: 22356, total: 44712 }], total_factura: 44712 }]);
    expect(f.renglones[0]!.cantidad).toBe(2);
    expect(f.avisos[0]).toMatch(/la cantidad se leyó 2000; con el precio y el total da 2/);
  });

  test("precio de otro renglón (foto torcida): no cierra, avisa y no cierra el total", () => {
    const f = facturaDeFotos([{
      renglones: [
        { codigo: "1", descripcion: "UNO", cantidad: 1, precio_unitario: 1000, total: 1000 },
        { codigo: "2", descripcion: "DOS", cantidad: 3, precio_unitario: 1000, total: 4500 },
      ],
      total_factura: 5500,
    }]);
    expect(f.avisos).toEqual(["Renglón 2 (DOS): 3 × $1.000 no da el total de $4.500. Revisalo con la factura."]);
    expect(f.control.renglonesDeclarados).toBe(2); // el total sí cierra: el error está en ese renglón
  });

  test("falta un renglón: la suma no da el total del pie", () => {
    const f = facturaDeFotos([{ renglones: [{ codigo: "1", descripcion: "UNO", cantidad: 1, precio_unitario: 1000, total: 1000 }], total_factura: 3000 }]);
    expect(f.avisos.at(-1)).toMatch(/La suma de los renglones da \$1\.000 y la factura dice \$3\.000/);
    expect(f.control.renglonesDeclarados).toBeNull();
  });

  test("renglones sin código o sin números no se cargan, y se avisa", () => {
    const f = facturaDeFotos([{ renglones: [
      { codigo: null, descripcion: "SIN CODIGO", cantidad: 1, precio_unitario: 10, total: 10 },
      { codigo: "X1", descripcion: "SIN NUMEROS", cantidad: null, precio_unitario: null, total: null },
      { codigo: "X2", descripcion: "SOLO TOTAL Y CANTIDAD", cantidad: 4, precio_unitario: null, total: 100 },
    ] }]);
    expect(f.renglones.map((r) => [r.codigo, r.costo])).toEqual([["X2", 25]]);
    expect(f.avisos).toHaveLength(3); // sin código, sin números, sin total al pie
  });

  test("sin renglones: explica qué hacer", () => {
    expect(facturaDeFotos([{ renglones: [] }]).avisos[0]).toMatch(/Probá con otra foto/);
  });
});

test("código de barras dentro de la descripción (factura de Coronel con «C.Barra:»)", () => {
  const f = facturaDeFotos([{
    proveedor: "Coronel Mayorista", numero: null, total_factura: 13398 + 12171.6 + 5875.8,
    renglones: [
      // la IA lo dejó en la descripción
      { codigo: "JAC 284427", descripcion: "PERFUME DE PRUEBA 50CC X1 JACTANS - 50662 - C.Barra: 7798435050662", cantidad: 3, precio_unitario: 4466, total: 13398, codigo_barras: null },
      // la IA lo puso en su lugar y además lo dejó en el texto
      { codigo: "JAC274597", descripcion: "PERFUME DE PRUEBA 5CC JACTANS - 50105 - C.Barra: 7798435050105", cantidad: 6, precio_unitario: 2028.6, total: 12171.6, codigo_barras: "7798435050105" },
      // sin número después de «C.Barra:»
      { codigo: "JAC274540", descripcion: "BODY SPLASH DE PRUEBA 65CC JACTANS - 99246 - C.Barra:", adicional: "Rapunzel", cantidad: 3, precio_unitario: 1958.6, total: 5875.8, codigo_barras: null },
    ],
  }]);
  expect(f.barras).toEqual({ JAC284427: "7798435050662", JAC274597: "7798435050105" });
  expect(f.renglones.map((r) => r.descripcion)).toEqual([
    "PERFUME DE PRUEBA 50CC X1 JACTANS - 50662",
    "PERFUME DE PRUEBA 5CC JACTANS - 50105",
    "BODY SPLASH DE PRUEBA 65CC JACTANS - 99246",
  ]);
  expect(f.avisos).toEqual([]);
});

test("barrasDeDescripcion: otras formas de escribirlo", () => {
  expect(barrasDeDescripcion("AUTO DE PRUEBA - EAN: 7790774424104")).toEqual({ descripcion: "AUTO DE PRUEBA", barras: "7790774424104" });
  expect(barrasDeDescripcion("AUTO DE PRUEBA COD. BARRAS 7790774424104")).toEqual({ descripcion: "AUTO DE PRUEBA", barras: "7790774424104" });
  expect(barrasDeDescripcion("PISTA 2 CARRILES 100CM")).toEqual({ descripcion: "PISTA 2 CARRILES 100CM", barras: null });
  // nombres que terminan parecido no se tocan
  expect(barrasDeDescripcion("MASA PLASTIC BARRA")).toEqual({ descripcion: "MASA PLASTIC BARRA", barras: null });
  expect(barrasDeDescripcion("CHOCOLATE C BARRA")).toEqual({ descripcion: "CHOCOLATE C BARRA", barras: null });
});

test("códigos de barras mal leídos de la foto: no cierran con el verificador y no se guardan", () => {
  const f = facturaDeFotos([{
    renglones: [
      // un número cambiado (…662 → …663)
      { codigo: "JAC 284427", descripcion: "PERFUME DE PRUEBA 50CC - C.Barra: 7798435050663", cantidad: 1, precio_unitario: 1000, total: 1000, codigo_barras: null },
      // la columna mal leída, pero en la descripción está bien: vale la de la descripción
      { codigo: "JAC 274597", descripcion: "PERFUME DE PRUEBA 5CC - C.Barra: 7798435050105", cantidad: 1, precio_unitario: 1000, total: 1000, codigo_barras: "779843505010" },
    ],
    total_factura: 2000,
  }]);
  expect(f.barras).toEqual({ JAC274597: "7798435050105" });
  expect(f.dudosos).toEqual([{ codigo: "JAC284427", descripcion: "PERFUME DE PRUEBA 50CC", leido: "7798435050663" }]);
});

test("hoja partida en dos: se juntan las mitades sin repetir los renglones de la franja en común", async () => {
  const { unirMitades } = await import("@/lib/facturas/foto");
  const r = (codigo: string, extra: Record<string, unknown> = {}) => ({ codigo, descripcion: `ARTICULO ${codigo}`, cantidad: 1, precio_unitario: 100, total: 100, ...extra });
  const unida = unirMitades(
    { proveedor: "Coronel", numero: "0005-1", renglones: [r("A1"), r("A2"), r("A3"), r("A4", { total: null, descripcion: "ARTI" })], total_factura: null },
    { proveedor: null, renglones: [r("A3"), r("A4"), r("A5")], total_factura: 500 },
  );
  expect(unida.renglones!.map((x) => x.codigo)).toEqual(["A1", "A2", "A3", "A4", "A5"]);
  expect(unida.renglones![3]!.total).toBe(100); // del par repetido queda el completo
  expect([unida.proveedor, unida.numero, unida.total_factura]).toEqual(["Coronel", "0005-1", 500]);
  // mismo código con distinto modelo («Adicional») no es repetido
  const modelos = unirMitades(
    { renglones: [r("JAC1", { adicional: "RAPUNZEL" }), r("JAC1", { adicional: "BELLA" })] },
    { renglones: [r("JAC1", { adicional: "BELLA" }), r("JAC1", { adicional: "CENICIENTA" })] },
  );
  expect(modelos.renglones!.map((x) => x.adicional)).toEqual(["RAPUNZEL", "BELLA", "CENICIENTA"]);
});
