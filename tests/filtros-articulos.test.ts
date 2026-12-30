import { describe, expect, it } from "vitest";
import { columnasDeFiltros, conDato, conFiltros, conLista, conPrecio, diaArgentino, escribirFiltros, filtrosPuestos, leerFiltros, SIN_FILTROS, type Filtros } from "@/lib/filtrosArticulos";

/** Anota lo que se le pide a la consulta. */
function pedidos(f: Filtros): string[] {
  const r: string[] = [];
  const q: unknown = new Proxy({}, { get: (_, m) => (...a: unknown[]) => { r.push(`${String(m)} ${a.map((x) => (Array.isArray(x) ? x.join("/") : String(x))).join(" ")}`); return q; } });
  conFiltros(q, f);
  return r;
}
const nombres = { categoria: [{ id: 1, nombre: "Juguetería" }], marca: [{ id: 3, nombre: "DURAVIT" }, { id: 8, nombre: "WABRO" }], proveedor: [{ id: 1, nombre: "Coronel" }] };

describe("filtros de Artículos en la dirección", () => {
  it("ida y vuelta con todo combinado", () => {
    const t = "sinfoto,conbarras,estado:publicado.borrador,hay:pocas,categoria:1,marca:!3.8,precio:1000-5000,creado:2026-12-01_,actualizado:_2026-12-20,orden:caro";
    expect(escribirFiltros(leerFiltros(t))).toBe(t);
  });
  it("los enlaces de antes siguen andando", () => {
    expect(leerFiltros("ocultos").estados).toEqual(["borrador", "archivado"]);
    expect(leerFiltros("agotados").disponibilidad).toEqual(["agotado"]);
    expect(leerFiltros("sinmarca").datos).toEqual({ marca: "sin" });
    expect(leerFiltros("ofertas").datos).toEqual({ oferta: "con" });
    expect(leerFiltros("sinfoto", "1").listas).toEqual({ proveedor: { ids: [1], menos: false } });
  });
  it("lo que no se entiende se ignora", () => expect(escribirFiltros(leerFiltros("cualquiera,marca:x),precio:a-b,creado:ayer_,estado:nada,orden:raro"))).toBe(""));
});

describe("filtros que no pueden ir juntos", () => {
  it("«sin marca» saca las marcas elegidas, y al revés", () => {
    const con = conLista(SIN_FILTROS, "marca", { ids: [3], menos: false });
    const sin = conDato(con, "marca", "sin");
    expect(sin.listas).toEqual({});
    expect(conLista(sin, "marca", { ids: [3], menos: false }).datos).toEqual({});
  });
  it("«sin precio» y un rango de precio", () => {
    expect(conPrecio(conDato(SIN_FILTROS, "precio", "sin"), { desde: 100 }).datos).toEqual({});
    expect(conDato(conPrecio(SIN_FILTROS, { desde: 100 }), "precio", "sin").precio).toEqual({});
  });
});

describe("la consulta", () => {
  it("con código de barras pero sin foto (y sin los archivados)", () =>
    expect(pedidos(leerFiltros("conbarras,sinfoto"))).toEqual(["neq estado archivado", "filter sin_foto is true", "filter sin_barras is false"]));
  it("sin filtros, o solo con el orden, no saca nada", () => {
    expect(pedidos(SIN_FILTROS)).toEqual([]);
    expect(pedidos(leerFiltros("orden:caro"))).toEqual([]);
  });
  it("si se elige el estado, manda ese", () => expect(pedidos(leerFiltros("sinmarca,estado:archivado"))).toEqual(["in estado archivado", "is marca_id null"]));
  it("todas menos una marca incluye a los que no tienen", () =>
    expect(pedidos(leerFiltros("marca:!3.8"))).toContain("or marca_id.is.null,marca_id.not.in.(3,8)"));
  it("«hasta» incluye el día entero, en hora argentina", () =>
    expect(pedidos(leerFiltros("creado:2026-12-01_2026-12-31"))).toEqual(["neq estado archivado", "gte creado 2026-12-01T00:00:00-03:00", "lt creado 2027-01-01T00:00:00-03:00"]));
  it("el costo se filtra sin traerlo", () => expect(columnasDeFiltros(leerFiltros("sincosto"))).toBe(",f_costo:productos_privado()"));
});

describe("lo que está puesto", () => {
  it("un cartel por filtro, y cada uno se saca solo", () => {
    const p = filtrosPuestos(leerFiltros("sinfoto,marca:!3,precio:1000-,orden:caro"), nombres);
    expect(p.map((x) => x.texto.replace(/\s/g, " "))).toEqual(["Sin foto", "Marca menos: DURAVIT", "Desde $ 1.000"]);
    expect(escribirFiltros(p[1]!.sin)).toBe("sinfoto,precio:1000-,orden:caro");
  });
  it("de noche sigue siendo el mismo día en Argentina", () => expect(diaArgentino(0, new Date("2026-12-31T01:00:00Z"))).toBe("2026-12-30"));
});
