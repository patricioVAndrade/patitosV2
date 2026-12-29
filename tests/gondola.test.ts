import { describe, expect, test } from "vitest";
import { MEDIDAS, armarHoja, cambioPrecio, cartelesPorHoja, componer, medidaValida, pdfGondola, textoImprimible, type Medir } from "@/lib/gondola";

const medir: Medir = (t, tam, negrita) => t.length * tam * (negrita ? 0.6 : 0.52);
const op = { pb: true, fecha: "29/12/26" };
const c = { sku: "PB-000123", nombre: "Pelota de prueba", precio: 12500, antes: null };

describe("precios para la góndola", () => {
  test("los carteles entran en la A4 con margen, en la posición que rinde más", () => {
    for (const m of [...Object.values(MEDIDAS), { ancho: 35, alto: 18 }, { ancho: 200, alto: 200 }, { ancho: 200, alto: 18 }]) {
      const h = armarHoja(m);
      expect(cartelesPorHoja(h)).toBeGreaterThan(0);
      expect(h.mx).toBeGreaterThanOrEqual(4.99);
      expect(h.my).toBeGreaterThanOrEqual(4.99);
    }
    expect(Object.values(MEDIDAS).map((m) => cartelesPorHoja(armarHoja(m)))).toEqual([27, 15, 10]);
  });

  test("la medida a mano queda entre límites", () => {
    expect(medidaValida({ ancho: 1000, alto: 0 })).toEqual({ ancho: 200, alto: 18 });
    expect(medidaValida({ ancho: 77.77, alto: 38 })).toEqual({ ancho: 77.8, alto: 38 });
  });

  test("nada se sale del cartel ni se pisa, con nombres largos, ofertas y precios grandes", () => {
    const largo = "Muñeca con set de buceo en caja 16x32cm con accesorios y muchísimas cosas más que no entran de ninguna manera en el cartel";
    for (const m of [...Object.values(MEDIDAS), { ancho: 35, alto: 18 }, { ancho: 200, alto: 18 }, { ancho: 50, alto: 150 }])
      for (const nombre of ["Pelota", largo, "X".repeat(120)])
        for (const [precio, antes] of [[900, null], [1234567, null], [98000, 120000]] as const) {
          const { textos } = componer({ ...c, nombre, precio, antes }, m, op, medir);
          for (const t of textos) {
            const w = medir(t.texto, t.tam, t.negrita);
            const x = t.lado === "izq" ? t.x : t.lado === "der" ? t.x - w : t.x - w / 2;
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x + w).toBeLessThanOrEqual(m.ancho + 0.01);
            expect(t.y).toBeLessThanOrEqual(m.alto);
          }
          const grande = textos.at(-1)!;
          expect(grande.tam).toBeGreaterThan(3);
          const renglones = textos.filter((t) => t.lado === "centro");
          expect(grande.y - grande.tam * 0.72).toBeGreaterThan(renglones.at(-1)!.y);
        }
  });

  test("la oferta muestra el precio de antes tachado; si no bajó, no", () => {
    const textos = (antes: number | null) => componer({ ...c, antes }, MEDIDAS.mediano, op, medir).textos;
    expect(textos(15000).find((t) => t.tachado)?.texto).toBe("Antes $15.000");
    expect(textos(12500).some((t) => t.tachado)).toBe(false);
  });

  test("cambia las letras que el PDF no tiene", () => {
    expect(textoImprimible("Muñeca 11″ – “Ñandú” 🎁")).toBe('Muñeca 11" - "Ñandú"');
  });

  test("avisa solo si cambió el precio o la oferta", () => {
    expect(cambioPrecio({ precio: 100, antes: null }, { precio: 100, antes: null })).toBe(false);
    expect(cambioPrecio({ precio: 100, antes: null }, { precio: 120, antes: null })).toBe(true);
    expect(cambioPrecio({ precio: 100, antes: 150 }, { precio: 100, antes: null })).toBe(true);
    expect(cambioPrecio({ precio: 100, antes: null }, { precio: null, antes: null })).toBe(false);
  });

  test("arma el PDF con las hojas justas", async () => {
    const texto = await (await pdfGondola(Array(16).fill(c), MEDIDAS.mediano, op)).text();
    expect(texto.startsWith("%PDF")).toBe(true);
    expect(texto.match(/\/Type \/Page\b/g)).toHaveLength(2);
  });
});
