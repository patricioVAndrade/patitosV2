"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Perfil } from "@/lib/supabase/database.types";
import { puede } from "@/lib/permisos";
import { env } from "@/lib/env";
import { IconoAjustePrecio, IconoEtiqueta, IconoFotos, IconoInicio, IconoLista, IconoMas, IconoReloj, IconoSalir, IconoUnir, IconoUsuarios, IconoFactura, IconoEstrella, IconoCarta, IconoCaja, IconoTarjeta, IconoVentas, IconoEscanear, IconoVerificar, IconoCompletar, IconoMarcas, IconoLibreta, IconoRegalo, IconoIngresos } from "@/componentes/ui/Iconos";

/** Herramientas: en la PC van en la barra lateral; en el celular, dentro de "Más". */
export function herramientasPanel(perfil: Perfil) {
  return [
    { href: "/panel/fiados", texto: "Fiados", Icono: IconoLibreta, detalle: "Quién debe, cuánto y desde cuándo, con sus pagos" },
    { href: "/panel/gift-cards", texto: "Gift cards", Icono: IconoRegalo, detalle: "Crear, imprimir y validar las tarjetas de regalo" },
    { href: "/panel/mercado-pago", texto: "Pagos de Mercado Pago", Icono: IconoIngresos, detalle: "Las transferencias y los cobros que van entrando" },
    { href: "/panel/masiva", texto: "Carga Masiva", Icono: IconoFotos, detalle: "Subir muchas fotos juntas y cargarlas de a una" },
    { href: "/panel/factura", texto: "Cargar desde factura", Icono: IconoFactura, detalle: "Los artículos de un pedido, desde la foto o el PDF" },
    { href: "/panel/controlar", texto: "Controlar boleta", Icono: IconoVerificar, detalle: "Escanear lo que llegó contra la factura y ver qué falta" },
    { href: "/panel/pedido", texto: "Pedido inteligente", Icono: IconoVentas, detalle: "Qué pedir, cuánto y cuándo, según la temporada y lo que se vende" },
    { href: "/panel/outlet", texto: "Outlet", Icono: IconoEtiqueta, detalle: "Las unidades con alguna falla, más baratas y con su etiqueta" },
    { href: "/panel/coronel", texto: "Coronel", Icono: IconoAjustePrecio, detalle: "Revisar costos, vincular y agregar por código" },
    { href: "/panel/dyg", texto: "DyG", Icono: IconoAjustePrecio, detalle: "Revisar costos, vincular y agregar por código" },
    { href: "/panel/guardados", texto: "Guardados para clientes", Icono: IconoReloj, detalle: "Lo que se apartó y pasan a buscar después" },
    { href: "/panel/notas", texto: "Notas internas", Icono: IconoCompletar, detalle: "Faltantes y pendientes de cada artículo, para que los tome cualquiera" },
    { href: "/panel/escanear-codigos", texto: "Escanear códigos que faltan", Icono: IconoEscanear, detalle: "Los que no tienen código de barras, de a uno, para escanearlos en el estante" },
    { href: "/panel/etiquetas", texto: "Etiquetas con código", Icono: IconoEtiqueta, detalle: "Código de barras para los que no traen, listo para imprimir" },
    { href: "/panel/gondola", texto: "Carteles de precio", Icono: IconoEtiqueta, detalle: "Cartelitos con el precio grande, para los portaprecios" },
    { href: "/panel/marcas", texto: "Marcas", Icono: IconoMarcas, detalle: "Las marcas para elegir al cargar y unir repetidas" },
    { href: "/panel/completar", texto: "Datos que faltan", Icono: IconoCompletar, detalle: "Sin foto, sin precio, sin marca y más" },
    { href: "/panel/revisar", texto: "Verificar Existencia de artículos", Icono: IconoVerificar, detalle: "¿Sigue habiendo lo que hace mucho no se toca?" },
    { href: "/panel/repetidos", texto: "Verificar Repetidos", Icono: IconoUnir, detalle: "Artículos que parecen cargados dos veces" },
    { href: "/panel/precios", texto: "Ajuste de Precios", Icono: IconoAjustePrecio, detalle: "Aumentos por marca, proveedor o categoría" },
    { href: "/panel/visitas", texto: "Visitas a la web", Icono: IconoVerificar, detalle: "Cuánta gente hay ahora en la página y qué mira" },
    { href: "/panel/ventas", texto: "Ventas", Icono: IconoVentas, detalle: "Lo cobrado por día o por fechas, con descarga en Excel" },
    { href: "/panel/formas-pago", texto: "Formas de pago", Icono: IconoTarjeta, detalle: "Recargo con tarjeta y cuotas" },
    { href: "/panel/web", texto: "Temporadas y aviso", Icono: IconoEstrella, detalle: "Decoración de Navidad y Reyes, y aviso de horarios" },
    { href: "/panel/cartitas", texto: "Cartitas de los chicos", Icono: IconoCarta, detalle: "Lo que piden a Papá Noel y a los Reyes, con descarga en Excel" },
    { href: "/panel/marca-agua", texto: "Marca de agua", Icono: IconoFotos, detalle: "El logo en las fotos de la página" },
    ...(puede.verHistorial(perfil.rol) ? [{ href: "/panel/historial", texto: "Historial", Icono: IconoReloj, detalle: "Quién cambió qué y cuándo" }] : []),
    ...(puede.verHistorial(perfil.rol) ? [{ href: "/panel/registro", texto: "Registro de eventos", Icono: IconoVerificar, detalle: "Errores, avisos y lo que pasa solo" }] : []),
    ...(puede.administrarUsuarios(perfil.rol) ? [{ href: "/panel/usuarios", texto: "Usuarios", Icono: IconoUsuarios, detalle: "Aprobar y bloquear al personal" }] : []),
  ];
}

