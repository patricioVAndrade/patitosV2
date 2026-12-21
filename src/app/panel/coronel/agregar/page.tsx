"use client";
import { AgregarPorCodigo } from "@/componentes/panel/AgregarPorCodigo";
import { FUENTE_CORONEL } from "@/componentes/panel/fuentes";

export default function Agregar() {
  return <AgregarPorCodigo fuente={FUENTE_CORONEL} />;
}
