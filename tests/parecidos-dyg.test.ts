import { describe, expect, it } from "vitest";
import { candidatosDyg, elegidoSolo, terminosDyg } from "@/lib/proveedores/parecidosDyg";
import type { ArticuloDyg } from "@/lib/proveedores/dyg";

const art = (codigo: string, nombre: string, foto = true): ArticuloDyg => ({
  codigo, nombre, marca: null, rubro: null, precioLista: null, barras: [], fotos: foto ? [`https://dyg.ddns.net/scriptcase/tmp/${codigo}.jpg`] : [], modelos: [], fuente: "dyg",
});

describe("terminosDyg", () => {
  it("prefiere los modelos y las palabras largas, sin las genéricas", () => {
    expect(terminosDyg("JULIANA MI PRIMERA ASPIRADORA SISJUL058")).toEqual(["SISJUL058", "ASPIRADORA", "JULIANA"]);
    expect(terminosDyg("PUPPY HOUSE 2656 DITOYS ( CAMINAN Y LADRAN)")).toEqual(["2656", "CAMINAN", "DITOYS"]);
    expect(terminosDyg("SET DE UÑAS A PILA Y ACC EN CAJA")).toEqual(["UÑAS"]);
  });
});

describe("candidatosDyg", () => {
  const lista = [
    art("54563", "JULIANA MINI SWEET HELADERA JUL0197"),
    art("50001", "JULIANA MI PRIMERA ASPIRADORA SISJUL058"),
    art("50002", "JULIANA MI PRIMERA CAFETERA SISJUL006"),
    art("50003", "JULIANA MI PRIMERA ASPIRADORA SIN FOTO", false),
  ];

  it("ordena por parecido, sin repetidos y solo con foto", () => {
    const c = candidatosDyg("JULIANA ASPIRADORA", [...lista, ...lista], null);
    expect(c[0]!.art.codigo).toBe("50001");
    expect(c.map((x) => x.art.codigo)).not.toContain("50003");
    expect(new Set(c.map((x) => x.art.codigo)).size).toBe(c.length);
  });

  it("el del mismo código va aunque el nombre no se parezca", () => {
    const c = candidatosDyg("PELOTA DE FUTBOL", lista, art("99", "PELOTA FUTBOL N5 TEXTURADA"));
    expect(c[0]).toMatchObject({ mismoCodigo: true });
    expect(elegidoSolo(c)?.art.codigo).toBe("99");
  });

  it("elige solo si el nombre es casi igual y le saca ventaja al segundo", () => {
    expect(elegidoSolo(candidatosDyg("JULIANA MI PRIMERA ASPIRADORA SISJUL058", lista, null))?.art.codigo).toBe("50001");
    expect(elegidoSolo(candidatosDyg("JULIANA MI PRIMERA", lista, null))).toBeNull();
    // mismo código pero otro artículo (DyG reusó el código): no se elige solo
    expect(elegidoSolo(candidatosDyg("AUTO CARRERA WOODY", [], art("53159", "MUÑECA BEBOTE LLORON")))).toBeNull();
  });
});
