"use client";
import { ErrorPantalla } from "@/componentes/ErrorPantalla";

export default function ErrorTienda({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorPantalla error={error} reset={reset} origen="tienda" />;
}
