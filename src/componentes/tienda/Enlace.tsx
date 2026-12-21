import Link from "next/link";
import type { ComponentProps } from "react";

/**
 * Link de la tienda SIN precarga. Next precarga cada enlace que aparece en pantalla (por si el cliente
 * toca), y en la tienda eso eran decenas de páginas armadas en el servidor por cada visita: lo que hacía
 * pasar el límite de CPU de Cloudflare. Sin precarga, la página se arma recién al tocar.
 */
export default function Enlace(props: ComponentProps<typeof Link>) {
  return <Link prefetch={false} {...props} />;
}
