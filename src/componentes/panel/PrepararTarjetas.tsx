"use client";
import { useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { useCargar } from "./useCargar";
import { usePanel } from "./ContextoPanel";
import { mensajeError } from "@/lib/errores";
import { actualizarTarjetas, tarjetasPendientes } from "@/lib/tarjetas";

/**
 * Artículos con foto sin la imagen de vista previa para links (la que se ve al pegar el link
 * en WhatsApp o Facebook). Las nuevas se hacen solas al guardar; esto es para las que ya había.
 */
export function PrepararTarjetas() {
  const supabase = supabaseNavegador();
  const { avisar } = usePanel();
  const [avance, setAvance] = useState<{ hechas: number; total: number } | null>(null);
  const { datos: pendientes, recargar } = useCargar(() => tarjetasPendientes(supabase));

  async function preparar() {
    setAvance({ hechas: 0, total: pendientes ?? 0 });
    try {
      const hechas = await actualizarTarjetas(supabase, undefined, (h, total) => setAvance({ hechas: h, total }));
      avisar(`${hechas.toLocaleString("es-AR")} vistas previas listas ✔`);
    } catch (e) {
      avisar(mensajeError(e), "error");
    }
    setAvance(null);
    recargar();
  }

  if (!pendientes) return null;
  return (
    <section className="tarjeta space-y-2 border-sky-300 bg-sky-50 p-4 text-sm" data-testid="preparar-tarjetas">
      <p>
        <strong>{pendientes.toLocaleString("es-AR")} artículos sin vista previa para links.</strong> Es la imagen que aparece al pegar el link
        de un artículo en WhatsApp, Facebook o Instagram. Se prepara una sola vez (las fotos nuevas ya la hacen solas). Conviene hacerlo con wifi.
      </p>
      {avance ? (
        <div aria-live="polite">
          <div className="h-2 overflow-hidden rounded-full bg-sky-200"><div className="h-full bg-coral transition-all" style={{ width: `${(avance.hechas / Math.max(avance.total, 1)) * 100}%` }} /></div>
          <p className="mt-1 text-xs">Preparando… {avance.hechas.toLocaleString("es-AR")} de {avance.total.toLocaleString("es-AR")}</p>
        </div>
      ) : (
        <button className="btn-primario w-full" onClick={preparar}>Preparar vistas previas</button>
      )}
    </section>
  );
}
