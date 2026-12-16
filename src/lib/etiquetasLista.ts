// La lista de etiquetas a imprimir queda guardada en el equipo, y otras pantallas (Artículos,
// Cargar desde factura) pueden mandarle artículos antes de abrirla.
export type Pedido = { id: string; cantidad: number };
export const CLAVE_LISTA = "patitos.etiquetas";
const CLAVE_ENVIO = "patitos.etiquetas.agregar";

/** Manda artículos a la pantalla de etiquetas. Con soloSinCodigo, se saltean los que ya tienen código de barras. */
export function mandarAEtiquetas(items: Pedido[], soloSinCodigo = false) {
  try {
    const previo = JSON.parse(localStorage.getItem(CLAVE_ENVIO) ?? "null") as { items: Pedido[]; soloSinCodigo: boolean } | null;
    localStorage.setItem(CLAVE_ENVIO, JSON.stringify({ items: [...(previo?.items ?? []), ...items], soloSinCodigo }));
  } catch { /* sin espacio: no pasa nada */ }
}

export function tomarEnvio(): { items: Pedido[]; soloSinCodigo: boolean } | null {
  try {
    const t = localStorage.getItem(CLAVE_ENVIO);
    localStorage.removeItem(CLAVE_ENVIO);
    return t ? JSON.parse(t) : null;
  } catch { return null; }
}

/** El código interno que va a tener (la base lo guarda igual al descargar): «20» + número del PB + verificador. */
export function codigoInterno(sku: string, digito: (doce: string) => number): string {
  const doce = `20${(sku.replace(/\D/g, "") || "0").padStart(10, "0").slice(0, 10)}`;
  return doce + digito(doce);
}
