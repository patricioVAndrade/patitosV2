"use client";
// Ventana para completar algo: desde abajo en el celular, al centro en tablet y PC.
import { useEffect, type ReactNode } from "react";
import { IconoCerrar } from "@/componentes/ui/Iconos";

export function Hoja({ titulo, children, alCerrar }: { titulo: string; children: ReactNode; alCerrar: () => void }) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") alCerrar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [alCerrar]);
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/50 sm:items-center sm:p-3">
      <div role="dialog" aria-modal="true" aria-label={titulo} className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-2xl">
        <div className="mb-3 flex items-start justify-between gap-2">
          <h2 className="text-lg font-semibold">{titulo}</h2>
          <button type="button" aria-label="Cerrar" className="-mr-1 p-1 text-suave" onClick={alCerrar}><IconoCerrar /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
