import Link from "@/componentes/tienda/Enlace";
import { Suspense } from "react";
import { Logo } from "@/componentes/ui/Logo";
import { Buscador } from "@/componentes/tienda/Buscador";
import { NavCategorias } from "@/componentes/tienda/NavCategorias";
import { Pie } from "@/componentes/tienda/Pie";
import { BarraConsulta } from "@/componentes/tienda/BarraConsulta";
import { categoriasConArticulos, hayOfertasYNovedades } from "@/lib/catalogo";
import { ajustesWeb } from "@/lib/tienda/web";
import { AvisoWeb } from "@/componentes/tienda/AvisoWeb";
import { Corona } from "@/componentes/tienda/Reyes";
import { GorroPapaNoel, Guirnalda } from "@/componentes/tienda/Navidad";
import { ContadorVisitas } from "@/componentes/tienda/ContadorVisitas";
import { RegistroErroresTienda } from "@/componentes/tienda/RegistroErrores";

export default async function TiendaLayout({ children }: { children: React.ReactNode }) {
  const [categorias, especiales, web] = await Promise.all([categoriasConArticulos(), hayOfertasYNovedades(), ajustesWeb()]);
  const { temporada } = web;
  return (
    <div className={`tienda flex min-h-dvh flex-col ${temporada ?? ""}`}>
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-2 focus:z-50 focus:rounded-full focus:bg-azul focus:px-4 focus:py-2 focus:text-white">
        Ir al contenido
      </a>
      {web.aviso && <AvisoWeb texto={web.aviso} temporada={temporada} />}
      <header className="sticky top-0 z-30 border-b-2 border-linea bg-white">
        <div className={`mx-auto flex max-w-6xl items-center gap-3 px-4 sm:gap-6 ${temporada ? "pb-2 pt-3.5 sm:pb-2.5 sm:pt-4" : "py-2 sm:py-2.5"}`}>
          <Link href="/" aria-label="Patito's: ir al inicio" className="relative shrink-0">
            <span className="block sm:hidden"><Logo alto={38} /></span>
            <span className="hidden sm:block"><Logo alto={52} /></span>
            {temporada === "reyes" && <Corona className="absolute -left-1.5 -top-2 w-7 -rotate-[20deg] sm:-left-2 sm:-top-2.5 sm:w-9" />}
            {temporada === "navidad" && <GorroPapaNoel className="absolute -left-2 -top-3 w-7 -rotate-[24deg] sm:-left-3 sm:-top-3.5 sm:w-9" />}
          </Link>
          <Suspense fallback={<div className="h-11 flex-1 rounded-full border-2 border-linea" />}>
            <Buscador />
          </Suspense>
        </div>
        {temporada && <Guirnalda />}
      </header>
      <Suspense>
        <NavCategorias
          categorias={categorias.map((c) => ({ slug: c.slug, nombre: c.nombre }))}
          hayOfertas={especiales.ofertas}
          hayNovedades={especiales.nuevos}
          hayOutlet={especiales.outlet}
          temporada={temporada}
        />
      </Suspense>
      <main id="contenido" className="flex-1">{children}</main>
      <Pie temporada={temporada} />
      <BarraConsulta />
      <Suspense><ContadorVisitas /></Suspense>
      <RegistroErroresTienda />
    </div>
  );
}
