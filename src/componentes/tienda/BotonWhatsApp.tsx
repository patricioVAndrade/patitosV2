import { linkWhatsApp } from "@/lib/formato";
import { mensajeArticulo } from "@/lib/compartir";
import { env } from "@/lib/env";
import { negocio } from "@/lib/negocio";
import { IconoWhatsApp } from "@/componentes/ui/Iconos";

/** El mensaje lleva el nombre tal como está cargado el código y el link, para que en el local lo abran al toque. */
export function BotonWhatsApp({ p, compacto = false }: { p: { nombre: string; sku: string; disponibilidad: string; en_oferta: boolean }; compacto?: boolean }) {
  const agotado = p.disponibilidad === "agotado";
  const clase = compacto
    ? agotado ? "btn-consultar border-linea text-gris hover:border-azul hover:bg-azul" : "btn-consultar"
    : agotado ? "btn-whatsapp-grande bg-azul hover:bg-azul/90" : "btn-whatsapp-grande";
  return (
    <a href={linkWhatsApp(negocio.whatsapp, mensajeArticulo(p, env.sitioUrl))} target="_blank" rel="noopener" className={clase}>
      <IconoWhatsApp className={compacto ? "size-4" : "size-5"} />
      {agotado ? "Avisame si vuelve" : compacto ? "Consultar" : "Consultar por WhatsApp"}
    </a>
  );
}
