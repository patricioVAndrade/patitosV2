import type { Server } from "node:http";
export function crearCertificado(dir: string): { cert: string; clave: string };
export function crearArca(o: { cert: string; dir: string }): {
  servidor: Server; estado: { hechas: Map<string, { n: number; total: number; cae: string }>; permisos: number; pedidos: string[]; cortadas: number; token: string | null };
};
