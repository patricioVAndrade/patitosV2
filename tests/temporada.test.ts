import { describe, expect, test } from "vitest";
import { avisoVigente, enRango, esNavidad, hoyArgentina, leerAjustes, TEMPORADA_INICIAL } from "@/lib/temporada";

describe("temporada de Navidad", () => {
  test("fechas dentro y fuera, también cruzando el año", () => {
    expect(enRango("12-08", "12-01", "12-26")).toBe(true);
    expect(enRango("12-27", "12-01", "12-26")).toBe(false);
    expect(enRango("01-03", "12-20", "01-06")).toBe(true);
    expect(enRango("11-30", "12-20", "01-06")).toBe(false);
  });
  test("automática, siempre o apagada", () => {
    expect(esNavidad(TEMPORADA_INICIAL, "2026-12-08")).toBe(true);
    expect(esNavidad(TEMPORADA_INICIAL, "2026-12-27")).toBe(false);
    expect(esNavidad({ navidad: { modo: "si", desde: "12-01", hasta: "12-26" } }, "2026-07-01")).toBe(true);
    expect(esNavidad({ navidad: { modo: "no", desde: "12-01", hasta: "12-26" } }, "2026-12-08")).toBe(false);
    expect(esNavidad(null, "2026-12-10")).toBe(true); // sin configurar: las fechas de siempre
  });
  test("el día se toma en hora argentina", () => {
    // 1/12 a las 01:30 de Argentina = 30/11 por la noche en otros lados no; 04:30 UTC del 1/12
    expect(hoyArgentina(new Date("2026-12-01T02:30:00Z"))).toBe("2026-11-30");
    expect(hoyArgentina(new Date("2026-12-01T03:30:00Z"))).toBe("2026-12-01");
  });
  test("aviso: vacío no se muestra; respeta desde y hasta", () => {
    expect(avisoVigente({ texto: "  ", desde: null, hasta: null }, "2026-12-08")).toBeNull();
    expect(avisoVigente({ texto: "Abrimos el 24", desde: null, hasta: null }, "2026-12-08")).toBe("Abrimos el 24");
    const conFechas = { texto: "Abrimos el 24", desde: "2026-12-20", hasta: "2026-12-31" };
    expect(avisoVigente(conFechas, "2026-12-19")).toBeNull();
    expect(avisoVigente(conFechas, "2026-12-20")).toBe("Abrimos el 24");
    expect(avisoVigente(conFechas, "2026-12-31")).toBe("Abrimos el 24");
    expect(avisoVigente(conFechas, "2027-01-01")).toBeNull();
  });
  test("lee lo que viene de la base (o lo de siempre si falta)", () => {
    expect(leerAjustes(null).temporada).toEqual(TEMPORADA_INICIAL);
    expect(leerAjustes({ temporada: null, aviso: { texto: "hola", desde: null, hasta: null } }).aviso.texto).toBe("hola");
  });
});
