"use client";
// Compresión de fotos EN EL CELULAR, antes de subirlas.
// Se estandarizan: cuadradas, fondo blanco, producto centrado y sin bordes blancos de más.
// Una foto de 3-5 MB queda en ~20 KB (miniatura) + ~90 KB (zoom): el 1 GB gratis
// de Supabase alcanza para miles de artículos y la web carga rápido.
//
// Marca de agua: la foto grande de la página lleva el logo al medio, semitransparente
// (productos/<ruta>-m.webp). La original sin marca se guarda en el bucket privado «originales»
// con la misma ruta, y es la que usan el panel para compartir (historias, vistas previas).
// Las miniaturas no llevan marca.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabase/database.types";
import { areaUtil, lienzoCuadrado, type Rect } from "./encuadre";
import { urlFoto } from "./formato";

const BUCKET = "productos";
const ORIGINALES = "originales";
/** Opacidad y ancho (proporción del lado) del logo de la marca de agua. */
export const MARCA = { opacidad: 0.2, ancho: 0.55 } as const;
const TAMANIOS = { thumb: { lado: 400, calidad: 0.72 }, full: { lado: 1000, calidad: 0.78 } } as const;

export type FotoComprimida = {
  thumb: Blob;
  full: Blob;      // original, sin marca
  fullMarca: Blob; // la que se ve en la página
  ancho: number;
  alto: number;
  previa: string; // URL local para mostrarla antes de subir
  pesoOriginal: number;
  huella: string;  // huella de la foto (256 bits en hexadecimal) para detectar repetidas
}

export type FotoSubida = {
  ruta_thumb: string;
  ruta_full: string;
  ancho: number;
  alto: number;
}

async function abrir(file: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if ("createImageBitmap" in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch {
      /* sigue con <img> */
    }
  }
  return new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => mal(new Error("No se pudo leer la imagen"));
    img.src = URL.createObjectURL(file);
  });
}

function aBlob(canvas: HTMLCanvasElement, tipo: string, calidad: number): Promise<Blob | null> {
  return new Promise((ok) => canvas.toBlob(ok, tipo, calidad));
}

/** Recorta bordes blancos sobrantes (se analiza una copia chica para que sea rápido). */
function calcularRecorte(fuente: ImageBitmap | HTMLImageElement): Rect {
  const completo = { x: 0, y: 0, w: fuente.width, h: fuente.height };
  const escala = Math.min(1, 240 / Math.max(fuente.width, fuente.height));
  const aw = Math.max(1, Math.round(fuente.width * escala));
  const ah = Math.max(1, Math.round(fuente.height * escala));
  const c = document.createElement("canvas");
  c.width = aw;
  c.height = ah;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return completo;
  ctx.drawImage(fuente, 0, 0, aw, ah);
  const area = areaUtil(ctx.getImageData(0, 0, aw, ah).data, aw, ah);
  if (!area) return completo;
  // margen de 1 píxel de análisis para no "comerse" el borde del producto
  const x = Math.max(0, (area.x - 1) / escala);
  const y = Math.max(0, (area.y - 1) / escala);
  const w = Math.min(fuente.width - x, (area.w + 2) / escala);
  const h = Math.min(fuente.height - y, (area.h + 2) / escala);
  // si el recorte es casi igual a la foto, no vale la pena
  return w * h > fuente.width * fuente.height * 0.97 ? completo : { x, y, w, h };
}

/**
 * "Huella" de una imagen para encontrar fotos repetidas (dHash de 256 bits, en hexadecimal).
 * Se achica a 17×16 en grises promediando bloques (así da lo mismo en el celular y en la PC)
 * y se compara cada píxel con el de al lado. Dos fotos casi iguales, aunque cambie el tamaño,
 * el recorte o la compresión, quedan a pocos bits de distancia; fotos de productos distintos, lejos.
 */
export function huellaDe(fuente: CanvasImageSource): string {
  const W = 17, H = 16, B = 4; // se dibuja a 68×64 y se promedian bloques de 4×4
  const c = document.createElement("canvas");
  c.width = W * B;
  c.height = H * B;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(fuente, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  const gris = new Float32Array(W * H);
  for (let y = 0; y < c.height; y++) {
    for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      gris[Math.floor(y / B) * W + Math.floor(x / B)]! += px[i]! * 0.299 + px[i + 1]! * 0.587 + px[i + 2]! * 0.114;
    }
  }
  let hex = "";
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W - 1; x += 4) {
      let nibble = 0;
      for (let k = 0; k < 4; k++) nibble = (nibble << 1) | (gris[y * W + x + k]! < gris[y * W + x + k + 1]! ? 1 : 0);
      hex += nibble.toString(16);
    }
  }
  return hex; // 64 caracteres = 256 bits
}

/** Huella de una foto ya subida (para analizar las fotos viejas). */
export async function huellaDeUrl(url: string): Promise<string | null> {
  return new Promise((ok) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => { try { ok(huellaDe(img)); } catch { ok(null); } };
    img.onerror = () => ok(null);
    img.src = url;
  });
}

