// Decoración de Reyes de la tienda (27/12 al 6/1, o lo que diga el panel). Dibujo propio, como la de Navidad.
import Link from "@/componentes/tienda/Enlace";
import { Sobre } from "@/componentes/tienda/Navidad";

/** Corona para el logo y los títulos. */
export function Corona({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 46" className={className} aria-hidden>
      <path d="M9 41 4 13l15 11L32 5l13 19 15-11-5 28Z" fill="#ffe500" stroke="#f2b800" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="20" cy="33" r="3" fill="#00cccb" />
      <circle cx="32" cy="33" r="4" fill="#e8444b" />
      <circle cx="44" cy="33" r="3" fill="#00cccb" />
    </svg>
  );
}

/** Portada de Reyes: los tres en camello siguiendo la estrella y el llamado a escribirles. */
export function HeroReyes() {
  return (
    <section aria-labelledby="t-reyes" className="hero-reyes relative overflow-hidden text-white">
      <div className="relative mx-auto grid max-w-6xl items-center gap-2 px-4 pb-20 pt-7 sm:grid-cols-[1.1fr_1fr] sm:gap-8 sm:pb-24 sm:pt-12">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-bold text-patito">
            <span aria-hidden>★</span> Reyes en Patito’s
          </p>
          <h1 id="t-reyes" className="titulo-navidad mt-3">¡Ya vienen los Reyes Magos!</h1>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/reyes/camellos.svg" alt="" width={440} height={250} className="mx-auto w-full max-w-[24rem] sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:max-w-none" />
        <div className="sm:col-start-1">
          <div className="mt-4 rounded-[1.5rem] bg-white/10 p-4 ring-2 ring-patito/70 sm:p-5">
            <p className="font-display text-2xl leading-tight text-white sm:text-3xl">¿Ya les escribiste a los Reyes?</p>
            <p className="mt-2 text-white/85">
              Armá la cartita para dejar con los zapatitos la noche del 5: elegí del catálogo o escribí lo que no encuentres, ¡y lo buscamos!
            </p>
            <Link href="/cartita" className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-patito px-6 py-3.5 text-lg font-bold text-azul shadow-[0_4px_0_#c8243a] transition hover:brightness-95 active:translate-y-0.5 active:shadow-[0_2px_0_#c8243a] sm:w-auto">
              <Sobre className="size-6" /> Escribir mi cartita
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
