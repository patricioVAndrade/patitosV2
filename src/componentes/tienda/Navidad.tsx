// Decoración de Navidad de la tienda. Todo es dibujo propio (SVG/CSS), liviano y sin
// movimiento si el teléfono tiene las animaciones desactivadas.
import Link from "@/componentes/tienda/Enlace";

/** Gorrito de Papá Noel para ponerle al logo. */
export function GorroPapaNoel({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 56" className={className} aria-hidden>
      <path d="M8 40C14 22 26 8 44 6c8-1 13 4 14 11-6-4-11-3-14 2 4 6 5 13 4 21Z" fill="#e8444b" />
      <path d="M44 6c8-1 13 4 14 11-6-4-11-3-14 2" fill="#c8243a" />
      <rect x="2" y="36" width="54" height="14" rx="7" fill="#fff" stroke="#e4e7ee" strokeWidth="1.5" />
      <circle cx="58" cy="19" r="6" fill="#fff" stroke="#e4e7ee" strokeWidth="1.5" />
    </svg>
  );
}

/** Guirnalda de lucecitas que cuelga debajo de la barra de arriba. */
export function Guirnalda() {
  return <div className="guirnalda" aria-hidden />;
}

/** Sobre con corazón, para el botón de la cartita. */
function Sobre({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="m3 6 9 7 9-7" />
    </svg>
  );
}

/** Portada de Navidad: cielo de noche, Papá Noel en el trineo y el llamado a escribirle. */
export function HeroNavidad() {
  return (
    <section aria-labelledby="t-navidad" className="hero-navidad relative overflow-hidden bg-azul text-white">
      <div className="relative mx-auto grid max-w-6xl items-center gap-2 px-4 pb-16 pt-7 sm:grid-cols-[1.1fr_1fr] sm:gap-8 sm:pb-20 sm:pt-12">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-bold text-patito">
            <span aria-hidden>★</span> Navidad en Patito’s
          </p>
          <h1 id="t-navidad" className="titulo-navidad mt-3">¡Está llegando Papá Noel!</h1>
        </div>
        {/* Papá Noel en el trineo con los renos (dibujo propio) */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/navidad/trineo.svg" alt="" width={440} height={250} className="mx-auto -mb-2 w-full max-w-[24rem] sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:max-w-none" />
        <div className="sm:col-start-1">
          <div className="mt-4 rounded-[1.5rem] bg-white/10 p-4 ring-2 ring-patito/70 sm:p-5">
            <p className="font-display text-2xl leading-tight text-white sm:text-3xl">¿Ya le escribiste a Papá Noel?</p>
            <p className="mt-2 text-white/85">
              Armá la cartita con lo que quieren los chicos: elegí del catálogo o escribí lo que no encuentres, ¡y lo buscamos!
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

/** Ramito de muérdago para los títulos de sección. */
export function Acebo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 28" className={className} aria-hidden>
      <path d="M20 14C12 4 2 6 3 10c3 0 4 3 2 5 4 1 4 5 2 6 7 1 12-3 13-7Z" fill="#17804a" />
      <path d="M20 14c8-10 18-8 17-4-3 0-4 3-2 5-4 1-4 5-2 6-7 1-12-3-13-7Z" fill="#1f9a5c" />
      <circle cx="17" cy="16" r="3.6" fill="#e8444b" />
      <circle cx="23" cy="16" r="3.6" fill="#e8444b" />
      <circle cx="20" cy="11.5" r="3.6" fill="#c8243a" />
    </svg>
  );
}
