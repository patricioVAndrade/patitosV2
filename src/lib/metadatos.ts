// Datos que leen WhatsApp, Facebook, Instagram, X, Telegram… al pegar un link (Open Graph).
// Next reemplaza "openGraph" entero si una página define el suyo: por eso la base se repite acá.
import type { Metadata } from "next";
import { negocio } from "./negocio";

/** Tarjeta general (logo del local), para la portada, categorías, marcas y artículos sin foto. */
export const IMAGEN_GENERAL = { url: "/og.jpg", width: 1200, height: 630, alt: negocio.nombre };

export const ogBase = { siteName: negocio.nombre, locale: "es_AR", type: "website" } as const;

export const twitterBase: Metadata["twitter"] = { card: "summary_large_image" };
