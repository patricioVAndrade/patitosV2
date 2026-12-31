import { describe, expect, it } from "vitest";
import { cuantoPedir, diasPorVender, MAX_ALZA, momento, parteRegistrada, predecir, type ArticuloPedido, type DatosPedido, type Temporada } from "@/lib/prediccion";

const clases: Temporada = { id: 1, clave: "clases", nombre: "Vuelta al cole 2028", desde: "2028-02-01", hasta: "2028-03-14", pedir_desde: "2028-01-03", pedir_hasta: "2028-01-28", impulso: 2.5, nota: null };
const art = (x: Partial<ArticuloPedido> = {}): ArticuloPedido => ({
  id: "a", sku: "PB-1", nombre: "MOCHILA", categoria_id: 1, categoria: "Librería", proveedor_id: 1, codigo: "X1", costo: 100, ruta_thumb: null, disponibilidad: "disponible",
  cargado: "2026-10-01", entra_por: "categoría", vend_temporada: 0, vend_90: 0, vend_14: 0, ultima_venta: null, vistas_14: 0, vistas_70: 0, cartitas: 0, en_camino: 0, moda: null, viene_de_a: null, ...x,
});
const datos = (articulos: ArticuloPedido[], x: Partial<DatosPedido> = {}): DatosPedido => ({
  hoy: "2028-01-10", primera_venta: "2026-12-12", temporada: clases, anterior: { desde: "2027-02-01", hasta: "2027-03-14" },
  crecimiento: { ahora: 100, antes: 100 }, correccion: null, articulos, ...x,
});
const uno = (x: Partial<ArticuloPedido>, d: Partial<DatosPedido> = {}) => predecir(datos([art(x)], d)).get("a")!;

