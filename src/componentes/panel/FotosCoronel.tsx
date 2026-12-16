"use client";
import { useEffect, useState } from "react";
import { articuloCoronel, partesCodigo } from "@/lib/proveedores/coronel";

/**
 * Las fotos del artículo en la web de Coronel, para pasarlas a mano: el servidor de fotos de Coronel tiene
 * un certificado que Cloudflare no acepta, así que nuestra página no las puede bajar sola; el navegador sí
 * las muestra. Se copian (clic derecho → Copiar imagen) y se pegan en el artículo (Pegar foto o Ctrl+V):
 * pasan por el mismo recorte, marca de agua y huella que cualquier foto.
 */
export function FotosCoronel({ codigos, abierto: abiertoInicial }: { codigos: string[]; abierto: boolean }) {
  const [fotos, setFotos] = useState<{ codigo: string; urls: string[] } | null>(null);
  const [abierto, setAbierto] = useState(abiertoInicial);
  const clave = codigos.filter((c) => partesCodigo(c)).join(",");

  useEffect(() => {
    const candidatos = clave ? clave.split(",") : [];
    if (!candidatos.length) { setFotos(null); return; }
    let vigente = true;
    (async () => {
      for (const c of candidatos) {
        try {
          const a = await articuloCoronel(c);
          if (a?.fotos.length) { if (vigente) setFotos({ codigo: a.codigo, urls: a.fotos.slice(0, 6) }); return; }
        } catch { /* Coronel no respondió: no se muestra nada */ }
      }
      if (vigente) setFotos(null);
    })();
    return () => { vigente = false; };
  }, [clave]);

  useEffect(() => { if (abiertoInicial) setAbierto(true); }, [abiertoInicial]);

  if (!fotos) return null;
  if (!abierto) {
    return (
      <button type="button" className="mt-2 text-sm text-suave underline underline-offset-2" onClick={() => setAbierto(true)}>
        Ver las fotos de Coronel ({fotos.urls.length})
      </button>
    );
  }
  return (
    <div className="mt-3 space-y-2 rounded-xl bg-emerald-50 p-2.5 text-sm text-emerald-950" data-testid="fotos-coronel">
      <p className="font-medium">Fotos de Coronel ({fotos.codigo})</p>
      <div className="flex gap-2 overflow-x-auto">
        {fotos.urls.map((u) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={u} src={u} alt="Foto de Coronel" className="size-24 shrink-0 rounded-lg bg-white object-contain" loading="lazy" />
        ))}
      </div>
      <p className="text-xs">
        Para usar una: <strong>clic derecho → «Copiar imagen»</strong> y después <strong>«Pegar foto»</strong> (o Ctrl+V).
        En el celular: mantené apretada la foto → «Copiar imagen».
      </p>
    </div>
  );
}
