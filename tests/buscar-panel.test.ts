import { describe, expect, it } from "vitest";
import { codigoExactoPrimero, codigosVisibles, filtroConCodigo } from "@/lib/buscarPanel";

describe("buscar por código en el panel", () => {
  it("sin números no busca en los códigos", () => expect(filtroConCodigo("spiderman")).toBeNull());
  it("un código de DyG se busca en el nombre y en los códigos", () =>
    expect(filtroConCodigo("54313")).toBe('busqueda.ilike."%54313%",codigos_texto.ilike."%54313%"'));
  it("un número corto tiene que ser el código completo", () => expect(filtroConCodigo("657")).toContain('codigos_texto.ilike."% 657 %"'));
  it("el que tiene justo ese código va primero", () => {
    const f = [{ n: 1, codigos: [{ codigo: "7795431300001" }] }, { n: 2, codigos: [{ codigo: "54313" }] }];
    expect(codigoExactoPrimero(f, "54313").map((x) => x.n)).toEqual([2, 1]);
    expect(codigoExactoPrimero(f, "pelota").map((x) => x.n)).toEqual([1, 2]);
  });
  it("muestra el del proveedor y el de barras solo si se buscó", () => {
    const c = [{ codigo: "54313", tipo: "proveedor" }, { codigo: "7798310079115", tipo: "barras" }];
    expect(codigosVisibles(c)).toEqual(["54313"]);
    expect(codigosVisibles(c, "7798310079115")).toEqual(["54313", "7798310079115"]);
  });
});
