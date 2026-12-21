"use client";
import { useEffect } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { registrar, type Origen } from "@/lib/registro";

/** Cuando una pantalla se rompe: un mensaje amable, «Reintentar», y el error completo al registro. */
export function ErrorPantalla({ error, reset, origen }: { error: Error & { digest?: string }; reset: () => void; origen: Origen }) {
  useEffect(() => {
    registrar(supabaseNavegador(), { nivel: "error", origen, evento: "pantalla_rota", mensaje: error.message || "La pantalla no se pudo mostrar", detalle: { error, digest: error.digest } });
  }, [error, origen]);
  return (
    <div className="mx-auto max-w-md space-y-3 p-6 text-center" role="alert">
      <p className="text-lg font-semibold">Uy, algo salió mal al mostrar esta pantalla.</p>
      <p className="text-sm text-suave">Ya quedó anotado para revisarlo. Probá de nuevo; si sigue pasando, avisá.</p>
      <button className="btn-primario px-4 py-2" onClick={reset}>Reintentar</button>
    </div>
  );
}