export function NavPanel({ perfil }: { perfil: Perfil }) {
  const ruta = usePathname();
  type Item = { href: string; texto: string; Icono: (p: { className?: string }) => React.ReactElement; exacto?: boolean };
  const principales: Item[] = [
    { href: "/panel", texto: "Inicio", Icono: IconoInicio, exacto: true },
    { href: "/panel/articulos", texto: "Artículos", Icono: IconoLista },
    { href: "/panel/consultar", texto: "Consultar", Icono: IconoEscanear },
    { href: "/panel/cobrar", texto: "Cobrar", Icono: IconoCaja },
  ];
  const herramientas = herramientasPanel(perfil);
  const items: Item[] = [...principales, ...herramientas];
  const enHerramienta = ruta === "/panel/mas" || herramientas.some((h) => ruta.startsWith(h.href));
  const celular: Item[] = [...principales, { href: "/panel/mas", texto: "Más", Icono: IconoMas }];
  const activo = (href: string, exacto?: boolean) =>
    href === "/panel/mas" ? enHerramienta : exacto ? ruta === href : ruta.startsWith(href);

  return (
    <>
      {/* Escritorio y tablet: barra lateral. La lista tiene su propio desplazamiento: si no entra, baja ella y no la página */}
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-borde bg-white py-4 md:flex">
        <Link href="/panel" className="mb-4 shrink-0 px-4 text-lg font-semibold">🐣 Panel</Link>
        <nav aria-label="Menú del panel" className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain px-4 pb-2">
          {items.map(({ href, texto, Icono, exacto }) => (
            <Link key={href} href={href} className={`flex items-center gap-3 rounded-xl px-3 py-2 ${activo(href, exacto) ? "bg-coral text-white" : "hover:bg-crema"}`}>
              <Icono /> {texto}
            </Link>
          ))}
        </nav>
        <div className="shrink-0 border-t border-borde px-4 pt-4 text-sm">
          <p className="font-medium">{perfil.nombre}</p>
          <p className="mb-2 text-xs capitalize text-suave">{perfil.rol}</p>
          <div className="flex gap-2">
            <a href={`${env.sitioUrl}/`} target="_blank" rel="noopener" className="btn-claro px-3 py-1 text-xs">Ver catálogo</a>
            <form action="/auth/salir" method="post"><button className="btn-claro px-3 py-1 text-xs" title="Salir"><IconoSalir className="size-4" /></button></form>
          </div>
        </div>
      </aside>

      {/* Celular: barra superior + pestañas abajo */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-borde bg-white px-4 py-2.5 md:hidden">
        <span className="font-semibold">🐣 Panel</span>
        <div className="flex items-center gap-3 text-sm">
          <span className="max-w-32 truncate">{perfil.nombre}</span>
          <form action="/auth/salir" method="post"><button aria-label="Salir" className="p-1 text-suave"><IconoSalir className="size-5" /></button></form>
        </div>
      </header>
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t border-borde bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {celular.map(({ href, texto, Icono, exacto }) => (
          <Link key={href} href={href} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[0.7rem] ${activo(href, exacto) ? "font-semibold text-coral" : "text-suave"}`}>
            <Icono className="size-6" />
            {texto}
          </Link>
        ))}
      </nav>
    </>
  );
}
