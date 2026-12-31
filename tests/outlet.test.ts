import { describe, expect, it } from "vitest";
import { itemDeConsulta } from "@/lib/mostrador";
import { descuento, mensajeOutlet, pdfOutlet, precioOutlet } from "@/lib/outlet";
import type { ConsultaMostrador } from "@/lib/supabase/database.types";

const camion: Extract<ConsultaMostrador, { encontrado: true }> = { encontrado: true, codigo: "x", id: "u1", sku: "PB-1", nombre: "CAMION", marca: null, precio: 20000, precio_anterior: null, en_oferta: false, disponibilidad: "disponible", estado: "publicado", ruta_thumb: null, ruta_full: null, outlet: null, outlet_hay: null };

describe("outlet", () => {
  it("el descuento termina en 500 o 000 y nunca supera lo prometido", () => {
    expect(precioOutlet(20000, 30)).toBe(14000);
    expect(precioOutlet(18500, 20)).toBe(15000); // 14.800
    expect(precioOutlet(1500, 10)).toBe(1000); // 1.350: para arriba sería el de lista
    expect(precioOutlet(900, 10)).toBe(810);
    expect(descuento(20000, 14000)).toBe(30);
    expect(descuento(null, 14000)).toBeNull();
  });
  it("la unidad de outlet va en su renglón, con su precio, aparte de las buenas", () => {
    expect(itemDeConsulta(camion)).toMatchObject({ clave: "u1", precio: 20000 });
    const o = itemDeConsulta({ ...camion, outlet: { id: 7, precio: 14000, falla: "Caja rota", quedan: 1 } });
    expect(o).toMatchObject({ clave: "outlet-7", producto_id: "u1", precio: 14000, outlet: { id: 7, falla: "Caja rota", antes: 20000 } });
  });
  it("el mensaje dice cuál es y la falla", () => {
    expect(mensajeOutlet({ id: 7, nombre: "CAMION", sku: "PB-1", falla: "Caja rota" }, "https://x.com")).toContain("CAMION (Cód: PB-1, outlet 7)\nFalla: Caja rota");
  });
  it("arma la hoja de etiquetas", async () => {
    const b = await pdfOutlet([{ codigo: "2100000000074", sku: "PB-1", nombre: "CAMION ".repeat(20), falla: "Caja rota ".repeat(20), precio: 1234500, antes: 2000000, cantidad: 26 }], 3);
    expect(b.size).toBeGreaterThan(2000);
  });
});
