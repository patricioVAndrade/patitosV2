import { describe, expect, it } from "vitest";
import { cambiosDeFicha, type Ficha } from "@/lib/cambiosFicha";

const base: Ficha = {
  nombre: "CAMION ROJO", variantes: "", descripcion: "", categoriaId: 1, marcaId: null, proveedorId: 1, costo: "750", precio: "1500", precioAnterior: "",
  mostrarPrecio: false, enOferta: false, estado: "publicado", disponibilidad: "disponible", nuevoHasta: "2027-01-15", edadDesde: "", edadHasta: "",
  codigos: ["111"], codigoEscrito: "", notaEscrita: "", etiquetas: [1], fotos: ["a", "b"],
};
const nombres = {
  categorias: [{ id: 1, nombre: "Varios" }, { id: 2, nombre: "Rodados" }], marcas: [{ id: 5, nombre: "DURAVIT" }], proveedores: [{ id: 1, nombre: "Coronel" }],
  etiquetas: [{ id: 1, nombre: "Navidad" }, { id: 2, nombre: "Reyes" }], edades: [{ v: "12", t: "1 año" }],
};
const ver = (c: Partial<Ficha>) => cambiosDeFicha(base, { ...base, ...c }, nombres)
  .map((x) => `${x.campo}: ${x.antes ? `${x.antes} → ` : ""}${x.ahora}`.replace(/\u00a0/g, " ").replace(/\$ /g, "$"));

describe("cambios sin guardar de la ficha", () => {
  it("sin tocar nada, o escribiendo lo mismo de otra forma, no hay cambios", () => {
    expect(ver({})).toEqual([]);
    expect(ver({ nombre: " camion  rojo ", precio: "1500,00", descripcion: " " })).toEqual([]);
    expect(ver({ precioAnterior: "2000" })).toEqual([]); // sin oferta no se guarda
  });
  it("dice el valor de antes y el nuevo", () => {
    expect(ver({ precio: "2000", disponibilidad: "agotado", estado: "borrador" })).toEqual(["Precio Venta: $1.500 → $2.000", "Stock: disponible → agotado", "En la web: visible → oculto"]);
    expect(ver({ precio: "" })).toEqual(["Precio Venta: $1.500 → vacío"]);
    expect(ver({ enOferta: true, precioAnterior: "2000" })).toEqual(["Oferta: no → sí", "Precio anterior: $2.000"]);
    expect(ver({ categoriaId: 2, marcaId: 5, proveedorId: null, edadDesde: "12", nuevoHasta: "2027-02-01" })).toEqual([
      "Categoría: Varios → Rodados", "Marca: DURAVIT", "Proveedor: Coronel → vacío", "Edad desde: 1 año", "«¡Nuevo!» hasta: 15/01/2027 → 01/02/2027",
    ]);
  });
  it("fotos, códigos y etiquetas: lo que se agrega y lo que se quita", () => {
    expect(ver({ fotos: ["b", "c", "d"] })).toEqual(["Fotos: 2 nuevas y 1 quitada"]);
    expect(ver({ fotos: ["b", "a"] })).toEqual(["Fotos: otro orden"]);
    expect(ver({ codigos: ["222"], codigoEscrito: "33" })).toEqual(["Código para agregar: 222", "Código para quitar: 111", "Código escrito sin agregar: 33"]);
    expect(ver({ notaEscrita: " falta una caja " })).toEqual(["Nota sin agregar: falta una caja"]);
    expect(ver({ etiquetas: [2] })).toEqual(["Etiqueta para agregar: Reyes", "Etiqueta para quitar: Navidad"]);
  });
});
