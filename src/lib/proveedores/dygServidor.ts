// Sólo en el servidor: el usuario y la contraseña de DyG (secretos de Cloudflare, nunca en el código).
import { getCloudflareContext } from "@opennextjs/cloudflare";

export function secretoDyg(nombre: "DYG_USUARIO" | "DYG_CLAVE"): string | undefined {
  try {
    const env = getCloudflareContext().env as unknown as Record<string, string | undefined>;
    if (env[nombre]) return env[nombre];
  } catch { /* fuera de Cloudflare (pruebas locales) */ }
  return process.env[nombre];
}
