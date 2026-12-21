"use client";
import { useEffect } from "react";
import { supabaseNavegador } from "@/lib/supabase/cliente";
import { escucharErrores } from "@/lib/registro";

/** Los errores de programa en la tienda (en el celular de un cliente) van al registro de eventos. */
export function RegistroErroresTienda() {
  useEffect(() => escucharErrores(supabaseNavegador(), "tienda"), []);
  return null;
}
