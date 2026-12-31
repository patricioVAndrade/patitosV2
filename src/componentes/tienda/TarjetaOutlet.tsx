import Link from "@/componentes/tienda/Enlace";
import { IconoWhatsApp } from "@/componentes/ui/Iconos";
import { env } from "@/lib/env";
import { linkWhatsApp, marcaVisible, moneda, nombreVisible, urlFoto, urlProducto } from "@/lib/formato";
import { negocio } from "@/lib/negocio";
import { descuento, mensajeOutlet } from "@/lib/outlet";
import type { ItemOutletWeb } from "@/lib/supabase/database.types";

/** Una unidad de outlet: la foto es la de la falla y la falla va escrita, siempre a la vista. */
export function TarjetaOutlet({ o }: { o: ItemOutletWeb }) {
  const baja = descuento(o.precio_normal, o.precio);
  const nombre = nombreVisible(o.nombre, o.marca);
  const foto = o.fotos[0];
  return (
    <article className="flex min-w-0 flex-col" data-outlet={o.id}>
      <a href={urlFoto(foto?.full ?? o.ruta_thumb)} target="_blank" rel="noopener" aria-label={`Ver en grande la foto de la falla de ${nombre}`} className="relative block aspect-square overflow-hidden rounded-[1.25rem] border-2 border-linea bg-white p-3 transition-colors hover:border-azul">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={urlFoto(foto?.thumb ?? o.ruta_thumb)} alt={`${nombre}, con esta falla: ${o.falla}`} loading="lazy" className="size-full object-contain" />
        {baja && <span className="absolute left-2 top-2 rounded-full bg-azul px-2.5 py-1 text-sm font-bold text-white">−{baja}%</span>}
        {o.fotos.length > 1 && <span className="absolute bottom-2 right-2 rounded-full bg-white/90 px-2 py-0.5 text-xs font-bold">{o.fotos.length} fotos</span>}
      </a>
      {o.fotos.length > 1 && (
        <div className="mt-1.5 flex gap-1.5">
          {o.fotos.slice(1).map((f, i) => (
            <a key={f.full} href={urlFoto(f.full)} target="_blank" rel="noopener" aria-label={`Otra foto de la falla (${i + 2})`} className="size-12 overflow-hidden rounded-lg border-2 border-linea">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={urlFoto(f.thumb)} alt="" loading="lazy" className="size-full object-cover" />
            </a>
          ))}
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1 px-0.5 pt-2.5">
        {o.marca && <p className="text-[0.85rem] font-bold text-celeste-texto">{marcaVisible(o.marca)}</p>}
        <Link href={urlProducto(o)} className="line-clamp-3 text-[0.98rem] leading-snug hover:underline">{nombre}</Link>
        <p className="rounded-lg bg-patito-claro px-2 py-1.5 text-sm leading-snug"><strong>Falla:</strong> {o.falla}</p>
        <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2"><span className="text-xl font-bold">{moneda(o.precio)}</span>{o.precio_normal !== null && <s className="text-sm text-gris"><span className="sr-only">Nuevo: </span>{moneda(o.precio_normal)}</s>}</p>
        <p className="text-sm font-bold text-rojo-texto">{o.quedan === 1 ? "Hay uno solo" : `Quedan ${o.quedan}`}</p>
        <a href={linkWhatsApp(negocio.whatsapp, mensajeOutlet(o, env.sitioUrl))} target="_blank" rel="noopener" className="btn-consultar mt-auto"><IconoWhatsApp className="size-4" /> Consultar</a>
      </div>
    </article>
  );
}
