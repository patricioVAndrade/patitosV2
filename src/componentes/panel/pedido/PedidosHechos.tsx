"use client";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { ErrorCarga } from "@/componentes/panel/ErrorCarga";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { useCargar } from "@/componentes/panel/useCargar";
import { mensajeError } from "@/lib/errores";
import { fechaHora, moneda } from "@/lib/formato";
import { ESTADOS, listaParaMandar } from "@/lib/pedido";
import type { EstadoPedido, PedidoArmado } from "@/lib/supabase/database.types";

/** Los pedidos armados: para copiarlos o ir tildándolos mientras se cargan en la web del proveedor. */
export function PedidosHechos() {
  const { datos, error, recargar } = useCargar(async () => {
    const { data, error } = await supabaseNavegador().rpc("pedidos_lista");
    if (error) throw error;
    return data;
  });
  if (error) return <ErrorCarga error={error} reintentar={recargar} />;
  if (!datos) return <p className="text-suave">Cargando…</p>;
  if (!datos.length) return <p className="tarjeta p-8 text-center text-suave">Todavía no armaste ningún pedido.</p>;
  return <ul className="space-y-3" data-testid="pedidos">{datos.map((p, i) => <Uno key={p.id} p={p} abierto={i === 0 && p.estado === "armado"} recargar={recargar} />)}</ul>;
}

function Uno({ p, abierto: inicial, recargar }: { p: PedidoArmado; abierto: boolean; recargar: () => Promise<void> }) {
  const { avisar, confirmar } = usePanel();
  const [abierto, setAbierto] = useState(inicial);
  const [hechos, setHechos] = useState<Set<number>>(new Set());
  const unidades = p.items.reduce((n, i) => n + i.cantidad, 0);
  const costo = p.items.reduce((n, i) => n + i.cantidad * (i.costo ?? 0), 0);
  async function pasar(estado: EstadoPedido) {
    if (estado === "cancelado" && !(await confirmar("¿Cancelar este pedido? Deja de contar como «ya pedido»."))) return;
    const { error } = await supabaseNavegador().rpc("cambiar_pedido", { p_id: p.id, p_estado: estado });
    if (error) return avisar(mensajeError(error), "error");
    avisar({ pedido: "Anotado como pedido ✔", recibido: "Anotado como llegado ✔", cancelado: "Cancelado", armado: "Volvió a «armado»" }[estado]);
    recargar();
  }
  async function copiar(t: string, aviso: string) {
    try { await navigator.clipboard.writeText(t); avisar(aviso); } catch { avisar("No se pudo copiar", "error"); }
  }
  return (
    <li className="tarjeta p-3" data-pedido={p.id}>
      <button type="button" className="flex w-full items-start justify-between gap-3 text-left" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
        <span className="min-w-0">
          <span className="block font-semibold">{p.proveedor ?? "Varios proveedores"} · {p.temporada ?? "Lo de siempre"}</span>
          <span className="block text-sm text-suave">{p.items.length} {p.items.length === 1 ? "artículo" : "artículos"}, {unidades} {unidades === 1 ? "unidad" : "unidades"} · aprox. {moneda(costo)}</span>
          <span className="block text-xs text-suave">{p.quien ?? "Alguien"} · {fechaHora(p.creado)}</span>
        </span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${ESTADOS[p.estado].clase}`}>{ESTADOS[p.estado].texto}</span>
      </button>
      {abierto && (
        <>
          <p className="mt-3 text-sm text-suave">Tocá el código para copiarlo y tildá lo que ya cargaste en la web del proveedor.</p>
          <ul className="mt-1 divide-y divide-borde">
            {p.items.map((i, k) => (
              <li key={k} className={`flex items-center gap-2.5 py-1.5 text-sm ${hechos.has(k) ? "opacity-50" : ""}`}>
                <input type="checkbox" aria-label={`Ya cargué ${i.nombre}`} className="size-5 shrink-0 accent-coral" checked={hechos.has(k)} onChange={() => setHechos((h) => { const n = new Set(h); if (!n.delete(k)) n.add(k); return n; })} />
                <strong className="w-9 shrink-0 text-right text-base tabular-nums">{i.cantidad}</strong>
                {i.codigo ? <button type="button" className="shrink-0 rounded-lg bg-crema px-2 py-1 font-mono" onClick={() => copiar(i.codigo!, `Copiado ${i.codigo}`)}>{i.codigo}</button> : <span className="shrink-0 text-suave">sin código</span>}
                <span className="min-w-0 flex-1">{i.nombre}{i.cantidad !== i.sugerido && <span className="text-suave"> (sugerido: {i.sugerido})</span>}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-claro flex-1 basis-36" onClick={() => copiar(listaParaMandar(p), "Lista copiada ✔ Pegala en el WhatsApp o el mail")}>Copiar la lista</button>
            {p.estado === "armado" && <button type="button" className="btn-primario flex-1 basis-36" onClick={() => pasar("pedido")}>Ya lo pedí</button>}
            {p.estado === "pedido" && <button type="button" className="btn-primario flex-1 basis-36" onClick={() => pasar("recibido")}>Ya llegó</button>}
            {(p.estado === "armado" || p.estado === "pedido") && <button type="button" className="btn-claro basis-28" onClick={() => pasar("cancelado")}>Cancelar</button>}
            {(p.estado === "cancelado" || p.estado === "recibido") && <button type="button" className="btn-claro flex-1 basis-36" onClick={() => pasar(p.estado === "recibido" ? "pedido" : "armado")}>Deshacer</button>}
          </div>
        </>
      )}
    </li>
  );
}
