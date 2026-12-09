"use client";
import { useState } from "react";
import { IconoCerrar } from "@/componentes/ui/Iconos";

/** Aviso arriba de todo (horarios de fiestas, etc.). Se edita desde el panel; se puede cerrar. */
export function AvisoWeb({ texto, navidad }: { texto: string; navidad: boolean }) {
  const [cerrado, setCerrado] = useState(false);
  if (cerrado) return null;
  return (
    <div role="status" className={`${navidad ? "bg-pino" : "bg-azul"} text-white`} data-testid="aviso-web">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2 text-[0.95rem] leading-snug">
        <span aria-hidden className="text-patito">★</span>
        <p className="min-w-0 flex-1 font-bold">{texto}</p>
        <button type="button" onClick={() => setCerrado(true)} aria-label="Cerrar aviso" className="shrink-0 rounded-full p-1 text-white/80 hover:text-white">
          <IconoCerrar className="size-4" />
        </button>
      </div>
    </div>
  );
}
