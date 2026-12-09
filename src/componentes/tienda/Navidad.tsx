// Decoración de Navidad de la tienda. Todo es dibujo propio (SVG/CSS), liviano y sin
// movimiento si el teléfono tiene las animaciones desactivadas.
import Link from "next/link";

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

/** Arbolito de Navidad con estrella, bolitas, luces y regalos abajo. */
function Arbolito({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 240 280" className={className} aria-hidden>
      {/* tronco */}
      <rect x="106" y="214" width="28" height="30" rx="4" fill="#8a5a3b" />
      {/* tres pisos de ramas */}
      <path d="M120 30 58 118h26L44 178h30L22 230h196l-52-52h30l-40-60h26Z" fill="#136b43" />
      <path d="M120 30 84 82c14 6 30 7 46 3l20-5Zm-36 88h-2l-16 24c22 9 48 10 74 4l28-10-12-18Zm-10 60h-2l-26 30c34 10 78 12 120 4l26-12-14-22Z" fill="#1f9a5c" />
      {/* guirnalda de luces */}
      <path d="M88 92c22 12 48 12 70-2M70 150c34 16 72 16 104-2M48 206c46 18 102 18 146-2" fill="none" stroke="#ffe500" strokeWidth="2.5" strokeDasharray="1 9" strokeLinecap="round" />
      {/* bolitas */}
      <g>
        <circle cx="96" cy="106" r="8" fill="#e8444b" /><circle cx="150" cy="96" r="7" fill="#00cccb" />
        <circle cx="122" cy="128" r="7" fill="#ffe500" /><circle cx="78" cy="166" r="8" fill="#00cccb" />
        <circle cx="166" cy="160" r="8" fill="#e8444b" /><circle cx="120" cy="178" r="7" fill="#fff" />
        <circle cx="62" cy="218" r="8" fill="#ffe500" /><circle cx="104" cy="210" r="8" fill="#e8444b" />
        <circle cx="146" cy="214" r="7" fill="#00cccb" /><circle cx="184" cy="220" r="8" fill="#fff" />
      </g>
      {/* estrella */}
      <path d="m120 4 7.3 14.8 16.3 2.4-11.8 11.5 2.8 16.2L120 41.3l-14.6 7.6 2.8-16.2-11.8-11.5 16.3-2.4Z" fill="#ffe500" stroke="#f2c500" strokeWidth="2" strokeLinejoin="round" />
      {/* regalos al pie */}
      <rect x="30" y="232" width="56" height="44" rx="6" fill="#e8444b" /><rect x="53" y="232" width="10" height="44" fill="#ffe500" />
      <path d="M58 232c-8-12-22-10-21-3 1 5 12 5 21 3Zm0 0c8-12 22-10 21-3-1 5-12 5-21 3Z" fill="#ffe500" />
      <rect x="150" y="240" width="62" height="36" rx="6" fill="#00cccb" /><rect x="176" y="240" width="10" height="36" fill="#fff" />
      <path d="M181 240c-8-11-21-9-20-3 1 5 11 5 20 3Zm0 0c8-11 21-9 20-3-1 5-11 5-20 3Z" fill="#fff" />
      <rect x="94" y="248" width="48" height="28" rx="5" fill="#ffe500" /><rect x="114" y="248" width="8" height="28" fill="#136b43" />
    </svg>
  );
}

/** Sobre con corazón, para el botón de la cartita. */
function Sobre({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <rect x="2.5" y="5" width="19" height="14" rx="2" /><path d="m3 6 9 7 9-7" />
    </svg>
  );
}

/** Portada de Navidad: cielo de noche, arbolito y el llamado a escribirle a Papá Noel. */
export function HeroNavidad() {
  return (
    <section aria-labelledby="t-navidad" className="hero-navidad relative overflow-hidden bg-azul text-white">
      <div className="relative mx-auto grid max-w-6xl items-center gap-2 px-4 pb-16 pt-7 sm:grid-cols-[1.3fr_1fr] sm:gap-8 sm:pb-20 sm:pt-12">
        <div className="flex items-start gap-3 sm:block">
          <div className="min-w-0 flex-1">
            <p className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-sm font-bold text-patito">
              <span aria-hidden>★</span> Navidad en Patito’s
            </p>
            <h1 id="t-navidad" className="titulo-navidad mt-3">¡Ya llegó la Navidad!</h1>
          </div>
          <Arbolito className="w-24 shrink-0 sm:hidden" />
        </div>
        <Arbolito className="row-span-2 mx-auto hidden w-full max-w-[18rem] sm:col-start-2 sm:row-start-1 sm:block" />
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
