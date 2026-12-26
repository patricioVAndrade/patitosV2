import { describe, expect, test } from "vitest";
import { enlaceFacebook, enlaceWhatsApp, linkCorto, linkMensaje, mensajeArticulo, sitioCorto, textoCompartir } from "@/lib/compartir";

import { mensajeConsulta } from "@/lib/tienda/consulta";

const SITIO = "https://www.patitosbebe.com.ar";

describe("compartir", () => {
  test("sitio y link corto para imprimir en la imagen", () => {
    expect(sitioCorto("https://www.patitosbebe.com.ar")).toBe("patitosbebe.com.ar");
    expect(sitioCorto("http://localhost:3000/")).toBe("localhost:3000");
    expect(linkCorto("https://www.patitosbebe.com.ar", "PB-000123")).toBe("patitosbebe.com.ar/p/PB-000123");
  });
  test("WhatsApp lleva el nombre y el link (sin número: se elige a quién)", () => {
    const link = "https://www.patitosbebe.com.ar/p/PB-000123/pelota-n-5";
    const url = new URL(enlaceWhatsApp("PELOTA Nº5 & CÍA", link));
    expect(url.origin + url.pathname).toBe("https://wa.me/");
    expect(url.searchParams.get("text")).toBe(textoCompartir("PELOTA Nº5 & CÍA", link));
    expect(url.searchParams.get("text")).toBe(`PELOTA Nº5 & CÍA\n${link}`);
  });
  test("la consulta del cliente lleva nombre, código y el link en su propio renglón", () => {
    const p = { nombre: "PELOTA Nº5 & CÍA", sku: "PB-000123", disponibilidad: "disponible", en_oferta: false };
    expect(linkMensaje(SITIO, p.sku)).toBe(`${SITIO}/p/PB-000123`);
    expect(mensajeArticulo(p, SITIO)).toBe(`Hola! Quisiera consultar por: PELOTA Nº5 & CÍA (Cód: PB-000123)\n${SITIO}/p/PB-000123`);
    expect(mensajeArticulo({ ...p, en_oferta: true }, SITIO)).toContain("OFERTA de: PELOTA");
    // agotado gana a la oferta
    expect(mensajeArticulo({ ...p, en_oferta: true, disponibilidad: "agotado" }, SITIO)).toMatch(/volver a entrar[\s\S]*\/p\/PB-000123$/);
  });
  test("Armá tu consulta: un link por artículo", () => {
    const item = { slug: "x", ruta_thumb: null };
    expect(mensajeConsulta([{ ...item, nombre: "PELOTA", sku: "PB-000001", agotado: false }, { ...item, nombre: "AUTO", sku: "PB-000002", agotado: true }], SITIO)).toBe(
      `Hola! Quisiera consultar por estos artículos:\n1. PELOTA (Cód: PB-000001)\n${SITIO}/p/PB-000001\n2. AUTO (Cód: PB-000002) — figura agotado, ¿vuelve a entrar?\n${SITIO}/p/PB-000002`);
  });
  test("Facebook comparte el link (la vista previa sale de la página)", () => {
    const url = new URL(enlaceFacebook("https://www.patitosbebe.com.ar/p/PB-000123/pelota?x=1"));
    expect(url.hostname).toBe("www.facebook.com");
    expect(url.searchParams.get("u")).toBe("https://www.patitosbebe.com.ar/p/PB-000123/pelota?x=1");
  });
});
