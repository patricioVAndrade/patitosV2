"use client";
// Fotos privadas (solo las ve el personal): de lo que se guardó para un cliente, en el bucket «guardados», o de las cajas que
// llegaron, en «controles».
import { useEffect, useState } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { usePanel } from "@/componentes/panel/ContextoPanel";
import { IconoCamara, IconoCerrar, IconoFotos } from "@/componentes/ui/Iconos";
import { mensajeError } from "@/lib/errores";
import { jpegParaBuscar } from "@/lib/imagenes";

type Lugar = "guardados" | "controles";
const MAXIMO = { guardados: 4, controles: 8 };
/** Una ya subida (su ruta) o una recién sacada, que se sube al guardar. */
export type FotoGuardado = string | Blob;

/** Sube las nuevas y devuelve las rutas de todas, en orden, y cuáles son nuevas (para borrarlas si después algo falla). */
export async function subirFotosGuardado(fotos: FotoGuardado[], lugar: Lugar = "guardados"): Promise<{ rutas: string[]; nuevas: string[] }> {
  const nuevas: string[] = [];
  const rutas: string[] = [];
  try {
    for (const f of fotos) {
      if (typeof f === "string") { rutas.push(f); continue; }
      const ruta = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.jpg`;
      const { error } = await supabaseNavegador().storage.from(lugar).upload(ruta, f, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
      if (error) throw error;
      nuevas.push(ruta);
      rutas.push(ruta);
    }
  } catch (e) {
    await borrarFotosGuardado(nuevas, lugar);
    throw e;
  }
  return { rutas, nuevas };
}

export async function borrarFotosGuardado(rutas: string[], lugar: Lugar = "guardados") {
  if (rutas.length) await supabaseNavegador().storage.from(lugar).remove(rutas);
}

function useUrl(foto: FotoGuardado, lugar: Lugar) {
  const [url, setUrl] = useState<string | null>(null);
  const [falta, setFalta] = useState(false);
  useEffect(() => {
    let vigente = true;
    let propia: string | null = null;
    const poner = (b: Blob) => { if (vigente) { propia = URL.createObjectURL(b); setUrl(propia); } };
    if (typeof foto !== "string") poner(foto);
    else supabaseNavegador().storage.from(lugar).download(foto).then(({ data }) => { if (data) poner(data); else if (vigente) setFalta(true); });
    return () => { vigente = false; if (propia) URL.revokeObjectURL(propia); };
  }, [foto, lugar]);
  return { url, falta };
}

function Foto({ foto, n, quitar, lugar }: { foto: FotoGuardado; n: number; quitar?: () => void; lugar: Lugar }) {
  const { url, falta } = useUrl(foto, lugar);
  const [grande, setGrande] = useState(false);
  useEffect(() => {
    if (!grande) return;
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setGrande(false); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [grande]);
  return (
    <div className="relative size-24">
      <button type="button" aria-label={`Ver la foto ${n} en grande`} disabled={!url} onClick={() => setGrande(true)} className="grid size-full place-items-center overflow-hidden rounded-xl bg-crema text-xs text-suave">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {url ? <img src={url} alt={`Foto ${n}`} className="size-full object-cover" /> : falta ? "No se pudo ver" : "Cargando…"}
      </button>
      {quitar && <button type="button" aria-label={`Quitar la foto ${n}`} onClick={quitar} className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full border border-borde bg-white shadow"><IconoCerrar className="size-4" /></button>}
      {grande && url && (
        <div className="fixed inset-0 z-[80] flex flex-col bg-black/90" role="dialog" aria-label={`Foto ${n} en grande`} onClick={() => setGrande(false)}>
          <div className="flex justify-end p-3"><button type="button" className="btn bg-white/15 text-white"><IconoCerrar className="size-4" /> Cerrar</button></div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <div className="grid min-h-0 flex-1 place-items-center p-2"><img src={url} alt={`Foto ${n}`} className="max-h-full max-w-full rounded-xl object-contain" /></div>
        </div>
      )}
    </div>
  );
}

export function VerFotosGuardado({ rutas, lugar = "guardados" }: { rutas: string[]; lugar?: Lugar }) {
  if (!rutas.length) return null;
  return <div className="flex flex-wrap gap-2" data-testid="fotos-guardado">{rutas.map((r, i) => <Foto key={r} foto={r} n={i + 1} lugar={lugar} />)}</div>;
}

/** Sacar la foto con el celular o elegirla de la galería. */
export function ElegirFotosGuardado({ fotos, cambiar, lugar = "guardados" }: { fotos: FotoGuardado[]; cambiar: (f: (antes: FotoGuardado[]) => FotoGuardado[]) => void; lugar?: Lugar }) {
  const { avisar } = usePanel();
  const maximo = MAXIMO[lugar];
  const [preparando, setPreparando] = useState(false);
  async function agregar(archivos: FileList | null) {
    if (!archivos?.length) return;
    const lista = [...archivos];
    if (fotos.length + lista.length > maximo) avisar(`Se guardan hasta ${maximo} fotos`, "info");
    setPreparando(true);
    try {
      const nuevas: Blob[] = [];
      for (const a of lista.slice(0, maximo - fotos.length)) nuevas.push(await jpegParaBuscar(a, 1200));
      cambiar((antes) => [...antes, ...nuevas].slice(0, maximo));
    } catch (e) {
      avisar(e instanceof DOMException ? "No se pudo leer esa foto. Probá con otra." : mensajeError(e), "error");
    } finally {
      setPreparando(false);
    }
  }
  const boton = `btn-claro flex-1 cursor-pointer py-3 ${preparando ? "pointer-events-none opacity-50" : ""}`;
  return (
    <div className="space-y-2">
      {fotos.length > 0 && (
        <div className="flex flex-wrap gap-3 pt-1" data-testid="fotos-elegidas">
          {fotos.map((f, i) => <Foto key={typeof f === "string" ? f : `nueva-${i}-${f.size}`} foto={f} n={i + 1} lugar={lugar} quitar={() => cambiar((antes) => antes.filter((x) => x !== f))} />)}
        </div>
      )}
      {fotos.length < maximo && (
        <div className="flex gap-2">
          <label className={boton}><IconoCamara /> {preparando ? "Preparando…" : "Sacar foto"}
            <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { agregar(e.target.files); e.target.value = ""; }} /></label>
          <label className={boton}><IconoFotos /> Galería
            <input type="file" accept="image/*" multiple hidden data-testid="galeria-guardado" onChange={(e) => { agregar(e.target.files); e.target.value = ""; }} /></label>
        </div>
      )}
    </div>
  );
}