/** Foto final: cuadrada, fondo blanco, producto centrado con margen parejo. */
async function generar(fuente: ImageBitmap | HTMLImageElement, recorte: Rect, lado: number, calidad: number) {
  const l = lienzoCuadrado(recorte, lado);
  const canvas = document.createElement("canvas");
  canvas.width = l.lienzo;
  canvas.height = l.lienzo;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("El navegador no permite procesar imágenes");
  ctx.fillStyle = "#ffffff"; // fondo blanco (también para PNG transparentes)
  ctx.fillRect(0, 0, l.lienzo, l.lienzo);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(fuente, recorte.x, recorte.y, recorte.w, recorte.h, l.x, l.y, l.w, l.h);
  let blob = await aBlob(canvas, "image/webp", calidad);
  // Safari viejo no genera WebP (devuelve PNG): usamos JPEG
  if (!blob || blob.type !== "image/webp") blob = await aBlob(canvas, "image/jpeg", Math.min(calidad + 0.05, 0.9));
  if (!blob) throw new Error("No se pudo comprimir la imagen");
  return { blob, w: l.lienzo, h: l.lienzo, canvas };
}

let logoCargado: Promise<HTMLImageElement> | null = null;
function logo(): Promise<HTMLImageElement> {
  logoCargado ??= new Promise((ok, mal) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => { logoCargado = null; mal(new Error("No se pudo cargar el logo para la marca de agua")); };
    img.src = "/logo.png";
  });
  return logoCargado;
}

