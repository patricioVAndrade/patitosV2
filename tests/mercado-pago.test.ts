import { expect, it } from "vitest";
import { cuentaDeLaClave, pagosRecibidos } from "@/lib/mercadoPago";

const base = { status: "approved", transaction_amount: 1000, date_created: "2026-12-23T10:00:00.000-04:00", date_approved: "2026-12-23T10:00:05.000-04:00", collector_id: 555, payment_type_id: "account_money", operation_type: "regular_payment" };

it("saca el número de cuenta de la clave", () => {
  expect(cuentaDeLaClave("APP_USR-111-122300-aaaabbbb-55512345")).toBe("55512345");
  expect(cuentaDeLaClave("cualquier cosa")).toBeNull();
});

it("una transferencia por CVU se ve sin quién la mandó", () => {
  const [p] = pagosRecibidos([{ ...base, id: 1, operation_type: "account_fund", payment_type_id: "bank_transfer", payment_method_id: "cvu", payer: { id: "555", first_name: "La", last_name: "Cuenta" } }], "555");
  expect(p).toMatchObject({ id: "1", medio: "Transferencia", monto: 1000, estado: "acreditado", quien: null });
});

it("los cobros muestran el medio, el detalle y quién pagó, si viene", () => {
  const [p] = pagosRecibidos([{ ...base, id: 2, payment_type_id: "debit_card", description: "Venta", payer: { id: "9", first_name: "Ana", last_name: null } }], "555");
  expect(p).toMatchObject({ medio: "Tarjeta de débito", detalle: "Venta", quien: "Ana" });
});

it("no muestra lo que se pagó con la cuenta, ni lo cancelado, ni datos de más", () => {
  const r = pagosRecibidos([
    { ...base, id: 3, collector_id: 777 }, { ...base, id: 4, status: "cancelled" }, { ...base, id: 5, collector_id: undefined, collector: { id: 555 } },
    { ...base, id: 6, status: "rejected", date_approved: null }, { ...base, id: 7, status: "refunded" }, null, "x",
  ], "555");
  expect(r.map((p) => [p.id, p.estado])).toEqual([["7", "devuelto"], ["5", "acreditado"], ["6", "rechazado"]]);
  expect(Object.keys(r[0]!).sort()).toEqual(["detalle", "estado", "fecha", "id", "medio", "monto", "quien"]);
  expect(pagosRecibidos({ error: "x" }, "555")).toEqual([]);
});
