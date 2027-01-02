import { describe, expect, it } from "vitest";
import { coincideGuardado, edadPrecio, fechaCorta, fechaLocal, plazo, telefonoWhatsApp, textoAviso, totalGuardado } from "@/lib/guardados";
import { guardadosEnCuenta, type ItemCuenta } from "@/lib/mostrador";
import type { Guardado } from "@/lib/supabase/database.types";

const g: Guardado = {
  id: 1, nombre: "Ana Gómez", telefono: "3582 40-0000", nota: "lo retira la abuela", hasta: "2026-12-24", pagado: false, fiado: false, fotos: [], estado: "guardado",
  creado: "2026-12-20T12:00:00Z", cerrado_en: null, quien: null, cerro: null,
  items: [
    { id: 1, producto_id: "a", sku: "PB-000001", nombre: "Muñeca", precio: 9000, precio_fecha: "2026-12-20T12:00:00Z", cantidad: 2, precio_hoy: 9000, ruta_thumb: null },
    { id: 2, producto_id: null, sku: null, nombre: "Moño", precio: 500, precio_fecha: "2026-12-20T12:00:00Z", cantidad: 1, precio_hoy: null, ruta_thumb: null },
  ],
};

describe("guardados para clientes", () => {
  it("la fecha es la del local, no la de Londres", () => {
    const noche = new Date("2026-12-24T01:30:00Z"); // 22:30 del 23 en Argentina
    expect(fechaLocal(0, noche)).toBe("2026-12-23");
    expect(fechaLocal(9, noche)).toBe("2027-01-01");
    expect(fechaCorta("2026-12-24")).toBe("jue 24/12");
  });
  it("dice de cuándo es el precio", () => {
    const hoy = new Date("2026-12-24T01:30:00Z"); // 22:30 del 23 en Argentina
    expect(edadPrecio("2026-12-23T12:00:00Z", hoy)).toEqual({ dias: 0, texto: "Precio de hoy" });
    expect(edadPrecio("2026-12-22T23:00:00Z", hoy)).toEqual({ dias: 1, texto: "Precio del 22/12/26 (ayer)" });
    expect(edadPrecio("2026-11-13T12:00:00Z", hoy)).toEqual({ dias: 40, texto: "Precio del 13/11/26 (hace 40 días)" });
  });
  it("vence recién al día siguiente", () => {
    expect([plazo("2026-12-23", "2026-12-24"), plazo("2026-12-24", "2026-12-24"), plazo("2026-12-25", "2026-12-24"), plazo(null)]).toEqual(["vencido", "hoy", "despues", "sin_fecha"]);
  });
  it("busca por cliente, teléfono y artículo sin importar tildes", () => {
    for (const q of ["gomez ana", "3582400000", "muneca", "PB-000001", "abuela", ""]) expect(coincideGuardado(g, q), q).toBe(true);
    expect(coincideGuardado(g, "ana pelota")).toBe(false);
  });
  it("arma el aviso de WhatsApp", () => {
    expect(totalGuardado(g)).toBe(18500);
    const t = textoAviso(g, "2026-12-22");
    expect(t).toContain("Hola Ana,");
    expect(textoAviso({ ...g, nombre: "ÁNGELA GÓMEZ" })).toContain("Hola Ángela,");
    expect(t).toContain("2 × Muñeca");
    expect(t).toMatch(/Total: \$\s18\.500/);
    expect(t).toContain("hasta el jue 24/12");
    expect(textoAviso({ ...g, pagado: true }, "2026-12-30")).toContain("Ya está pago");
    expect(textoAviso({ ...g, pagado: true, fiado: true }, "2026-12-30")).not.toMatch(/pago|Total/);
    expect(textoAviso(g, "2026-12-30")).not.toContain("hasta");
    expect(telefonoWhatsApp("0358 15-4000001")).toBe("5493584000001");
    expect(telefonoWhatsApp("123")).toBeNull();
  });
  it("en la cuenta, sabe si el guardado se cobra entero", () => {
    const guardado = { id: 1, nombre: "Ana", unidades: 3, entregar: true };
    const item = (clave: string, cantidad: number, conGuardado = true): ItemCuenta => ({ clave, producto_id: null, sku: null, nombre: clave, precio: 1, cantidad, foto: null, ...(conGuardado ? { guardado } : {}) });
    expect(guardadosEnCuenta([item("a", 2), item("b", 1), item("otro", 5, false)])).toEqual([{ ...guardado, completo: true }]);
    expect(guardadosEnCuenta([item("a", 2), item("otro", 5, false)])[0]!.completo).toBe(false);
    expect(guardadosEnCuenta([item("otro", 1, false)])).toEqual([]);
  });
});
