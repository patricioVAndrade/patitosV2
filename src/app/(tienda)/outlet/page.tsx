import type { Metadata } from "next";
import Link from "@/componentes/tienda/Enlace";
import { TarjetaOutlet } from "@/componentes/tienda/TarjetaOutlet";
import { outlet } from "@/lib/catalogo";
import { ogBase, twitterBase } from "@/lib/metadatos";

export const dynamic = "force-dynamic";
const description = "Juguetes con algún detalle, más baratos. En cada uno está la foto y qué tiene.";
export const metadata: Metadata = {
  title: "Outlet", description, alternates: { canonical: "/outlet" },
  openGraph: { ...ogBase, title: "Outlet", description, url: "/outlet" }, twitter: twitterBase,
};

export default async function PaginaOutlet() {
  const items = await outlet();
  return (
    <section aria-labelledby="t-outlet" className="mx-auto max-w-6xl px-4 pt-7">
      <h1 id="t-outlet" className="titulo-seccion">Outlet</h1>
      <p className="mb-6 mt-1 max-w-2xl text-gris">Tienen algún detalle y por eso salen menos. En cada uno está la foto y escrito qué tiene. Son pocas unidades: consultanos antes de venir.</p>
      {items.length === 0 ? (
        <div className="rounded-[1.25rem] border-2 border-dashed border-linea px-6 py-12 text-center">
          <p className="text-lg font-bold">Ahora no hay nada en outlet.</p>
          <Link href="/" className="mt-3 inline-block font-bold underline decoration-2 underline-offset-4">Ver todo el catálogo</Link>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">{items.map((o) => <TarjetaOutlet key={o.id} o={o} />)}</div>
      )}
    </section>
  );
}
