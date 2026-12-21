import type { ReactNode } from "react";
import { ModuloProveedor } from "@/componentes/panel/ModuloProveedor";

export default function Layout({ children }: { children: ReactNode }) {
  return <ModuloProveedor nombre="DyG" base="/panel/dyg">{children}</ModuloProveedor>;
}
