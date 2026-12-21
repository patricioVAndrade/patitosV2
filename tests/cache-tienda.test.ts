import { describe, expect, test } from "vitest";
import { claveCache, esCacheable, esGuardable, paraGuardar, paraMandar } from "@/lib/cacheTienda";

const TIENDA = "www.patitosbebe.com.ar";
const pedido = (url: string, init?: RequestInit) => new Request(url, init);

describe("caché de la tienda", () => {
  test("sólo la tienda y sólo GET", () => {
    expect(esCacheable(pedido(`https://${TIENDA}/`), TIENDA)).toBe(true);
    expect(esCacheable(pedido(`https://${TIENDA}/p/PB-000001/auto`), TIENDA)).toBe(true);
    expect(esCacheable(pedido(`https://${TIENDA}/api/catalogo?q=auto`), TIENDA)).toBe(true);
    expect(esCacheable(pedido(`https://${TIENDA}/sitemap.xml`), TIENDA)).toBe(true);
    expect(esCacheable(pedido("https://admin.patitosbebe.com.ar/panel"), TIENDA)).toBe(false);
    expect(esCacheable(pedido(`https://${TIENDA}/`, { method: "POST", body: "x" }), TIENDA)).toBe(false);
    expect(esCacheable(pedido(`https://${TIENDA}/api/otra`), TIENDA)).toBe(false);
    expect(esCacheable(pedido(`https://${TIENDA}/_next/static/x.js`), TIENDA)).toBe(false);
  });

  test("la clave cambia con la versión, la dirección y lo que pide Next", () => {
    const a = claveCache(pedido(`https://${TIENDA}/c/jugueteria`), "100-20261221");
    expect(claveCache(pedido(`https://${TIENDA}/c/jugueteria`), "100-20261221")).toBe(a);
    expect(claveCache(pedido(`https://${TIENDA}/c/jugueteria`), "101-20261221")).not.toBe(a);
    expect(claveCache(pedido(`https://${TIENDA}/c/jugueteria?pag=2`), "100-20261221")).not.toBe(a);
    expect(claveCache(pedido(`https://${TIENDA}/c/jugueteria`, { headers: { RSC: "1" } }), "100-20261221")).not.toBe(a);
    expect(claveCache(pedido(`https://${TIENDA}/c/jugueteria`, { headers: { RSC: "1", "Next-Router-State-Tree": "a" } }), "100-20261221"))
      .not.toBe(claveCache(pedido(`https://${TIENDA}/c/jugueteria`, { headers: { RSC: "1", "Next-Router-State-Tree": "b" } }), "100-20261221"));
    // otros encabezados (el navegador, las cookies) no cambian la clave
    expect(claveCache(pedido(`https://${TIENDA}/c/jugueteria`, { headers: { "User-Agent": "x", Cookie: "a=b" } }), "100-20261221")).toBe(a);
  });

  test("se guardan sólo las respuestas buenas, sin cookies", () => {
    const html = { "content-type": "text/html; charset=utf-8" };
    expect(esGuardable(new Response("x", { headers: html }))).toBe(true);
    expect(esGuardable(new Response("x", { headers: { "content-type": "text/x-component" } }))).toBe(true);
    expect(esGuardable(new Response("x", { status: 404, headers: html }))).toBe(false);
    expect(esGuardable(new Response(null, { status: 308, headers: { location: "/x" } }))).toBe(false);
    expect(esGuardable(new Response("x", { headers: { ...html, "set-cookie": "a=b" } }))).toBe(false);
    expect(esGuardable(new Response("x", { headers: { "content-type": "image/png" } }))).toBe(false);
  });

  test("Cloudflare la guarda unas horas, pero al navegador le llega como la mandó Next", async () => {
    const original = new Response("<html>hola</html>", { headers: {
      "content-type": "text/html", "cache-control": "private, no-cache, no-store, max-age=0, must-revalidate", vary: "RSC, Next-Router-State-Tree",
    } });
    const guardada = paraGuardar(original);
    expect(guardada.headers.get("cache-control")).toMatch(/^public, max-age=\d+/);
    expect(guardada.headers.get("vary")).toBeNull();
    const mandada = paraMandar(guardada);
    expect(mandada.headers.get("cache-control")).toBe("private, no-cache, no-store, max-age=0, must-revalidate");
    expect(mandada.headers.get("vary")).toBe("RSC, Next-Router-State-Tree");
    expect(mandada.headers.get("x-cache-tienda")).toBe("HIT");
    expect(mandada.headers.get("x-cc-original")).toBeNull();
    expect(await mandada.text()).toBe("<html>hola</html>");
  });
});
