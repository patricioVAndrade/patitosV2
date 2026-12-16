import { describe, expect, test } from "vitest";
import { agruparCoronel, claveMarca, marcaDeFabricante, nombreMarca, partesCodigo, urlFotoCoronel, type RenglonCoronel } from "@/lib/proveedores/coronel";

// Datos inventados con la forma que devuelve el servicio de Coronel
const fila = (x: Partial<RenglonCoronel>): RenglonCoronel => ({
  art_codtex: "JAC", art_codnum: "900001", adi_codigo: "", adi_descri: "",
  art_descri: "PERFUME DE PRUEBA 65CC X UNIDAD - 11111", art_codbarra: "",
  art_fabdescri: "MARCA PRUEBA", art_rubdescri: "PERFUMES", fotoArticulo: null,
  precio: 1400, precioInicial: "2000.0000", ...x,
});

describe("Coronel", () => {
  test("código de la factura → partes del link", () => {
    expect(partesCodigo("JAC284427")).toEqual({ codtex: "JAC", codnum: "284427" });
    expect(partesCodigo("COLO 288175")).toEqual({ codtex: "COLO", codnum: "288175" });
    expect(partesCodigo("PB-000123")).toBeNull();
  });

  test("la foto viene con «\\» en el medio y sólo se aceptan las de su servidor", () => {
    expect(urlFotoCoronel("https://imgcoronel.dyndns.org:70/10-08-2026\\JAC-900001.JPG")).toBe("https://imgcoronel.dyndns.org:70/10-08-2026/JAC-900001.JPG");
    expect(urlFotoCoronel("https://otro.com/x.jpg")).toBeNull();
    expect(urlFotoCoronel("https://imgcoronel.dyndns.org:70/sinfoto.jpg")).toBeNull();
    expect(urlFotoCoronel(null)).toBeNull();
  });

  test("junta los modelos del mismo código: un artículo con un código de barras y una foto por modelo", () => {
    const [a, ...resto] = agruparCoronel([
      fila({ adi_codigo: "BEL", adi_descri: "BELLA", art_codbarra: "7790000000011", fotoArticulo: "https://imgcoronel.dyndns.org:70/f\\JAC-900001-BEL.JPG" }),
      fila({ adi_codigo: "RAPU", adi_descri: "RAPUNZEL", art_codbarra: "7790000000028", fotoArticulo: "https://imgcoronel.dyndns.org:70/f\\JAC-900001-RAPU.JPG" }),
      fila({ art_codtex: "COLO", art_codnum: "900002", art_descri: "SET DE PRUEBA", art_codbarra: "5020000000017", precioInicial: null, precio: "999.5" }),
    ]);
    expect(resto).toHaveLength(1);
    expect(a).toMatchObject({
      codigo: "JAC900001", marca: "MARCA PRUEBA", precioLista: 2000,
      barras: ["7790000000011", "7790000000028"],
      fotos: ["https://imgcoronel.dyndns.org:70/f/JAC-900001-BEL.JPG", "https://imgcoronel.dyndns.org:70/f/JAC-900001-RAPU.JPG"],
    });
    expect(a!.modelos.map((m) => m.nombre)).toEqual(["BELLA", "RAPUNZEL"]);
    // sin precio de lista, el que haya
    expect(resto[0]!.precioLista).toBe(999.5);
  });

  test("el costo es el de lista, no el de la oferta", () => {
    expect(agruparCoronel([fila({ precio: 4466, precioInicial: "6380.0000" })])[0]!.precioLista).toBe(6380);
  });

  test("marcas: se comparan sin mayúsculas, tildes ni espacios, y las genéricas no cuentan", () => {
    expect(claveMarca("Di Toys")).toBe(claveMarca("DITOYS"));
    expect(claveMarca("Juguetería Ñandú")).toBe(claveMarca("JUGUETERIA ÑANDU"));
    expect(claveMarca("VARIOS")).toBeNull();
    expect(claveMarca("S/M")).toBeNull();
    expect(claveMarca("Sin marca")).toBeNull();
    expect(claveMarca("  ")).toBeNull();
    expect(claveMarca(null)).toBeNull();
    expect(nombreMarca("  di   toys ")).toBe("DI TOYS");
  });

  test("marca según el fabricante de Coronel", () => {
    const marcas = [{ id: 1, nombre: "BESTWAY" }, { id: 2, nombre: "YUYU" }, { id: 3, nombre: "JULIANA" }, { id: 4, nombre: "DITOYS" }, { id: 5, nombre: "SEBIGUS" }];
    const nada = new Map<string, number | null>();
    const m = (fab: string, nombre = "ARTICULO DE PRUEBA", rec = nada) => marcaDeFabricante(fab, nombre, marcas, rec);
    // lo que importa el mismo Coronel: sin marca
    expect(m("CORONEL IMPORTACION")).toEqual({ tipo: "sin" });
    expect(m("ALBERTO H. CORONEL")).toEqual({ tipo: "sin" });
    // una nuestra igual, o adentro del nombre del fabricante
    expect(m("Bestway")).toEqual({ tipo: "marca", id: 1 });
    expect(m("JUEGOS YUYU")).toEqual({ tipo: "marca", id: 2 });
    expect(m("JUEGOS Y JUGUETES- JULIANA")).toEqual({ tipo: "marca", id: 3 });
    // lo que ya se eligió: gana (también «sin marca»)
    expect(m("SBG", "PISTOLA LANZA AGUA", new Map([["sbg", 5]]))).toEqual({ tipo: "marca", id: 5 });
    expect(m("BESTWAY", "PILETA", new Map([["bestway", null]]))).toEqual({ tipo: "sin" });
    // desconocida: crearla sólo si está en el nombre del artículo; si no, sin marca (o una parecida)
    expect(m("INTEX", "PILETA INFLABLE 3 ANILLOS INTEX - 59421")).toEqual({ tipo: "preguntar", clave: "intex", nombre: "INTEX", sugerida: "crear" });
    expect(m("SBG", "PISTOLA LANZA AGUA RIVER PLATE")).toEqual({ tipo: "preguntar", clave: "sbg", nombre: "SBG", sugerida: "" });
    expect(m("DITOY", "PERFUME")).toEqual({ tipo: "preguntar", clave: "ditoy", nombre: "DITOY", sugerida: 4 });
  });
});
