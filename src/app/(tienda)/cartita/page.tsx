import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { ArmadorCartita } from "@/componentes/tienda/ArmadorCartita";
import { ajustesWeb } from "@/lib/tienda/web";
import { env } from "@/lib/env";
import { sitioCorto } from "@/lib/compartir";
import { negocio } from "@/lib/negocio";

export async function generateMetadata(): Promise<Metadata> {
  const para = (await ajustesWeb()).temporada === "reyes" ? "los Reyes Magos" : "Papá Noel";
  return {
    title: `Cartita para ${para}`,
    description: `Armá la cartita para ${para} con los juguetes de ${negocio.nombre} y compartila con la familia.`,
    alternates: { canonical: "/cartita" },
  };
}

export default async function PaginaCartita({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { temporada } = await ajustesWeb();
  if (!temporada) redirect("/"); // fuera de Navidad y Reyes no hay cartita
  const reyes = temporada === "reyes";
  const d = (await searchParams).deseo;
  const deseo = (Array.isArray(d) ? d[0] : d)?.slice(0, 80);
  return (
    <div className="mx-auto max-w-2xl px-4 pt-6">
      <h1 className="titulo-seccion">Cartita para {reyes ? "los Reyes Magos" : "Papá Noel"}</h1>
      <p className="mt-1 text-gris">Escribí lo que querés para {reyes ? "Reyes" : "Navidad"} (aunque no esté en la web) o elegilo del catálogo. Después mandale la cartita a la familia.</p>
      <ArmadorCartita temporada={temporada} sitio={sitioCorto(env.sitioUrl)} deseoInicial={deseo} />
    </div>
  );
}
