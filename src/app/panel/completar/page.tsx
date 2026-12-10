"use client";
import { PrepararTarjetas } from "@/componentes/panel/PrepararTarjetas";
import { DatosQueFaltan } from "@/componentes/panel/DatosQueFaltan";

export default function PaginaCompletar() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Datos que faltan</h1>
        <p className="text-sm text-suave">Artículos a los que les falta algo para verse bien en la página.</p>
      </div>
      <PrepararTarjetas />
      <DatosQueFaltan />
    </div>
  );
}
