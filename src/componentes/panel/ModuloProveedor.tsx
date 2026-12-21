"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Un proveedor (Coronel, DyG…): todo lo que se puede hacer con él, en pestañas. */
export function ModuloProveedor({ nombre, base, children }: { nombre: string; base: string; children: ReactNode }) {
  const ruta = usePathname();
  const pestanas = [
    { href: base, texto: "Precios y vincular" },
    { href: `${base}/agregar`, texto: "Agregar por código" },
    { href: `${base}/fotos`, texto: "Fotos" },
    { href: "/panel/factura", texto: "Cargar factura" },
  ];
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold">{nombre}</h1>
        <nav aria-label={`Opciones de ${nombre}`} className="-mx-1 flex gap-1 overflow-x-auto pb-1">
          {pestanas.map((p) => {
            const activa = ruta === p.href;
            return (
              <Link key={p.href} href={p.href} aria-current={activa ? "page" : undefined}
                className={`shrink-0 rounded-full border px-3 py-1.5 text-sm ${activa ? "border-coral bg-coral text-white" : "border-borde bg-white hover:border-coral"}`}>
                {p.texto}
              </Link>
            );
          })}
        </nav>
      </div>
      {children}
    </div>
  );
}
