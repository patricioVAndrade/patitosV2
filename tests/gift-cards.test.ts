import { describe, expect, it } from "vitest";
import { barrasCode128 } from "@/lib/code128";
import { codigoGift, fechaVence, giftLinda } from "@/lib/giftcards/codigo";
import { DISENOS, disenoPorId, disenosIntercalados } from "@/lib/giftcards/disenos";
import { montoEscrito } from "@/lib/formato";

it("reconoce el código como lo mande el lector o lo escriban", () => {
  expect(codigoGift("gc-7k3m-9qxt")).toBe("GC7K3M9QXT");
  expect(codigoGift(" GC'7K3M'9QXT ")).toBe("GC7K3M9QXT"); // lector con el teclado en español: el guion sale como '
  for (const otro of ["7798123456789", "PB01234", "GC7K3M9QX", "GC0K3M9QXT"]) expect(codigoGift(otro)).toBeNull();
  expect(giftLinda("GC7K3M9QXT")).toBe("GC-7K3M-9QXT");
  expect(fechaVence("2027-02-20")).toBe("20/02/2027");
});

it("Code 128: mismas barras que otro generador (zxing)", () => {
  const { barras, modulos } = barrasCode128("GC7K3M9QX2");
  let x = 0, anchos = "";
  for (const [desde, n] of barras) { if (desde > x) anchos += desde - x; anchos += n; x = desde + n; }
  expect(anchos).toBe("2112142113131313213121311123312211321131233211222113313311212232112213122331112");
  expect(modulos).toBe(145);
  expect(() => barrasCode128("ñ")).toThrow();
});

describe("diseños", () => {
  it("se intercalan: sigue el que viene después del último y no repite hasta dar la vuelta", () => {
    const ids = DISENOS.map((d) => d.id);
    expect(disenosIntercalados(3, undefined)).toEqual(ids.slice(0, 3));
    expect(disenosIntercalados(2, ids.at(-2))).toEqual([ids.at(-1), ids[0]]);
    expect(new Set(disenosIntercalados(ids.length, ids[2])).size).toBe(ids.length);
  });
  it("cada uno tiene su id; uno que ya no existe usa el primero", () => {
    expect(new Set(DISENOS.map((d) => d.id)).size).toBe(DISENOS.length);
    expect(disenoPorId("no-existe")).toBe(DISENOS[0]);
  });
});

it.each([["12.500", 12500], ["12500,5", 12500.5], ["$ 1.000,00", 1000], ["", 0], ["abc", 0]])("monto «%s» → %s", (t, n) => expect(montoEscrito(t)).toBe(n));
