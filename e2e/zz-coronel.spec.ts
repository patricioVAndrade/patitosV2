import { expect, test, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";

// Factura de Coronel con la web del proveedor: el panel busca cada código en el servicio de
// Coronel (acá simulado, con datos inventados) y trae costo de lista, códigos de barras de cada
// modelo, modelos y fotos. Lo que no aparece por código se busca por nombre.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;
const n = String(Date.now()).slice(-6);
const b = (sufijo: string) => `779${n}${sufijo}`.slice(0, 13);

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

/** El servicio de Coronel, simulado: un artículo con 2 modelos, otro que no aparece por código y su parecido por nombre. */
async function coronelFalso(route: Route) {
  const u = route.request().url();
  const cors = { "Access-Control-Allow-Origin": "*" };
  const fila = (x: Record<string, unknown>) => ({ art_codtex: "JAC", art_codnum: `9${n}`, adi_codigo: "", adi_descri: "", art_fabdescri: `MARCA PRUEBA ${n}`, precio: 4466, precioInicial: "6380.0000", ...x });
  let articulos: unknown[] = [];
  if (u.includes(`/artic2/JAC/9${n}/`)) {
    articulos = [
      fila({ art_descri: `PERFUME DE PRUEBA ${n} 65CC`, adi_codigo: "BEL", adi_descri: "BELLA", art_codbarra: b("01"), fotoArticulo: "https://imgcoronel.dyndns.org:70/f\\a.JPG" }),
      fila({ art_descri: `PERFUME DE PRUEBA ${n} 65CC`, adi_codigo: "RAPU", adi_descri: "RAPUNZEL", art_codbarra: b("02"), fotoArticulo: "https://imgcoronel.dyndns.org:70/f\\b.JPG" }),
    ];
  } else if (u.includes("/articulos2?")) {
    articulos = [fila({ art_codtex: "COLO", art_codnum: `8${n}`, art_descri: `SET DE PRUEBA ${n} EN CAJA`, art_codbarra: b("03"), precioInicial: "5398.0000", fotoArticulo: "https://imgcoronel.dyndns.org:70/f\\c.JPG" })];
  }
  await route.fulfill({ json: { total: articulos.length, articulos }, headers: cors });
}

test.describe("Factura de Coronel con la web del proveedor", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("trae costo de lista, códigos de barras de cada modelo, modelos y fotos", async ({ page }) => {
    await page.route("https://190.123.89.13:8090/**", coronelFalso);
    await page.route("**/panel/proveedor/foto**", (r) => r.fulfill({ body: readFileSync(FOTO), contentType: "image/jpeg" }));
    await page.route("**/panel/factura/leer", (r) => r.fulfill({
      json: { hojas: [{
        proveedor: "Coronel Mayorista", numero: `0005-${n}`,
        renglones: [
          { codigo: `JAC 9${n}`, descripcion: `PERFUME DE PRUEBA ${n} 65CC`, adicional: "BELLA", cantidad: 2, precio_unitario: 4466, total: 8932, codigo_barras: null },
          { codigo: `COLO 7${n}`, descripcion: `SET DE PRUEBA ${n} EN CAJA`, cantidad: 1, precio_unitario: 5398, total: 5398, codigo_barras: "7790000000001" }, // mal leído
        ],
        total_factura: 14330,
      }] },
    }));

    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("fotos-factura").setInputFiles(FOTO);
    const paso = page.getByTestId("factura-proveedor");
    await paso.getByLabel("Proveedor").selectOption("Coronel");
    await paso.getByRole("button", { name: "Seguir" }).click();

    // un código de barras mal leído de la foto no se guarda (y se avisa)
    await expect(page.getByTestId("barras-dudosos")).toContainText(`SET DE PRUEBA ${n} EN CAJA: se leyó 7790000000001`);

    // busca solo en la web de Coronel
    await expect(page.getByTestId("coronel-resumen")).toContainText("se encontraron 1 de 2");
    const nuevos = page.getByTestId("factura-nuevos").locator("> li");
    const perfume = nuevos.filter({ hasText: `PERFUME DE PRUEBA ${n}` });
    await expect(perfume.getByTestId("coronel-info")).toContainText("lista $ 6.380");
    await expect(perfume.getByTestId("coronel-info")).toContainText("2 códigos de barras");
    await expect(perfume.getByTestId("coronel-info")).toContainText("modelos: BELLA, RAPUNZEL");

    // el que no aparece por código: buscar por nombre y elegirlo
    const set = nuevos.filter({ hasText: `SET DE PRUEBA ${n}` });
    await expect(set.getByTestId("coronel-info")).toContainText("No se encontró en Coronel");
    await set.getByRole("button", { name: "Buscar por nombre" }).click();
    await set.getByTestId("coronel-opciones").getByRole("button", { name: /Es este/ }).click();
    await expect(set.getByTestId("coronel-info")).toContainText(`elegido: COLO8${n}`);

    // la marca de Coronel no la tenemos: se ofrece crearla (una sola vez para los dos artículos)
    const marcas = page.getByTestId("coronel-marcas");
    await expect(marcas).toContainText(`MARCA PRUEBA ${n} (2 artículos)`);
    // no está en el nombre del artículo: de entrada, sin marca; se elige crearla
    await expect(marcas.getByLabel(`Marca MARCA PRUEBA ${n}`)).toHaveValue("");
    await marcas.getByLabel(`Marca MARCA PRUEBA ${n}`).selectOption("crear");
    await expect(perfume).toContainText(`MARCA PRUEBA ${n} (nueva)`);

    await page.getByRole("button", { name: /^Cargar: 2 nuevos/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    const listo = page.getByTestId("factura-lista");
    await expect(listo).toContainText("De Coronel: se encontraron 2, se guardaron 3 códigos de barras y 3 fotos", { timeout: 30_000 });
    await expect(listo).toContainText(`Se puso la marca a 2 artículos (marcas nuevas: MARCA PRUEBA ${n})`);

    // el perfume: costo de lista (sin la oferta), venta sugerida ×2, foto y modelos
    await listo.getByRole("link", { name: new RegExp(`PERFUME DE PRUEBA ${n}`) }).click();
    await expect(page.getByLabel("Precio Costo (no se publica)")).toHaveValue("6380");
    await expect(page.getByLabel("Precio Venta")).toHaveValue("12800");
    await expect(page.getByRole("button", { name: /Ver la foto/ })).toHaveCount(2);
    // las fotos de Coronel se ofrecen para copiar y pegar (el servidor de Coronel no deja bajarlas solas)
    await page.getByRole("button", { name: /Ver las fotos de Coronel \(2\)/ }).click();
    await expect(page.getByTestId("fotos-coronel")).toContainText(`Fotos de Coronel (JAC9${n})`);
    // pegar una foto copiada (Ctrl+V) la agrega como cualquier otra
    await page.evaluate((b64) => {
      const dt = new DataTransfer();
      dt.items.add(new File([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], "copiada.jpg", { type: "image/jpeg" }));
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt }));
    }, readFileSync(FOTO).toString("base64"));
    await expect(page.getByRole("button", { name: /Ver la foto/ })).toHaveCount(3);
    await expect(page.getByLabel("Marca")).toHaveValue(new RegExp(`MARCA PRUEBA ${n}`, "i"));

    // Consultar precio lo encuentra por el código de barras de un modelo
    await page.goto(enPanel("/panel/consultar"));
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.getByLabel("Código").fill(b("02"));
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page.getByTestId("ficha-precio")).toContainText(`PERFUME DE PRUEBA ${n}`);
  });
});
