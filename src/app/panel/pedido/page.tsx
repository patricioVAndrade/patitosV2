"use client";
import Link from "next/link";
import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { EnAlza } from "@/componentes/panel/pedido/EnAlza";
import { PedidosHechos } from "@/componentes/panel/pedido/PedidosHechos";
import { QuePedir } from "@/componentes/panel/pedido/QuePedir";
import { Temporadas } from "@/componentes/panel/pedido/Temporadas";

/** Pedido inteligente: qué pedirles a los proveedores, cuánto y cuándo. Sugiere y explica; decide la persona. */
export default function PaginaPedido() {
  return <Suspense><Pedido /></Suspense>;
}

const PARTES = [["", "Qué pedir"], ["alza", "En alza"], ["temporadas", "Temporadas"], ["pedidos", "Pedidos"]] as const;

function Pedido() {
  const ver = useSearchParams().get("ver") ?? "";
  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <h1 className="text-xl font-semibold">Pedido inteligente</h1>
      <nav className="flex gap-1 overflow-x-auto pb-1 sm:gap-1.5" aria-label="Partes del pedido">
        {PARTES.map(([k, t]) => <Link key={k} href={k ? `/panel/pedido?ver=${k}` : "/panel/pedido"} aria-current={ver === k ? "page" : undefined} className={`chip shrink-0 px-2.5 py-1.5 sm:px-3.5 ${ver === k ? "chip-activo" : ""}`}>{t}</Link>)}
      </nav>
      {ver === "alza" ? <EnAlza /> : ver === "temporadas" ? <Temporadas /> : ver === "pedidos" ? <PedidosHechos /> : <QuePedir />}
    </div>
  );
}
