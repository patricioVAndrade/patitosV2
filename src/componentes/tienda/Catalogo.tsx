import Link from "@/componentes/tienda/Enlace";
import { ajustesWeb } from "@/lib/tienda/web";
import { Acebo, HeroNavidad } from "@/componentes/tienda/Navidad";
import { Corona, HeroReyes } from "@/componentes/tienda/Reyes";
import type { NombreTemporada } from "@/lib/temporada";
import {
  buscarCatalogo, categoriasConArticulos, categoriasConFoto, marcasConArticulos, novedades, ofertas, outlet, POR_PAGINA, type FiltrosCatalogo,
} from "@/lib/catalogo";
import { marcaVisible, urlFoto } from "@/lib/formato";
import { ListaProductos } from "./ListaProductos";
import { TarjetaProducto } from "./TarjetaProducto";
import { TarjetaOutlet } from "./TarjetaOutlet";
import { Estante } from "./Estante";

const TITULO_NUEVOS = { navidad: "Lo nuevo para Navidad", reyes: "Lo nuevo para Reyes" };
const cantidad = (n: number) => `${n.toLocaleString("es-AR")} artículo${n === 1 ? "" : "s"}`;

/** Inicio sin filtros: vidriera (recién llegados → ofertas → categorías → todo). Con filtros: resultados. */
export async function Catalogo({ filtros, titulo }: { filtros: FiltrosCatalogo; titulo?: string }) {
  const portada = !filtros.q && !filtros.categoria && !filtros.marca && !filtros.filtro && (filtros.pagina ?? 1) === 1;
  return portada ? <Portada /> : <Resultados filtros={filtros} tituloFijo={titulo} />;
}

