import type { Metadata } from "next";
import { ArmadorCartita } from "@/componentes/tienda/ArmadorCartita";
import { env } from "@/lib/env";
import { sitioCorto } from "@/lib/compartir";
import { negocio } from "@/lib/negocio";

export const metadata: Metadata = {
  title: "Cartita para Papá Noel",
  description: `Armá la cartita para Papá Noel con los juguetes de ${negocio.nombre} y compartila con la familia.`,
  alternates: { canonical: "/cartita" },
};

export default async function PaginaCartita({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const d = (await searchParams).deseo;
  const deseo = (Array.isArray(d) ? d[0] : d)?.slice(0, 80);
  return (
    <div className="mx-auto max-w-2xl px-4 pt-6">
      <h1 className="titulo-seccion">Cartita para Papá Noel</h1>
      <p className="mt-1 text-gris">Escribí lo que querés para Navidad (aunque no esté en la web) o elegilo del catálogo. Después mandale la cartita a la familia.</p>
      <ArmadorCartita sitio={sitioCorto(env.sitioUrl)} deseoInicial={deseo} />
    </div>
  );
}
