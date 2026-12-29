import { describe, expect, it } from "vitest";
import { codigoConProveedor, codigoSinProveedor, otroProveedor } from "@/lib/codigoProveedor";

describe("código junto con el proveedor", () => {
  it("se guarda con el proveedor adelante y se lee como lo escribe el proveedor", () => {
    expect(codigoConProveedor("DyG", "1234")).toBe("DYG-1234");
    expect(codigoSinProveedor("DyG", "DYG-1234")).toBe("1234");
    expect(codigoSinProveedor("DyG", "1234")).toBe("1234");
    expect(codigoSinProveedor("Coronel", "DYG-1234")).toBe("DYG-1234");
  });
  it("sólo pregunta cuando se sabe que es de otro proveedor", () => {
    expect(otroProveedor({ tipo: "proveedor", proveedor_id: 1, producto_proveedor_id: 1 }, 3)).toBe(1);
    // el código manda: el artículo puede ser de Coronel y tener también el código de DyG
    expect(otroProveedor({ tipo: "proveedor", proveedor_id: 3, producto_proveedor_id: 1 }, 3)).toBeNull();
    // código viejo sin proveedor: vale el del artículo
    expect(otroProveedor({ tipo: "legado", proveedor_id: null, producto_proveedor_id: 1 }, 3)).toBe(1);
    expect(otroProveedor({ tipo: "legado", proveedor_id: null, producto_proveedor_id: null }, 3)).toBeNull();
    expect(otroProveedor({ tipo: "barras", proveedor_id: null, producto_proveedor_id: 1 }, 3)).toBeNull();
  });
});