describe("predicción de compras", () => {
  it("cuenta los días que quedan de la temporada", () => {
    expect(diasPorVender({ hoy: "2028-01-10", temporada: clases })).toBe(43);
    expect(diasPorVender({ hoy: "2028-03-10", temporada: clases })).toBe(5);
    expect(diasPorVender({ hoy: "2028-04-01", temporada: clases })).toBe(0);
    expect(diasPorVender({ hoy: "2028-01-10", temporada: null })).toBe(30);
  });

  it("sabe qué parte de la temporada anterior quedó registrada", () => {
    expect(parteRegistrada(datos([]))).toBe(1);
    expect(parteRegistrada({ primera_venta: "2026-12-12", anterior: { desde: "2026-02-01", hasta: "2026-03-14" } })).toBe(0);
    expect(parteRegistrada({ primera_venta: "2026-12-12", anterior: { desde: "2026-12-01", hasta: "2027-01-06" } })).toBeCloseTo(26 / 37, 2);
  });

  it("con la temporada pasada, se apoya en lo que se vendió esa vez", () => {
    const s = uno({ vend_temporada: 20, vend_90: 10 });
    expect(s.esperado).toBeGreaterThan(15);
    expect(s.esperado).toBeLessThan(25);
    expect(s.confianza).toBe("alta");
    expect(s.porque[0]).toBe("La temporada pasada se vendieron 20");
  });

  it("si crece todo el negocio, como en diciembre, ninguno está en alza; el que crece más que el resto, sí", () => {
    const parejos = Array.from({ length: 6 }, (_, i) => art({ id: `p${i}`, vend_90: 28, vend_14: 12 })); // de 2,9 por quincena a 12
    const s = predecir(datos([...parejos, art({ id: "viral", vend_90: 52, vend_14: 36 })]));
    expect(s.get("p0")!.alza).toBe(1);
    expect(s.get("viral")!.alza).toBeGreaterThan(1);
  });

  it("sin la temporada pasada, usa el ritmo de ahora por el impulso y avisa que es menos seguro", () => {
    const s = uno({ vend_90: 9 }, { primera_venta: "2027-08-01" });
    expect(s.esperado).toBeCloseTo((9 / 90) * 43 * 2.5, 0);
    expect(s.confianza).toBe("media");
    expect(s.porque.join()).toContain("×2,5 sobre un día común");
  });

  it("a uno sin ventas lo estima por su categoría, con confianza baja", () => {
    const r = predecir(datos([art({ id: "a" }), art({ id: "b", vend_90: 30 }), art({ id: "c", vend_90: 30 })], { primera_venta: "2027-08-01" }));
    expect(r.get("a")!.confianza).toBe("baja");
    expect(r.get("a")!.esperado).toBeGreaterThan(0);
    expect(r.get("a")!.esperado).toBeLessThan(r.get("b")!.esperado / 2);
  });

  it("una moda suma, pero con tope", () => {
    const normal = uno({ vend_90: 12, vend_14: 2 });
    const moda = uno({ vend_90: 30, vend_14: 25, vistas_14: 80, vistas_70: 90, moda: "capibara", cartitas: 9 });
    expect(normal.alza).toBe(1);
    expect(moda.alza).toBe(MAX_ALZA);
    expect(moda.porque.join()).toContain("Está de moda: «capibara»");
  });

  it("si se frenó, baja", () => {
    const s = uno({ vend_90: 60, vend_14: 1 });
    expect(s.alza).toBeLessThan(0.75);
    expect(s.porque.join()).toContain("Se frenó");
  });

  it("aprende de lo que se erró la vez anterior, con límite", () => {
    const base = uno({ vend_temporada: 20 }).esperado;
    expect(uno({ vend_temporada: 20 }, { correccion: { 1: { esperado: 100, vendido: 130 } } }).esperado).toBeGreaterThan(base * 1.2);
    expect(uno({ vend_temporada: 20 }, { correccion: { 1: { esperado: 100, vendido: 0 } } }).esperado).toBeCloseTo(base * 0.6, 1);
  });

  it("resta lo que hay y lo que ya se pidió, y respeta de a cuántos viene", () => {
    const s = { esperado: 10, margen: 2.5 };
    expect(cuantoPedir(art(), s, 0)).toBe(13);
    expect(cuantoPedir(art(), s, null)).toBe(13);
    expect(cuantoPedir(art({ en_camino: 6 }), s, 3)).toBe(4);
    // de a tantos: para abajo si igual cubre lo que se espera vender, y si no para arriba
    expect(cuantoPedir(art({ viene_de_a: 12 }), { esperado: 12, margen: 2.8 }, 0)).toBe(12);
    expect(cuantoPedir(art({ viene_de_a: 12 }), { esperado: 14, margen: 3 }, 0)).toBe(24);
    expect(cuantoPedir(art({ viene_de_a: 12 }), { esperado: 2, margen: 1.1 }, 0)).toBe(12);
    expect(cuantoPedir(art({ viene_de_a: 12 }), s, 13)).toBe(0);
    expect(cuantoPedir(art(), { esperado: 0.4, margen: 0.5 }, 0)).toBe(0);
  });

  it("dice en qué momento está cada temporada", () => {
    expect(momento(clases, "2027-12-31")).toEqual({ estado: "falta", texto: "Empezar a pedir el 3/1 (en 3 días)" });
    expect(momento(clases, "2028-01-10").estado).toBe("pedir");
    expect(momento(clases, "2028-01-25")).toEqual({ estado: "apurar", texto: "Pedir ya: hasta el 28/1" });
    expect(momento(clases, "2028-01-30").texto).toBe("Se vende desde el 1/2");
    expect(momento(clases, "2028-02-10").estado).toBe("en_curso");
    expect(momento(clases, "2028-04-10").estado).toBe("termino");
  });

  // Un negocio inventado: 300 artículos con una venta «verdadera» distinta cada uno. Se simula la temporada pasada y la que viene.
  it("en un negocio simulado, el total da cerca y lo pedido alcanza en la mayoría", () => {
    let semilla = 7;
    const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
    const poisson = (l: number) => { let k = 0, p = 1; const tope = Math.exp(-l); do { k++; p *= azar(); } while (p > tope); return k - 1; };
    const verdad = Array.from({ length: 300 }, () => 0.5 + 14 * azar() ** 3); // muchos que venden poco y pocos que venden mucho
    const r = predecir(datos(verdad.map((v, i) => art({ id: `${i}`, vend_temporada: poisson(v), vend_90: poisson(v * 0.8) }))));
    const real = verdad.map((v) => poisson(v));
    const esperado = verdad.map((_, i) => r.get(`${i}`)!.esperado);
    const suma = (l: number[]) => l.reduce((a, b) => a + b, 0);
    expect(Math.abs(suma(esperado) / suma(real) - 1)).toBeLessThan(0.15);
    const alcanzo = real.filter((n, i) => cuantoPedir(art(), r.get(`${i}`)!, 0) >= n).length / real.length;
    expect(alcanzo).toBeGreaterThan(0.7);
    // y adivina mejor que pedirle lo mismo a todos
    const error = (l: number[]) => suma(l.map((e, i) => Math.abs(e - real[i]!)));
    expect(error(esperado)).toBeLessThan(error(verdad.map(() => suma(real) / real.length)) * 0.75);
  });
});
