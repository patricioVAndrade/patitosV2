// Ayudas para compartir un artículo: links a cada red, copiar y el menú de compartir del celular.
// Sin dependencias del navegador al importar (se usan también en el servidor y en las pruebas).

/** "https://www.patitosbebe.com.ar" → "patitosbebe.com.ar" */
export const sitioCorto = (sitioUrl: string) => sitioUrl.replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");

/** Link corto para imprimir en la imagen: "patitosbebe.com.ar/p/PB-000123" (lleva igual al artículo). */
export const linkCorto = (sitioUrl: string, sku: string) => `${sitioCorto(sitioUrl)}/p/${sku}`;

/** Texto que acompaña la imagen o el link. */
export const textoCompartir = (nombre: string, link: string) => `${nombre}\n${link}`;

/** WhatsApp: elegís a quién mandarlo (o tu estado) y sale con la vista previa del link. */
export const enlaceWhatsApp = (nombre: string, link: string) => `https://wa.me/?text=${encodeURIComponent(textoCompartir(nombre, link))}`;

/** Facebook: publicar en el muro (o en un grupo) con la vista previa del link. */
export const enlaceFacebook = (link: string) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`;

/** Copia al portapapeles; devuelve si pudo. */
export async function copiar(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    // navegadores viejos o sin permiso: el truco del textarea
    try {
      const t = document.createElement("textarea");
      t.value = texto;
      t.setAttribute("readonly", "");
      t.style.position = "fixed";
      t.style.opacity = "0";
      document.body.appendChild(t);
      t.select();
      const ok = document.execCommand("copy");
      t.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** ¿El celular/navegador puede mandar este archivo con su menú de compartir? */
export function puedeCompartirArchivo(archivo: File | null): archivo is File {
  return !!archivo && typeof navigator !== "undefined" && !!navigator.canShare?.({ files: [archivo] });
}

/** Abre el menú de compartir del celular. Devuelve false si se canceló o no se pudo. */
export async function compartirNativo(datos: ShareData): Promise<boolean> {
  try {
    await navigator.share(datos);
    return true;
  } catch {
    return false;
  }
}
