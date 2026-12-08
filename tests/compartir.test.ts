import { describe, expect, test } from "vitest";
import { enlaceFacebook, enlaceWhatsApp, linkCorto, sitioCorto, textoCompartir } from "@/lib/compartir";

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
  test("Facebook comparte el link (la vista previa sale de la página)", () => {
    const url = new URL(enlaceFacebook("https://www.patitosbebe.com.ar/p/PB-000123/pelota?x=1"));
    expect(url.hostname).toBe("www.facebook.com");
    expect(url.searchParams.get("u")).toBe("https://www.patitosbebe.com.ar/p/PB-000123/pelota?x=1");
  });
});
