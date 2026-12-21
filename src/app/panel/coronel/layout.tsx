import type { ReactNode } from "react";
import { ModuloProveedor } from "@/componentes/panel/ModuloProveedor";

export default function Layout({ children }: { children: ReactNode }) {
  return <ModuloProveedor nombre="Coronel" base="/panel/coronel">{children}</ModuloProveedor>;
}
