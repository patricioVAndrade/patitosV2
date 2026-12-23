import { describe, expect, it } from "vitest";
import { atrasada, coincide, personasParecidas, pospuesta, telefonoWhatsApp, textoRecordatorio } from "@/lib/fiados";
import type { PersonaFiado } from "@/lib/supabase/database.types";

const persona = (id: number, nombre: string, mas: Partial<PersonaFiado> = {}): PersonaFiado =>
  ({ id, nombre, telefono: null, nota: null, archivada: false, avisar_desde: null, saldo: 0, desde: null, ultimo: null, ...mas });
const lista = [persona(1, "Gonzalo Pérez"), persona(2, "María Laura Benítez", { telefono: "3582 40-1234", nota: "mamá de Tomi" }), persona(3, "Ana Sosa")];
const quienes = (nombre: string, tel = "") => personasParecidas(nombre, tel, lista).map((p) => [p.persona.id, p.casiIgual]);

describe("nombres casi iguales", () => {
  it.each(["gonzalo perez", "Gonsalo Peres", "Pérez Gonzalo", "Gonzálo Pérz"])("«%s» es la misma persona", (n) => expect(quienes(n)).toEqual([[1, true]]));
  it("ll/y, b/v y h suenan igual", () => expect(personasParecidas("Yamila Ernandez Vera", "", [persona(9, "Llamila Hernández Bera")])[0]?.casiIgual).toBe(true));
  it("si coincide en parte, solo avisa", () => expect(quienes("Maria Benitez")).toEqual([[2, false]]));
  it("el mismo apellido no alcanza", () => expect(quienes("Rodrigo Pérez")).toEqual([]));
  it("apellidos cortos distintos no se confunden", () => expect(quienes("Ana Rosa")).toEqual([]));
  it("el mismo teléfono, aunque cambie el nombre", () => expect(quienes("Lali", "0358 2401234")).toEqual([[2, true]]));
  it("al editar no se compara consigo misma", () => expect(personasParecidas("Ana Sosa", "", lista, 3)).toEqual([]));
});

it("busca por nombre, nota y teléfono", () => {
  const buscar = (q: string) => lista.filter((p) => coincide(p, q)).map((p) => p.id);
  expect(buscar("benitez")).toEqual([2]);
  expect(buscar("tomi")).toEqual([2]);
  expect(buscar("401234")).toEqual([2]);
  expect(buscar("")).toEqual([1, 2, 3]);
});

it("avisa cuando pasaron los días, salvo que se haya pospuesto", () => {
  const ahora = Date.parse("2026-12-23T12:00:00Z");
  const p = persona(1, "Ana", { saldo: 100, desde: "2026-11-20T12:00:00Z", avisar_desde: "2026-12-25T12:00:00Z" });
  expect(atrasada(p, 30, ahora)).toBe(true);
  expect(atrasada(p, 45, ahora)).toBe(false);
  expect(atrasada({ ...p, saldo: 0 }, 30, ahora)).toBe(false);
  expect(pospuesta(p, ahora)).toBe(true);
  expect(pospuesta(p, ahora + 3 * 86_400_000)).toBe(false);
});

it.each([["3582 40-1234", "5493582401234"], ["0358 15-4000001", "5493584000001"], ["03582 15 401234", "5493582401234"], ["+54 9 3582 401234", "5493582401234"], ["54 3582 401234", "5493582401234"], ["40-1234", null], ["", null]])(
  "teléfono %s → %s", (t, esperado) => expect(telefonoWhatsApp(t)).toBe(esperado));

it("el recordatorio lleva el nombre, el saldo y la fecha", () => {
  const t = textoRecordatorio(persona(1, "Ana Sosa", { saldo: 12500, desde: "2026-11-20T12:00:00Z" }));
  expect(t).toMatch(/Hola Ana,.*12\.500, desde el 20\/11/);
});
