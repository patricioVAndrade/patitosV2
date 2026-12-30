"use client";
// Ventana para confirmar un cambio antes de guardarlo («¿Seguro?» con el detalle de lo que cambia).
import { useEffect, type ReactNode } from "react";

export function ModalConfirmar({ titulo, children, textoConfirmar = "Sí, guardar", textoCancelar = "Cancelar", peligro = false, alConfirmar, alCancelar }: {
  titulo: string;
  children: ReactNode;
  textoConfirmar?: string;
  textoCancelar?: string;
  peligro?: boolean;
  alConfirmar: () => void;
  alCancelar: () => void;
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") alCancelar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [alCancelar]);
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-black/50 p-3 sm:items-center" onClick={alCancelar}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="modal-titulo" className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
        <h2 id="modal-titulo" className="text-lg font-semibold">{titulo}</h2>
        <div className="text-sm">{children}</div>
        <div className="flex gap-2 pt-1">
          <button type="button" className="btn-claro flex-1" onClick={alCancelar} autoFocus>{textoCancelar}</button>
          <button type="button" className={`btn flex-1 text-white ${peligro ? "bg-red-600 hover:bg-red-700" : "bg-coral hover:bg-coral-oscuro"}`} onClick={alConfirmar}>{textoConfirmar}</button>
        </div>
      </div>
    </div>
  );
}