/** Dibuja el logo al medio, semitransparente, sobre el lienzo (que ya tiene la foto). */
async function dibujarMarca(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("El navegador no permite procesar imágenes");
  const l = await logo();
  const w = canvas.width * MARCA.ancho;
  const h = (l.naturalHeight / l.naturalWidth) * w;
  ctx.save();
  ctx.globalAlpha = MARCA.opacidad;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(l, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
  ctx.restore();
}

/** La foto grande con la marca de agua, en el mismo formato. */
async function conMarca(canvas: HTMLCanvasElement, tipo: string): Promise<Blob> {
  await dibujarMarca(canvas);
  const calidad = tipo === "image/webp" ? TAMANIOS.full.calidad : Math.min(TAMANIOS.full.calidad + 0.05, 0.9);
  const blob = await aBlob(canvas, tipo, calidad);
  if (!blob) throw new Error("No se pudo comprimir la imagen");
  return blob;
}

export async function comprimirFoto(file: File | Blob): Promise<FotoComprimida> {
  const fuente = await abrir(file);
  const recorte = calcularRecorte(fuente);
  const t = await generar(fuente, recorte, TAMANIOS.thumb.lado, TAMANIOS.thumb.calidad);
  const f = await generar(fuente, recorte, TAMANIOS.full.lado, TAMANIOS.full.calidad);
  if ("close" in fuente) fuente.close();
  const fullMarca = await conMarca(f.canvas, f.blob.type);
  return { thumb: t.blob, full: f.blob, fullMarca, ancho: f.w, alto: f.h, previa: URL.createObjectURL(t.blob), pesoOriginal: file.size, huella: huellaDe(t.canvas) };
}

/** Huella de una foto tal como quedaría guardada (mismo recorte y tamaño que la miniatura), sin subirla. */
export async function huellaDeFoto(file: File | Blob): Promise<string> {
  const fuente = await abrir(file);
  const t = await generar(fuente, calcularRecorte(fuente), TAMANIOS.thumb.lado, TAMANIOS.thumb.calidad);
  if ("close" in fuente) fuente.close();
  return huellaDe(t.canvas);
}

/** Bits distintos entre dos huellas (64 hex, o 256 «0/1» como las devuelve la base). 256 si alguna no sirve. */
export function distanciaHuellas(a: string, b: string): number {
  const bits = (h: string) => (/^[01]{256}$/.test(h) ? h : /^[0-9a-f]{64}$/i.test(h) ? [...h].map((c) => parseInt(c, 16).toString(2).padStart(4, "0")).join("") : null);
  const x = bits(a), y = bits(b);
  if (!x || !y || !x.includes("1") || !y.includes("1")) return 256;
  let d = 0;
  for (let i = 0; i < 256; i++) if (x[i] !== y[i]) d++;
  return d;
}

/** ¿La foto grande ya tiene la marca de agua? (las que la llevan terminan en «-m.webp»). */
export const tieneMarca = (ruta: string) => /-m\.(webp|jpg)$/.test(ruta);
/** Ruta de la versión con marca de una foto vieja: «x.webp» → «x-m.webp». */
export const rutaConMarca = (ruta: string) => ruta.replace(/\.(webp|jpg)$/, "-m.$1");

function rutaUnica(blob: Blob, sufijo: string): string {
  const ext = blob.type === "image/webp" ? "webp" : "jpg";
  const d = new Date();
  const carpeta = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  const azar = crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  return `${carpeta}/${azar}-${sufijo}.${ext}`;
}

/** Sube miniatura, original (privada) y versión con marca. Si algo falla, borra lo que subió. */
export async function subirFoto(supabase: SupabaseClient<Database>, foto: FotoComprimida): Promise<FotoSubida> {
  const ruta_thumb = rutaUnica(foto.thumb, "t");
  const ruta_full = rutaUnica(foto.full, "f-m");
  const opciones = (b: Blob) => ({ contentType: b.type, cacheControl: "31536000", upsert: false });
  const r1 = await supabase.storage.from(BUCKET).upload(ruta_thumb, foto.thumb, opciones(foto.thumb));
  if (r1.error) throw r1.error;
  const r2 = await supabase.storage.from(ORIGINALES).upload(ruta_full, foto.full, opciones(foto.full));
  const r3 = r2.error ? null : await supabase.storage.from(BUCKET).upload(ruta_full, foto.fullMarca, opciones(foto.fullMarca));
  const error = r2.error ?? r3?.error;
  if (error) {
    await supabase.storage.from(BUCKET).remove([ruta_thumb]);
    if (!r2.error) await supabase.storage.from(ORIGINALES).remove([ruta_full]);
    throw error;
  }
  return { ruta_thumb, ruta_full, ancho: foto.ancho, alto: foto.alto };
}

export async function borrarFotos(supabase: SupabaseClient<Database>, rutas: (string | null | undefined)[]) {
  const lista = rutas.filter((r): r is string => !!r);
  if (!lista.length) return;
  await supabase.storage.from(BUCKET).remove(lista);
  const originales = lista.filter(tieneMarca);
  if (originales.length) await supabase.storage.from(ORIGINALES).remove(originales);
}

/**
 * URL para usar la foto SIN marca en el panel (historias, vistas previas de los links).
 * Devuelve una URL local (blob:) que hay que liberar con URL.revokeObjectURL cuando ya no se use;
 * si la original no está (fotos viejas sin marcar), la pública, que todavía no tiene marca.
 */
export async function urlOriginal(supabase: SupabaseClient<Database>, ruta: string): Promise<string> {
  if (!tieneMarca(ruta)) return urlFoto(ruta);
  const { data, error } = await supabase.storage.from(ORIGINALES).download(ruta);
  if (error || !data) return urlFoto(ruta);
  return URL.createObjectURL(data);
}

/**
 * Le pone la marca de agua a una foto vieja: guarda la original en privado, sube la versión con
 * marca con otro nombre, cambia la ruta en la base y borra la vieja pública. Se puede repetir sin
 * problema si se cortó a la mitad. Devuelve la ruta nueva.
 */
export async function marcarFotoExistente(supabase: SupabaseClient<Database>, ruta: string): Promise<string> {
  if (tieneMarca(ruta)) return ruta;
  const nueva = rutaConMarca(ruta);
  const r = await fetch(urlFoto(ruta), { cache: "no-store" });
  if (!r.ok) throw new Error(`No se pudo bajar la foto ${ruta}`);
  const original = await r.blob();
  const tipo = /\.webp$/.test(ruta) ? "image/webp" : "image/jpeg";
  const img = await abrir(original);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  canvas.getContext("2d")!.drawImage(img, 0, 0);
  if ("close" in img) img.close();
  const marcada = await conMarca(canvas, tipo);
  // Sin «upsert»: pisar un archivo pide permiso de lectura sobre el bucket, que «productos» no da
  // al panel. Si ya está subido (un intento anterior que se cortó), sirve igual: se sube entero o nada.
  const opciones = { contentType: tipo, cacheControl: "31536000", upsert: false };
  const yaEsta = (e: { message?: string; statusCode?: string } | null) =>
    !!e && /exist|duplicate|409/i.test(`${e.message ?? ""} ${e.statusCode ?? ""}`);
  const o = await supabase.storage.from(ORIGINALES).upload(nueva, new Blob([original], { type: tipo }), opciones);
  if (o.error && !yaEsta(o.error)) throw o.error;
  const m = await supabase.storage.from(BUCKET).upload(nueva, marcada, opciones);
  if (m.error && !yaEsta(m.error)) throw m.error;
  const { error } = await supabase.rpc("marcar_foto", { p_ruta: ruta });
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([ruta]);
  return nueva;
}

/** Una foto lista para buscar por imagen: JPEG de hasta 1024 px por lado (como lo manda la web de Coronel). */
export async function jpegParaBuscar(foto: Blob, maxLado = 1024): Promise<Blob> {
  const bm = await createImageBitmap(foto);
  const k = Math.min(1, maxLado / Math.max(bm.width, bm.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k);
  const x = c.getContext("2d")!;
  x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
  x.drawImage(bm, 0, 0, c.width, c.height);
  bm.close?.();
  return await new Promise<Blob>((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error("No se pudo preparar la foto"))), "image/jpeg", 0.85));
}
