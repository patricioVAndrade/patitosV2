import { describe, expect, it } from "vitest";
import { limiteReclamo, resumenControl, situacion, textoReclamo } from "@/lib/control";
import type { Control, ItemControl } from "@/lib/supabase/database.types";

const item = (x: Partial<ItemControl>): ItemControl => ({ clave: "a", producto_id: "a", renglon_id: null, codigo: "10001", nombre: "ROBOT", sku: "PB-1", ruta_thumb: null, con_barras: true, pedida: 3, llego: 3, fallados: 0, falla: null, costo: 1000, facturas: [{ numero: "7", cantidad: 3 }], ultima: null, ...x });
const control = (items: ItemControl[], x: Partial<Control> = {}): Control => ({
  id: 5, proveedor: "DyG", recibido: "2027-02-20", bultos_dice: 3, bultos: 3, nota: null, fotos: [], creado: "2027-02-20T12:00:00Z", abrio: "Ana", cerrado_en: null, cerro: null,
  primera: null, ultima: null, contaron: ["Ana"], facturas: [{ id: 1, numero: "7", fecha: "2027-02-20" }], items, de_mas: [], lecturas: [], ...x,
});

describe("controlar boleta", () => {
  it("dice cómo está cada artículo", () => {
    expect([0, 1, 3, 4].map((llego) => situacion({ pedida: 3, llego }))).toEqual(["sin_contar", "falta", "completo", "de_mas"]);
  });

  it("lo que sobra de uno no tapa lo que falta de otro", () => {
    const r = resumenControl(control([item({ llego: 2 }), item({ clave: "b", nombre: "PELOTA", pedida: 2, llego: 3, fallados: 1, costo: 500 })]));
    expect(r.unidadesFaltan).toBe(1);
    expect(r.contadas).toBe(4);
    expect(r.sobran).toEqual([{ nombre: "PELOTA", sku: "PB-1", codigo: "10001", sobran: 1, figura: true }]);
    expect(r.importe).toBe(1500); // el que falta y el fallado
  });

  it("los 10 días se cuentan desde que llegó", () => {
    expect(limiteReclamo("2027-02-20", "2027-02-25")).toEqual({ fecha: "2027-03-02", quedan: 5 });
    expect(limiteReclamo("2027-02-20", "2027-03-04").quedan).toBe(-2);
  });

  it("arma el mensaje para el proveedor", () => {
    const t = textoReclamo(control([item({ llego: 2 }), item({ clave: "b", nombre: "PELOTA", codigo: null, fallados: 1, falla: "pinchada" })], { bultos: 2 }));
    expect(t).toContain("pedido n.º 7, recibido el 20/02/2027");
    expect(t).toContain("• Cód. 10001 - ROBOT: facturados 3, llegaron 2. Faltan 1.");
    expect(t).toContain("• PELOTA: 1 (pinchada).");
    expect(t).toContain("El remito dice 3 bultos y llegaron 2.");
  });
});
