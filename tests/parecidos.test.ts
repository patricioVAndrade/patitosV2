import { describe, expect, test } from "vitest";
import { agruparParecidos, distancia, marcaParecida, parecido } from "@/lib/parecidos";

describe("marcas parecidas", () => {
  test("errores de tipeo y abreviaturas largas", () => {
    expect(marcaParecida("SEBIGUS", "Sabigus")).toBe(true);
    expect(marcaParecida("Duravit", "DURAVIT ")).toBe(true);
    expect(marcaParecida("Rasti", "Rastí")).toBe(true);
    expect(marcaParecida("Juliana", "Julian")).toBe(true);
    expect(marcaParecida("Mattel", "Hasbro")).toBe(false);
    expect(marcaParecida("SA", "SBG")).toBe(false); // muy cortas: no se adivina, se unen a mano
  });
  test("distancia", () => {
    expect(distancia("sebigus", "sabigus")).toBe(1);
    expect(distancia("", "abc")).toBe(3);
  });
});

describe("pedidos parecidos (cartitas)", () => {
  test("mismo pedido escrito distinto", () => {
    expect(parecido("Pelota de fútbol", "pelotas de futbol")).toBe(1);
    expect(parecido("muñeca bebote", "muneca bebote que llora")).toBeGreaterThanOrEqual(0.6);
    expect(parecido("bicicleta rodado 16", "bisicleta rodado 16")).toBe(1);
    expect(parecido("pelota", "bicicleta")).toBe(0);
  });
  test("agrupa y nombra cada grupo con lo más repetido", () => {
    const pedidos = ["Bicicleta rodado 16", "bicicleta rodado 16", "bisicleta rodado 16", "Pelota de futbol", "pelotas de fútbol", "Slime"];
    const g = agruparParecidos(pedidos, (x) => x);
    expect(g.map((x) => [x.nombre, x.items.length])).toEqual([["Bicicleta rodado 16", 3], ["Pelota de futbol", 2], ["Slime", 1]]);
  });
});

test("formas cortas: bici y bicicleta son lo mismo", () => {
  const g = agruparParecidos(["bici roja", "bicicleta roja", "bicis rojas", "lego"], (x) => x);
  expect(g[0]!.items).toHaveLength(3);
});
