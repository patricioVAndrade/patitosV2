import { describe, expect, test } from "vitest";
import { avisoVigente, diasDesde, enRango, hoyArgentina, leerAjustes, TEMPORADA_INICIAL, temporadaDeHoy } from "@/lib/temporada";

describe("temporadas de Navidad y Reyes", () => {
  test("fechas dentro y fuera, también cruzando el año", () => {
    expect(enRango("12-08", "12-01", "12-26")).toBe(true);
    expect(enRango("12-27", "12-01", "12-26")).toBe(false);
    expect(enRango("01-03", "12-20", "01-06")).toBe(true);
    expect(enRango("11-30", "12-20", "01-06")).toBe(false);
  });
  test("por fechas: Navidad hasta el 26, Reyes del 27 al 6 y después nada", () => {
    expect(temporadaDeHoy(TEMPORADA_INICIAL, "2026-11-30")).toBeNull();
    expect(temporadaDeHoy(TEMPORADA_INICIAL, "2026-12-01")).toBe("navidad");
    expect(temporadaDeHoy(TEMPORADA_INICIAL, "2026-12-26")).toBe("navidad");
    expect(temporadaDeHoy(TEMPORADA_INICIAL, "2026-12-27")).toBe("reyes");
    expect(temporadaDeHoy(TEMPORADA_INICIAL, "2027-01-06")).toBe("reyes");
    expect(temporadaDeHoy(TEMPORADA_INICIAL, "2027-01-07")).toBeNull();
    expect(temporadaDeHoy(TEMPORADA_INICIAL, "2027-12-08")).toBe("navidad"); // vuelve sola
  });
  test("siempre, apagada y cuando se pisan", () => {
    const { navidad, reyes } = TEMPORADA_INICIAL;
    expect(temporadaDeHoy({ navidad: { ...navidad, modo: "si" }, reyes }, "2026-12-29")).toBe("navidad"); // a mano gana a fechas
    expect(temporadaDeHoy({ navidad, reyes: { ...reyes, modo: "si" } }, "2026-12-08")).toBe("reyes");
    expect(temporadaDeHoy({ navidad, reyes: { ...reyes, modo: "no" } }, "2026-12-29")).toBeNull();
    expect(temporadaDeHoy({ navidad: { ...navidad, hasta: "12-31" }, reyes }, "2026-12-29")).toBe("reyes");
    expect(temporadaDeHoy(null, "2026-12-10")).toBe("navidad"); // sin configurar: las fechas de siempre
  });
  test("días desde que empezó, también cruzando el año", () => {
    expect(diasDesde("12-27", "2026-12-27")).toBe(1);
    expect(diasDesde("12-27", "2026-12-29")).toBe(3);
    expect(diasDesde("12-27", "2027-01-06")).toBe(11);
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
    // lo guardado antes de que existiera Reyes: conserva lo de Navidad y suma las fechas de Reyes
    const vieja = { navidad: { modo: "no", desde: "12-05", hasta: "12-25" } };
    expect(leerAjustes({ temporada: vieja, aviso: null }).temporada).toEqual({ ...vieja, reyes: TEMPORADA_INICIAL.reyes });
    expect(leerAjustes({ temporada: null, aviso: { texto: "hola", desde: null, hasta: null } }).aviso.texto).toBe("hola");
  });
});
