"use client";
import { useState } from "react";
import { compartirNativo, copiar } from "@/lib/compartir";
import { IconoCheck, IconoCompartir } from "@/componentes/ui/Iconos";

/**
 * "Compartir artículo": manda el link a quien quieras. En el celular abre el menú de compartir
 * (WhatsApp, Instagram, Facebook…); si no hay menú (PC), copia el link. La imagen chica que
 * aparece al mandarlo sale sola de la vista previa del link.
 */
export function BotonCompartir({ nombre, link }: { nombre: string; link: string }) {
  const [copiado, setCopiado] = useState(false);

  async function compartir() {
    // En el celular: el menú de compartir. Si no existe o se cancela, no se hace nada más;
    // si no hay menú, se copia el link.
    if (typeof navigator !== "undefined" && "share" in navigator) {
      await compartirNativo({ title: nombre, url: link });
      return;
    }
    if (await copiar(link)) {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 3000);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={compartir}
        className="inline-flex w-full items-center justify-center gap-2 rounded-full border-2 border-linea bg-white px-5 py-3 font-bold text-azul transition hover:border-azul/30 active:scale-[0.98]"
      >
        {copiado ? <IconoCheck className="size-5 text-wa" /> : <IconoCompartir className="size-5" />}
        {copiado ? "¡Link copiado!" : "Compartir artículo"}
      </button>
      <p className="mt-1 text-center text-sm text-gris" aria-live="polite">{copiado ? "Pegalo en WhatsApp o donde quieras." : ""}</p>
    </>
  );
}
