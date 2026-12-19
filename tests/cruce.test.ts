import { describe, expect, test } from "vitest";
import { agruparLista, type RenglonLista } from "@/lib/proveedores/coronel";
import { barrasQueFaltan, cruzar, indexar, palabrasDe, parecido, type Nuestro } from "@/lib/proveedores/cruce";
import { distanciaHuellas } from "@/lib/imagenes";

// Datos inventados con la forma de la lista de precios de Coronel (un renglón por modelo)
const r = (codtex: string, codnum: string, descri: string, barra: string, precio: string): RenglonLista =>
  ({ art_codtex: codtex, art_codnum: codnum, art_descri: descri, art_codbarra: barra, art_preclista: precio });

const LISTA = agruparLista([
  r("JAC", "900001", "PERFUME DE PRUEBA PRINCESAS 65CC X UNIDAD MARCA - 99246", "7790000000011", "2798.0000"),
  r("JAC", "900001", "PERFUME DE PRUEBA PRINCESAS 65CC X UNIDAD MARCA - 99246", "7790000000028", "2798.0000"),
  r("DUV", "900002", "CAMION VOLCADOR DE PRUEBA GRANDE 74X30CM - 202", "DUV900002", "18900.0000"),
  r("FIM", "900003", "ABACO DE PRUEBA 30 ANILLOS EN BOLSA - 701", "FIM900003", "14980.0000"),
  r("SBG", "900004", "MUÑECA DE PRUEBA SIRENA EN CAJA 33X16CM - 53743", "7790000000035", "5400.0000"),
]);

const nuestro = (x: Partial<Nuestro>): Nuestro => ({
  id: x.sku ?? "id", sku: "PB-1", nombre: "", estado: "publicado", del_proveedor: false, marca_id: null,
  precio: null, costo: null, thumb: null, huellas: [], codigos: [], ...x,
});

describe("lista de Coronel", () => {
  test("junta los modelos y sólo guarda códigos de barras que son números", () => {
    expect(LISTA).toHaveLength(4);
    expect(LISTA[0]).toEqual({ codigo: "JAC900001", nombre: "PERFUME DE PRUEBA PRINCESAS 65CC X UNIDAD MARCA - 99246", precioLista: 2798, barras: ["7790000000011", "7790000000028"] });
    expect(LISTA[1]!.barras).toEqual([]); // «DUV900002» en la columna de barras = no tiene
  });
});

