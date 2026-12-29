"use client";
import { useState } from "react";
import type { NombreTemporada } from "@/lib/temporada";
import { IconoCerrar } from "@/componentes/ui/Iconos";

/** Aviso arriba de todo (horarios de fiestas, etc.). Se edita desde el panel; se puede cerrar. */
export function AvisoWeb({ texto, temporada }: { texto: string; temporada: NombreTemporada | null }) {
  const [cerrado, setCerrado] = useState(false);
  if (cerrado) return null;
  return (
    <div role="status" className={`${temporada === "navidad" ? "bg-pino" : temporada === "reyes" ? "bg-reyes" : "bg-azul"} text-white`} data-testid="aviso-web">
      <div className="relative mx-auto flex max-w-6xl items-center justify-center px-10 py-2 text-center text-[0.95rem] leading-snug">
        <p className="font-bold"><span aria-hidden className="mr-2 text-patito">★</span>{texto}<span aria-hidden className="ml-2 text-patito">★</span></p>
        <button type="button" onClick={() => setCerrado(true)} aria-label="Cerrar aviso" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-white/80 hover:text-white">
          <IconoCerrar className="size-4" />
        </button>
      </div>
    </div>
  );
}
