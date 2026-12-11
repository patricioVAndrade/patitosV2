"use client";
import { useEffect, useRef, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { mensajeError } from "@/lib/errores";
import type { Disponibilidad } from "@/lib/supabase/database.types";

export const disponibilidadPorStock = (n: number): Disponibilidad => (n <= 0 ? "agotado" : n <= 2 ? "pocas" : "disponible");

const fecha = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short", timeZone: "America/Argentina/Buenos_Aires" });

/** Unidades en el local de un artículo ya guardado: se ven, se corrigen o se deja de contar. */
export function StockArticulo({ productoId, alCambiar }: { productoId: string; alCambiar: (d: Disponibilidad | null) => void }) {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [actual, setActual] = useState<{ cantidad: number; contado_en: string | null } | null | undefined>(undefined);
  const [valor, setValor] = useState("");
  const [guardando, setGuardando] = useState(false);
  const aviso = useRef(alCambiar);
  aviso.current = alCambiar;

  useEffect(() => {
    supabase.from("stock").select("cantidad,contado_en").eq("producto_id", productoId).maybeSingle()
      .then(({ data }) => {
        setActual(data ?? null);
        setValor(data ? String(data.cantidad) : "");
        if (data) aviso.current(disponibilidadPorStock(data.cantidad));
      });
  }, [supabase, productoId]);

  async function guardar() {
    const n = Number(valor);
    if (valor.trim() === "" || !Number.isInteger(n) || n < 0) return avisar("Poné cuántas unidades hay (0 o más)", "error");
    setGuardando(true);
    const { error } = await supabase.rpc("guardar_conteo", { p_items: [{ producto_id: productoId, cantidad: n, nota: "Desde la ficha" }] });
    setGuardando(false);
    if (error) return avisar(mensajeError(error), "error");
    setActual({ cantidad: n, contado_en: new Date().toISOString() });
    alCambiar(disponibilidadPorStock(n));
    avisar(`Stock guardado: ${n} ${n === 1 ? "unidad" : "unidades"} ✔`);
  }

  async function dejar() {
    if (!confirm("¿Dejar de llevar el stock de este artículo?\n\nVuelve a «sin contar» y la disponibilidad se maneja a mano.")) return;
    const { error } = await supabase.rpc("dejar_de_contar", { p_producto: productoId });
    if (error) return avisar(mensajeError(error), "error");
    setActual(null);
    setValor("");
    alCambiar(null);
  }

  if (actual === undefined) return null;
  const cambio = valor.trim() !== "" && Number(valor) !== actual?.cantidad;
  return (
    <div className="rounded-xl bg-crema p-3" data-testid="stock-articulo">
      <label htmlFor="stock-unidades" className="etiqueta-campo">Unidades en el local</label>
      <div className="flex items-center gap-2">
        <input id="stock-unidades" inputMode="numeric" value={valor} onChange={(e) => setValor(e.target.value.replace(/\D/g, ""))}
          placeholder="Sin contar" className="campo w-28 text-lg font-semibold" />
        {(cambio || !actual) && (
          <button type="button" className="btn-primario" disabled={guardando || valor.trim() === ""} onClick={guardar}>
            {guardando ? "Guardando…" : "Guardar stock"}
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-suave">
        {actual
          ? <>Contado {actual.contado_en ? `el ${fecha(actual.contado_en)}` : "al entrar con la factura"}. Las ventas restan y las facturas suman solas; la web se ajusta sola. <button type="button" className="underline" onClick={dejar}>Dejar de contar</button></>
          : "Todavía no se contó: la disponibilidad se elige a mano abajo. Al poner un número, se lleva la cuenta sola."}
      </p>
    </div>
  );
}