describe("cruce con nuestros artículos", () => {
  const ix = indexar(LISTA);

  test("revisar precios: por código, cambió o no, y los que ya no están", () => {
    const c = cruzar([
      nuestro({ sku: "a", del_proveedor: true, codigos: ["JAC900001"], costo: 2500 }),
      nuestro({ sku: "b", del_proveedor: true, codigos: ["DUV900002"], costo: 18900.4 }),
      nuestro({ sku: "c", del_proveedor: true, codigos: ["JAC123456"], costo: 100 }),
    ], ix);
    expect(c.cambios.map((x) => [x.p.sku, x.costo])).toEqual([["a", 2798]]);
    expect(c.iguales).toBe(1);
    expect(c.noEncontrados.map((x) => x.sku)).toEqual(["c"]);
    expect(c.encontrados.map((x) => x.p.sku)).toEqual(["a", "b"]);
    expect(barrasQueFaltan(nuestro({ codigos: ["JAC900001", "7790000000011"] }), LISTA[0]!)).toEqual(["7790000000028"]);
  });

  test("de Coronel encontrado por código de barras: se revisa el precio y se ofrece sumarle el código", () => {
    const c = cruzar([nuestro({ sku: "a", del_proveedor: true, codigos: ["7790000000028"], costo: 2798 })], ix);
    expect(c.iguales).toBe(1);
    expect(c.seguros.map((x) => [x.p.sku, x.art.codigo, x.por])).toEqual([["a", "JAC900001", "barras"]]);
  });

  test("vincular: código de barras, código y nombre idéntico son seguros; nombre parecido, para confirmar", () => {
    const c = cruzar([
      nuestro({ sku: "barras", codigos: ["7790000000035"] }),
      nuestro({ sku: "codigo", codigos: ["FIM900003"] }),
      nuestro({ sku: "nombre", nombre: "Camion volcador de prueba grande 74x30cm - 202" }),
      nuestro({ sku: "parecido", nombre: "PERFUME PRINCESAS 65CC DE PRUEBA" }),
      nuestro({ sku: "nada", nombre: "PELOTA DE FUTBOL N5" }),
    ], ix);
    expect(c.seguros.map((x) => [x.p.sku, x.art.codigo, x.por])).toEqual([
      ["barras", "SBG900004", "barras"], ["codigo", "FIM900003", "codigo"], ["nombre", "DUV900002", "nombre"],
    ]);
    expect(c.probables.map((x) => [x.p.sku, x.candidatos[0]!.art.codigo])).toEqual([["parecido", "JAC900001"]]);
    expect(c.sinCoincidencia).toBe(1);
    expect(c.sinParecido).toHaveLength(1); // para buscarlo por foto
  });

  test("un artículo de Coronel que ya es de uno nuestro no se ofrece como parecido para otro", () => {
    const c = cruzar([
      nuestro({ sku: "ya", codigos: ["JAC900001"], del_proveedor: true, costo: 2798 }),
      nuestro({ sku: "otro", nombre: "PERFUME PRINCESAS 65CC DE PRUEBA" }),
    ], ix);
    expect(c.probables).toEqual([]);
    expect(c.sinCoincidencia).toBe(1);
  });

  test("parecido entre nombres", () => {
    expect(palabrasDe("Perfume de la Princesa x unidad")).toEqual(["perfume", "princesa"]);
    expect(parecido(["a", "b"], ["a", "b"])).toBe(1);
    expect(parecido(["a", "b"], ["c"])).toBe(0);
  });
});

test("distancia entre huellas: hexadecimal contra «0/1» de la base", () => {
  const hex = "f".repeat(32) + "0".repeat(32);
  const bits = "1".repeat(128) + "0".repeat(128);
  expect(distanciaHuellas(hex, bits)).toBe(0);
  expect(distanciaHuellas(hex, "1".repeat(129) + "0".repeat(127))).toBe(1);
  expect(distanciaHuellas("0".repeat(64), bits)).toBe(256); // foto lisa: no sirve para comparar
});

describe("cruce con las reglas de DyG (códigos numéricos cortos)", () => {
  const DYG = { esCodigo: (c: string) => /^\d{1,6}$/.test(c), vincularPorCodigo: false };
  const ix = indexar([
    { codigo: "54738", nombre: "PELOTA DE FUTBOL N5 TEXTURADA", precioLista: 9900, barras: [] },
    { codigo: "125", nombre: "OTRA COSA DE DYG", precioLista: 1000, barras: [] },
  ]);

  test("los de DyG se encuentran por su código; los que no están van a «no encontrados»", () => {
    const c = cruzar([
      nuestro({ sku: "a", del_proveedor: true, codigos: ["54738"], costo: 9000 }),
      nuestro({ sku: "b", del_proveedor: true, codigos: ["40001"], costo: 100 }),
    ], ix, DYG);
    expect(c.cambios.map((x) => [x.p.sku, x.costo])).toEqual([["a", 9900]]);
    expect(c.noEncontrados.map((p) => p.sku)).toEqual(["b"]);
  });

  test("un sin proveedor con un código viejo igual a uno de DyG no se vincula por código", () => {
    const c = cruzar([nuestro({ sku: "viejo", nombre: "AUTITO ROJO", codigos: ["125"] })], ix, DYG);
    expect(c.seguros).toEqual([]);
    // con las reglas de Coronel sí se vincularía (sus códigos no se confunden)
    expect(cruzar([nuestro({ sku: "viejo", nombre: "AUTITO ROJO", codigos: ["125"] })], ix).seguros).toHaveLength(1);
  });
});
