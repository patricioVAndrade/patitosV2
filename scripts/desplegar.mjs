// Publica en Cloudflare lo que armó `opennextjs-cloudflare build`.
// Es lo mismo que `opennextjs-cloudflare deploy` sin su paso previo, que abre una conexión remota
// de prueba para leer las variables: con el binding de Workers AI (env.AI) esa conexión pide un
// subdominio workers.dev que la cuenta no usa. Sin caché incremental ni skew protection
// (open-next.config.ts), ese paso no aporta nada.
import { spawnSync } from "node:child_process";

// La caché de la tienda (cloudflare/worker.ts) necesita leer la versión del catálogo: dirección y clave
// pública de Supabase (la misma que ya va en las páginas) y el dominio de la tienda.
const definir = [
  ["__SUPABASE_URL__", process.env.NEXT_PUBLIC_SUPABASE_URL],
  ["__SUPABASE_ANON_KEY__", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY],
  ["__SITIO_URL__", process.env.NEXT_PUBLIC_SITIO_URL],
].flatMap(([k, v]) => (v ? ["--define", `${k}:${JSON.stringify(v)}`] : []));

const r = spawnSync("npx", ["wrangler", "deploy", ...definir, ...process.argv.slice(2)], {
  stdio: "inherit",
  shell: process.platform === "win32",
  // le avisa a wrangler que lo llama OpenNext (si no, wrangler volvería a llamar a OpenNext)
  env: { ...process.env, OPEN_NEXT_DEPLOY: "true" },
});
process.exit(r.status ?? 1);