async function Portada() {
  const [nuevos, enOferta, deOutlet, categorias, marcas, todo, web] = await Promise.all([
    novedades(12),
    ofertas(8),
    outlet(4),
    categoriasConFoto(),
    marcasConArticulos(),
    buscarCatalogo({}),
    ajustesWeb(),
  ]);

  return (
    <>
      {web.temporada === "navidad" && <HeroNavidad />}
      {web.temporada === "reyes" && <HeroReyes />}
      {nuevos.length > 0 && (
        <section aria-labelledby="t-nuevos" className="seccion-nuevos bg-celeste-claro">
          <div className="mx-auto max-w-6xl px-4 pb-8 pt-7 sm:pb-10 sm:pt-9">
            <Encabezado
              id="t-nuevos"
              titulo={web.temporada ? TITULO_NUEVOS[web.temporada] : "Recién llegados"}
              bajada={web.temporada === "reyes" ? "Lo último que llegó al local, listo para los zapatitos." : web.temporada ? "Lo último que llegó al local para estas fiestas." : "Lo último que entró al local."}
              link={{ href: "/?f=nuevos", texto: "Ver todos" }}
              adorno={web.temporada}
            />
            <Estante items={nuevos} prioridad etiqueta="Recién llegados" />
          </div>
        </section>
      )}

      {enOferta.items.length > 0 && (
        <section aria-labelledby="t-ofertas" className="mx-auto max-w-6xl px-4 pt-10">
          <Encabezado
            id="t-ofertas"
            titulo="Ofertas"
            bajada="Precios especiales mientras haya stock."
            link={enOferta.total > enOferta.items.length ? { href: "/?f=ofertas", texto: `Ver las ${enOferta.total}` } : undefined}
          />
          <div className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">
            {enOferta.items.map((p, i) => <TarjetaProducto key={p.id} p={p} indice={i} />)}
          </div>
        </section>
      )}

      {deOutlet.length > 0 && (
        <section aria-labelledby="t-outlet" className="mx-auto max-w-6xl px-4 pt-12">
          <Encabezado id="t-outlet" titulo="Outlet" bajada="Con algún detalle y más baratos. En cada uno está la foto y qué tiene." link={{ href: "/outlet", texto: "Ver todo" }} />
          <div className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 lg:grid-cols-4">{deOutlet.map((o) => <TarjetaOutlet key={o.id} o={o} />)}</div>
        </section>
      )}

      {categorias.length > 0 && (
        <section aria-labelledby="t-categorias" className="mx-auto max-w-6xl px-4 pt-12">
          <Encabezado id="t-categorias" titulo="Buscá por categoría" />
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {categorias.map((c) => (
              <li key={c.slug}>
                <Link href={`/c/${c.slug}`} className="flex items-center gap-3 rounded-[1.25rem] border-2 border-linea bg-white p-2 pr-3 transition-colors hover:border-azul">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={urlFoto(c.ruta_thumb)} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl object-contain sm:size-16" />
                  <span className="min-w-0">
                    <span className="block font-bold leading-tight">{c.nombre}</span>
                    <span className="block text-sm text-gris">{cantidad(c.cantidad)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {marcas.length > 0 && (
        <section aria-labelledby="t-marcas" className="mx-auto max-w-6xl px-4 pt-12">
          <Encabezado id="t-marcas" titulo="Marcas" />
          <ul className="flex flex-wrap gap-2">
            {marcas.slice(0, 24).map((m) => (
              <li key={m.slug}>
                <Link href={`/m/${m.slug}`} className="chip-tienda">
                  {marcaVisible(m.nombre)}<span className="ml-1.5 font-normal text-gris">{m.cantidad}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="t-todo" className="mx-auto max-w-6xl px-4 pt-12">
        <Encabezado id="t-todo" titulo="Todo el catálogo" bajada={todo.total ? `${cantidad(todo.total)} en el local.` : undefined} />
        <ListaProductos iniciales={todo.items} total={todo.total} porPagina={POR_PAGINA} paginaInicial={1} consulta={{}} />
      </section>
    </>
  );
}

async function Resultados({ filtros, tituloFijo }: { filtros: FiltrosCatalogo; tituloFijo?: string }) {
  const [{ items, total, exactos, corregida }, categorias, web] = await Promise.all([buscarCatalogo(filtros), categoriasConArticulos(), ajustesWeb()]);
  const categoria = categorias.find((c) => c.slug === filtros.categoria)?.nombre;
  const titulo = tituloFijo ?? (filtros.filtro === "ofertas" ? "Ofertas" : filtros.filtro === "nuevos" ? (web.temporada ? TITULO_NUEVOS[web.temporada] : "Recién llegados") : categoria ?? "Catálogo");
  // "pelpta" no está tal cual, pero "pelota" sí: se avisa qué se buscó en realidad
  const corregido = filtros.q && total > 0 && exactos === 0 && corregida ? corregida : null;
  const detalle = [
    filtros.q ? `para “${filtros.q}”` : null,
    filtros.filtro && categoria ? `en ${categoria}` : null,
  ].filter(Boolean).join(" ");

  return (
    <section aria-labelledby="t-resultados" className="mx-auto max-w-6xl px-4 pt-7">
      <h1 id="t-resultados" className="titulo-seccion">{titulo}</h1>
      <p className="mb-5 mt-1 text-gris" aria-live="polite">
        {total === 0 ? "Sin resultados" : cantidad(total)}{corregido ? ` para “${corregido}”` : detalle ? ` ${detalle}` : ""}
      </p>
      {corregido && (
        <p className="-mt-3 mb-5 text-sm text-gris">
          No encontramos “{filtros.q}” tal cual, así que te mostramos lo más parecido.
        </p>
      )}

      {total === 0 ? (
        <div className="rounded-[1.25rem] border-2 border-dashed border-linea px-6 py-12 text-center">
          <p className="text-lg font-bold">No encontramos {filtros.q ? `“${filtros.q}”` : "artículos acá"}.</p>
          <p className="mt-1 text-gris">Probá con otra palabra, o preguntanos por WhatsApp: muchas cosas no llegan a estar en la web.</p>
          {web.temporada && filtros.q && (
            <Link href={`/cartita?deseo=${encodeURIComponent(filtros.q)}`} className="mx-auto mt-5 flex w-fit items-center gap-2 rounded-full bg-rojo-texto px-5 py-3 font-bold text-white transition hover:brightness-110">
              {web.temporada === "reyes" ? "¿Es para Reyes? Pedíselo a los Reyes Magos en tu cartita" : "¿Es para Navidad? Pedíselo a Papá Noel en tu cartita"}
            </Link>
          )}
          <Link href="/" className="mt-4 inline-block font-bold underline decoration-2 underline-offset-4">Ver todo el catálogo</Link>
        </div>
      ) : (
        <ListaProductos
          key={JSON.stringify(filtros)}
          iniciales={items}
          total={total}
          porPagina={POR_PAGINA}
          paginaInicial={filtros.pagina ?? 1}
          consulta={{ q: filtros.q, cat: filtros.categoria, marca: filtros.marca, f: filtros.filtro }}
        />
      )}
    </section>
  );
}

function Encabezado({ id, titulo, bajada, link, adorno = null }: { id: string; titulo: string; bajada?: string; link?: { href: string; texto: string }; adorno?: NombreTemporada | null }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div>
        <h2 id={id} className="titulo-seccion">{adorno === "navidad" && <Acebo className="mr-1.5 inline-block h-[0.8em] w-auto align-[-0.05em]" />}{adorno === "reyes" && <Corona className="mr-2 inline-block h-[0.8em] w-auto align-[-0.05em]" />}{titulo}</h2>
        {bajada && <p className="mt-1 text-gris">{bajada}</p>}
      </div>
      {link && (
        <Link href={link.href} className="shrink-0 pb-1 font-bold underline decoration-2 underline-offset-4 hover:text-celeste-texto">
          {link.texto}
        </Link>
      )}
    </div>
  );
}
