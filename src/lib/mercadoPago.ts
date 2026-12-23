// Pagos que entran a Mercado Pago, para mirarlos desde el panel (solo lectura).
// Mercado Pago informa las transferencias recibidas junto con los cobros, pero de una transferencia
// bancaria no dice quién la mandó: llegan el monto, la hora y el número de operación.

export type PagoMP = {
  id: string;
  fecha: string;
  monto: number;
  medio: string;                                 // «Transferencia», «Tarjeta de crédito»…
  estado: "acreditado" | "pendiente" | "rechazado" | "devuelto";
  detalle: string | null;                        // lo que escribió quien cobró o pagó
  quien: string | null;                          // solo si Mercado Pago lo informa
};

type Crudo = Record<string, unknown>;
const obj = (v: unknown): Crudo => (v && typeof v === "object" ? (v as Crudo) : {});
const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

const MEDIOS: Record<string, string> = {
  account_money: "Dinero en Mercado Pago", bank_transfer: "Transferencia", credit_card: "Tarjeta de crédito", debit_card: "Tarjeta de débito",
  prepaid_card: "Tarjeta prepaga", ticket: "Efectivo (ticket)", digital_currency: "Mercado Crédito", digital_wallet: "Billetera digital",
};

function estado(s: unknown): PagoMP["estado"] | null {
  if (s === "approved") return "acreditado";
  if (s === "pending" || s === "in_process" || s === "authorized" || s === "in_mediation") return "pendiente";
  if (s === "rejected") return "rechazado";
  if (s === "refunded" || s === "charged_back") return "devuelto";
  return null; // cancelado o vencido: no llegó a ser un pago
}

/** El número de usuario de la cuenta es el último tramo de la clave (APP_USR-…-…-…-123456789). */
export function cuentaDeLaClave(clave: string): string | null {
  return /-(\d{4,})$/.exec(clave.trim())?.[1] ?? null;
}

/** De lo que responde Mercado Pago, solo lo que entró a la cuenta (no lo que se pagó con ella) y solo los datos que se muestran. */
export function pagosRecibidos(resultados: unknown, cuenta: string): PagoMP[] {
  if (!Array.isArray(resultados)) return [];
  const out: PagoMP[] = [];
  for (const r of resultados.map(obj)) {
    const cobra = r.collector_id ?? obj(r.collector).id;
    const e = estado(r.status);
    const monto = Number(r.transaction_amount);
    const fecha = texto(r.date_approved) ?? texto(r.date_created);
    if (String(cobra ?? "") !== cuenta || !e || !fecha || !(monto > 0)) continue;
    const pagador = obj(r.payer);
    const nombre = [texto(pagador.first_name), texto(pagador.last_name)].filter(Boolean).join(" ") || texto(obj(r.card).cardholder && obj(obj(r.card).cardholder).name);
    const propia = String(pagador.id ?? "") === cuenta; // en las transferencias por CVU figura la misma cuenta como quien paga
    const transferencia = r.operation_type === "account_fund" || r.operation_type === "money_transfer";
    out.push({
      id: String(r.id), fecha, monto, estado: e,
      medio: transferencia ? "Transferencia" : MEDIOS[String(r.payment_type_id)] ?? "Otro medio",
      detalle: texto(r.description), quien: propia ? null : nombre || null,
    });
  }
  return out.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id.localeCompare(a.id));
}
