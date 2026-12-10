"use client";
// La foto en grande, en el panel. Las ya guardadas se ven sin la marca de agua (la original);
// las recién sacadas, tal cual quedaron comprimidas.
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { urlOriginal, type FotoComprimida, type FotoSubida } from "@/lib/imagenes";
import { IconoCerrar, IconoFlechaDer, IconoFlechaIzq } from "@/componentes/ui/Iconos";

type Foto = { existente?: FotoSubida; nueva?: FotoComprimida };

export function VisorFoto({ fotos, indice, alCambiar }: { fotos: Foto[]; indice: number; alCambiar: (i: number | null) => void }) {
  const supabase = supabaseNavegador();
  const f = fotos[indice]!;
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let vigente = true;
    let propia: string | null = null;
    const listo = (u: string) => { if (vigente) setUrl(u); else if (u.startsWith("blob:")) URL.revokeObjectURL(u); };
    if (f.nueva) { propia = URL.createObjectURL(f.nueva.full); listo(propia); }
    else if (f.existente) urlOriginal(supabase, f.existente.ruta_full).then((u) => { propia = u; listo(u); });
    return () => { vigente = false; setUrl(null); if (propia?.startsWith("blob:")) URL.revokeObjectURL(propia); };
  }, [f, supabase]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") alCambiar(null);
      if (e.key === "ArrowLeft" && indice > 0) alCambiar(indice - 1);
      if (e.key === "ArrowRight" && indice < fotos.length - 1) alCambiar(indice + 1);
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [indice, fotos.length, alCambiar]);

  return (
    <div className="fixed inset-0 z-[80] flex flex-col bg-black/90" role="dialog" aria-label={`Foto ${indice + 1} en grande`} onClick={() => alCambiar(null)}>
      <div className="flex items-center justify-between p-3 text-white">
        <span className="text-sm">Foto {indice + 1} de {fotos.length}</span>
        <button type="button" className="btn bg-white/15 text-white" onClick={() => alCambiar(null)}><IconoCerrar className="size-4" /> Cerrar</button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-2">
        {url
          ? <img src={url} alt={`Foto ${indice + 1}`} className="max-h-full max-w-full rounded-xl bg-white object-contain" onClick={(e) => e.stopPropagation()} />
          : <p className="text-white/70">Cargando…</p>}
        {indice > 0 && (
          <button type="button" aria-label="Foto anterior" className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/20 p-2 text-white"
            onClick={(e) => { e.stopPropagation(); alCambiar(indice - 1); }}><IconoFlechaIzq className="size-7" /></button>
        )}
        {indice < fotos.length - 1 && (
          <button type="button" aria-label="Foto siguiente" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/20 p-2 text-white"
            onClick={(e) => { e.stopPropagation(); alCambiar(indice + 1); }}><IconoFlechaDer className="size-7" /></button>
        )}
      </div>
    </div>
  );
}
