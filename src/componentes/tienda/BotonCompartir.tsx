"use client";
import { useEffect, useRef, useState } from "react";
import { generarImagen, type DatosImagen, type Formato } from "@/lib/imagenCompartir";
import { compartirNativo, copiar, enlaceFacebook, enlaceWhatsApp, puedeCompartirArchivo, textoCompartir } from "@/lib/compartir";
import { IconoCerrar, IconoCheck, IconoCompartir, IconoDescargar, IconoLink, IconoPublicar, IconoWhatsApp } from "@/componentes/ui/Iconos";

type Props = {
  sku: string;
  /** Link completo del artículo */
  link: string;
  /** Datos para dibujar la imagen (con el link corto impreso) */
  datos: DatosImagen;
};

/**
 * "Compartir" en la ficha de un artículo: imagen + link para WhatsApp, Facebook, Instagram,
 * historias, etc. En el celular abre el menú de compartir con la imagen y el link; además hay
 * accesos directos a WhatsApp y Facebook, copiar el link y descargar la imagen.
 */
export function BotonCompartir({ sku, link, datos }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [formato, setFormato] = useState<Formato>("cuadrada");
  const [imagenes, setImagenes] = useState<Partial<Record<Formato, { blob: Blob; url: string }>>>({});
  const [error, setError] = useState(false);
  const [copiado, setCopiado] = useState(false);
  const urls = useRef<string[]>([]);

  // La imagen se arma al abrir (y una sola vez por formato)
  useEffect(() => {
    if (!abierto || imagenes[formato]) return;
    let vigente = true;
    setError(false);
    generarImagen(datos, formato)
      .then((blob) => {
        if (!vigente) return;
        const url = URL.createObjectURL(blob);
        urls.current.push(url);
        setImagenes((m) => ({ ...m, [formato]: { blob, url } }));
      })
      .catch(() => { if (vigente) setError(true); });
    return () => { vigente = false; };
  }, [abierto, formato, imagenes, datos]);

  useEffect(() => () => { for (const u of urls.current) URL.revokeObjectURL(u); }, []);

  const imagen = imagenes[formato];
  const archivo = imagen ? new File([imagen.blob], `patitos-${sku}${formato === "historia" ? "-historia" : ""}.jpg`, { type: "image/jpeg" }) : null;
  const conArchivo = puedeCompartirArchivo(archivo);
  // solo se mira con el diálogo abierto (en el servidor no hay "navigator")
  const puedeLink = abierto && typeof navigator !== "undefined" && "share" in navigator;

  async function copiarLink() {
    if (await copiar(link)) {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2500);
    }
  }

  async function compartirImagen() {
    if (!archivo) return;
    // el link queda copiado: en las historias hay que pegarlo con el sticker "Enlace"
    await copiar(link);
    setCopiado(true);
    await compartirNativo({ files: [archivo], title: datos.nombre, text: textoCompartir(datos.nombre, link) });
  }

  const compartirLink = () => compartirNativo({ title: datos.nombre, text: datos.nombre, url: link });

  function abrir() {
    setAbierto(true);
    setCopiado(false);
    dialogo.current?.showModal();
  }

  const pestana = (activa: boolean) =>
    `flex-1 rounded-full px-3 py-1.5 text-sm font-bold transition ${activa ? "bg-azul text-white" : "text-azul hover:bg-azul/5"}`;
  const accion = "flex flex-col items-center justify-center gap-1 rounded-2xl border-2 border-linea bg-white px-2 py-3 text-sm font-bold text-azul transition hover:border-azul/30 active:scale-[0.98]";

  return (
    <>
      <button
        type="button"
        onClick={abrir}
        className="inline-flex w-full items-center justify-center gap-2 rounded-full border-2 border-linea bg-white px-5 py-3 font-bold text-azul transition hover:border-azul/30 active:scale-[0.98]"
      >
        <IconoCompartir className="size-5" /> Compartir
      </button>

      <dialog
        ref={dialogo}
        onClose={() => setAbierto(false)}
        aria-labelledby="t-compartir"
        className="tienda m-0 mt-auto max-h-[92dvh] w-full max-w-none rounded-t-[1.5rem] p-0 backdrop:bg-azul/40 sm:m-auto sm:max-w-md sm:rounded-[1.5rem]"
        onClick={(e) => { if (e.target === e.currentTarget) dialogo.current?.close(); }}
      >
        <div className="flex max-h-[92dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b-2 border-linea px-5 py-4">
            <h2 id="t-compartir" className="font-display text-2xl leading-none">Compartir</h2>
            <button type="button" onClick={() => dialogo.current?.close()} aria-label="Cerrar" className="rounded-full p-1.5 text-gris hover:text-azul">
              <IconoCerrar className="size-6" />
            </button>
          </div>

          <div className="space-y-3 overflow-y-auto px-5 py-4">
            <div className="flex gap-1 rounded-full border-2 border-linea p-1" role="radiogroup" aria-label="Formato de la imagen">
              <button type="button" role="radio" aria-checked={formato === "cuadrada"} onClick={() => setFormato("cuadrada")} className={pestana(formato === "cuadrada")}>Publicación</button>
              <button type="button" role="radio" aria-checked={formato === "historia"} onClick={() => setFormato("historia")} className={pestana(formato === "historia")}>Historia / estado</button>
            </div>

            <div className={`mx-auto grid place-items-center overflow-hidden rounded-2xl bg-celeste-claro ${formato === "historia" ? "aspect-[9/16] h-[38dvh]" : "aspect-square h-[30dvh] sm:h-64"}`}>
              {imagen ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imagen.url} alt="Vista previa de la imagen para compartir" className="size-full object-contain" data-testid="imagen-compartir" />
              ) : (
                <p className="p-6 text-center text-sm text-gris">{error ? "No se pudo armar la imagen. Igual podés compartir el link." : "Armando la imagen…"}</p>
              )}
            </div>

            {conArchivo ? (
              <button type="button" onClick={compartirImagen} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-azul px-5 py-3 font-bold text-white transition hover:bg-azul/90 active:scale-[0.98]">
                <IconoCompartir className="size-5" /> Compartir imagen y link
              </button>
            ) : puedeLink ? (
              <button type="button" onClick={compartirLink} className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-azul px-5 py-3 font-bold text-white transition hover:bg-azul/90 active:scale-[0.98]">
                <IconoCompartir className="size-5" /> Compartir link
              </button>
            ) : null}

            <div className="grid grid-cols-4 gap-2">
              <a href={enlaceWhatsApp(datos.nombre, link)} target="_blank" rel="noopener" className={accion}>
                <IconoWhatsApp className="size-6 text-wa" /> WhatsApp
              </a>
              <a href={enlaceFacebook(link)} target="_blank" rel="noopener" className={accion}>
                <IconoPublicar className="size-6" /> Facebook
              </a>
              <button type="button" onClick={copiarLink} className={accion} aria-live="polite">
                {copiado ? <IconoCheck className="size-6 text-wa" /> : <IconoLink className="size-6" />}
                {copiado ? "Copiado" : "Copiar link"}
              </button>
              {imagen ? (
                <a href={imagen.url} download={archivo?.name} className={accion}>
                  <IconoDescargar className="size-6" /> Imagen
                </a>
              ) : (
                <span className={`${accion} opacity-40`} aria-disabled><IconoDescargar className="size-6" /> Imagen</span>
              )}
            </div>

            <p className="rounded-2xl bg-celeste-claro px-4 py-3 text-sm leading-snug text-azul">
              <strong>¿Para una historia de Instagram o Facebook?</strong> Compartí la imagen y sumale el sticker <strong>«Enlace»</strong> con el link{conArchivo ? ": ya queda copiado al compartir" : ""}. El link también está escrito en la imagen.
            </p>
          </div>
        </div>
      </dialog>
    </>
  );
}
