"use client";
// Imagen de la cartita para Papá Noel o los Reyes Magos: papel con borde de rayas, lo que pidió
// (con la foto si es un artículo del catálogo) y la firma. Se arma en el teléfono; el nombre
// del chico queda solo en la imagen.
import type { NombreTemporada } from "./temporada";
import { aJpg, C, cargarImagen, cargarLetras, DISPLAY, dibujarLogo, LECTURA, lineas, tarjetaFoto } from "./imagenCompartir";

export type Deseo = { sku?: string; nombre: string; foto?: string | null };
/** Lo que cambia entre la cartita de Navidad y la de Reyes. */
export const TEXTOS_CARTITA = {
  navidad: { para: "Papá Noel", saludo: "Querido Papá Noel:", pido: "Para esta Navidad te pido:", archivo: "cartita-papa-noel", emoji: "🎄", lleno: "Papá Noel tiene" },
  reyes: { para: "los Reyes Magos", saludo: "Queridos Reyes Magos:", pido: "Para este Día de Reyes les pido:", archivo: "cartita-reyes-magos", emoji: "👑", lleno: "Los Reyes tienen" },
} as const satisfies Record<NombreTemporada, Record<string, string>>;
const VIOLETA = "#4b2a8c";

export type DatosCartita = { temporada: NombreTemporada; nombre: string; edad: number | null; porte: string; deseos: Deseo[]; sitio: string };

export async function generarCartita(d: DatosCartita): Promise<Blob> {
  const t = TEXTOS_CARTITA[d.temporada];
  const reyes = d.temporada === "reyes";
  const tinta = reyes ? VIOLETA : C.rojoTexto;
  await cargarLetras();
  const [logo, ...fotos] = await Promise.all([cargarImagen("/logo.png"), ...d.deseos.map((x) => (x.foto ? cargarImagen(x.foto) : Promise.resolve(null)))]);
  const W = 1080, H = 1350, B = 34;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;

  // borde de rayas en diagonal: bastón de caramelo en Navidad, violeta y amarillo en Reyes
  ctx.fillStyle = reyes ? C.patito : "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.strokeStyle = reyes ? VIOLETA : C.rojo;
  ctx.lineWidth = 22;
  for (let i = -H; i < W + H; i += 56) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + H, H); ctx.stroke(); }
  ctx.restore();
  // papel
  ctx.fillStyle = "#fffdf4";
  ctx.beginPath(); ctx.roundRect(B, B, W - 2 * B, H - 2 * B, 26); ctx.fill();
  // renglones suaves
  ctx.strokeStyle = "#eef0f5";
  ctx.lineWidth = 2;
  for (let y = 300; y < H - 220; y += 64) { ctx.beginPath(); ctx.moveTo(B + 50, y); ctx.lineTo(W - B - 50, y); ctx.stroke(); }

  const x0 = B + 66, ancho = W - 2 * (B + 66);
  ctx.textAlign = "left";
  ctx.fillStyle = tinta;
  ctx.font = `76px ${DISPLAY}`;
  ctx.fillText(t.saludo, x0, B + 130);

  ctx.fillStyle = C.azul;
  ctx.font = `400 40px ${LECTURA}`;
  let y = B + 214;
  const presentacion = `Me llamo ${d.nombre.trim() || "…"}${d.edad !== null ? ` y tengo ${d.edad} ${d.edad === 1 ? "año" : "años"}` : ""}. Este año me porté ${d.porte}${/[!.]$/.test(d.porte) ? "" : "."}`;
  for (const l of lineas(ctx, presentacion, ancho, 2)) { ctx.fillText(l, x0, y); y += 54; }
  y += 18;
  ctx.font = `600 42px ${LECTURA}`;
  ctx.fillText(t.pido, x0, y);
  y += 34;

  // deseos: con foto si son del catálogo
  const fila = Math.min(150, Math.floor((H - 290 - y) / Math.max(d.deseos.length, 1)));
  const lado = fila - 18;
  d.deseos.forEach((deseo, i) => {
    const fy = y + i * fila;
    if (fotos[i]) {
      tarjetaFoto(ctx, fotos[i]!, x0, fy, lado);
    } else {
      // estrellita en vez de foto
      ctx.fillStyle = C.patito;
      ctx.beginPath(); ctx.roundRect(x0, fy, lado, lado, lado * 0.2); ctx.fill();
      ctx.fillStyle = C.rojo;
      ctx.font = `${Math.round(lado * 0.5)}px ${DISPLAY}`;
      ctx.textAlign = "center";
      ctx.fillText("★", x0 + lado / 2, fy + lado * 0.68);
      ctx.textAlign = "left";
    }
    ctx.fillStyle = C.azul;
    ctx.font = `600 ${lado > 100 ? 34 : 28}px ${LECTURA}`;
    const ls = lineas(ctx, deseo.nombre, ancho - lado - 28, 2);
    const alto = ls.length * (lado > 100 ? 42 : 34);
    ls.forEach((l, j) => ctx.fillText(l, x0 + lado + 28, fy + lado / 2 - alto / 2 + (j + 0.8) * (lado > 100 ? 42 : 34)));
  });

  // firma
  ctx.fillStyle = tinta;
  ctx.font = `56px ${DISPLAY}`;
  ctx.textAlign = "right";
  ctx.fillText(`Con cariño, ${d.nombre.trim() || "yo"}`, W - B - 66, H - B - 150);
  // pie
  ctx.textAlign = "left";
  const altoLogo = logo ? Math.min(70, (220 * logo.naturalHeight) / logo.naturalWidth) : 50;
  dibujarLogo(ctx, logo, x0, H - B - 100, altoLogo, "izquierda");
  ctx.fillStyle = C.gris;
  ctx.font = `400 26px ${LECTURA}`;
  ctx.textAlign = "right";
  ctx.fillText(`Armá la tuya en ${d.sitio}/cartita`, W - B - 66, H - B - 54);

  return aJpg(canvas, 0.9);
}
