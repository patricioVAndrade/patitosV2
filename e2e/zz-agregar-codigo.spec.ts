import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// «DyG → Agregar por código»: un artículo viejo sin factura, por su código interno. La web de DyG está
// simulada con datos inventados.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;
const n = String(Date.now()).slice(-5);
const NUEVO = `8${n}`, NO_ESTA = `9${n}`, YA_ESTA = `7${n}`;
const NOMBRE_WEB = `TRICICLO DYG PRUEBA ${n} SISJUL999`;

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

test.describe("Agregar por código", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("busca el código en DyG, se verifica y se agrega con su foto, código y costo", async ({ page }) => {
    test.setTimeout(120_000);
    await page.route("**/panel/proveedor/dyg", (r) => {
      const c = JSON.parse(r.request().postData() ?? "{}") as { codigos?: string[] };
      const articulos = Object.fromEntries((c.codigos ?? []).map((x) => [x, x === NUEVO ? {
        codigo: NUEVO, nombre: NOMBRE_WEB, marca: null, rubro: null, precioLista: 20000, barras: [],
        fotos: [`https://dyg.ddns.net/scriptcase/tmp/sc_${NUEVO}.jpg`], modelos: [], fuente: "dyg",
      } : null]));
      return r.fulfill({ json: { articulos } });
    });
    await page.route("**/panel/proveedor/foto**", (r) => r.fulfill({ body: readFileSync(FOTO), contentType: "image/jpeg" }));
    await entrarComoAdmin(page);

    // uno que ya tenemos con ese código
    await page.goto(enPanel("/panel/articulos/nuevo"));
    await page.getByLabel("Nombre *").fill(`YA CARGADO ${n}`);
    await page.getByLabel("Agregar código").fill(YA_ESTA);
    await page.getByRole("button", { name: "Agregar", exact: true }).click();
    await expect(page.getByText(`Código ${YA_ESTA} agregado ✔`)).toBeVisible();
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();

    // el módulo de DyG, con sus pestañas
    await page.goto(enPanel("/panel/dyg"));
    await page.getByRole("link", { name: "Agregar por código" }).click();
    await expect(page.getByRole("heading", { name: "Agregar por código" })).toBeVisible();

    await page.getByLabel("Código de DyG").fill(`0${NUEVO}\n${NO_ESTA}\n${YA_ESTA}\nABC`);
    await page.getByRole("button", { name: "Buscar en DyG" }).click();
    const tarjeta = page.getByTestId("codigo-encontrado");
    await expect(tarjeta).toContainText(NOMBRE_WEB);
    await expect(tarjeta).toContainText("$ 18.000"); // 20.000 de la web menos el 10%
    const otros = page.getByTestId("codigos-sin-agregar");
    await expect(otros.locator("li").filter({ hasText: NO_ESTA })).toContainText("no está en la web de DyG");
    await expect(otros.locator("li").filter({ hasText: YA_ESTA })).toContainText(`YA CARGADO ${n}`);
    await expect(otros.locator("li").filter({ hasText: "ABC" })).toContainText("no parece un código de DyG");

    // nada se agrega hasta verificarlo
    await expect(page.getByRole("button", { name: "Elegí cuáles agregar" })).toBeDisabled();
    await tarjeta.getByLabel("Es este, agregarlo").check();
    await tarjeta.getByLabel("Nombre").fill(`TRICICLO DYG PRUEBA ${n}`);
    await page.getByRole("button", { name: "Agregar 1" }).click();
    const listo = page.getByTestId("agregados");
    await expect(listo).toContainText("Se agregó 1 artículo");
    await expect(listo).toContainText("1 foto");

    // quedó con el código de DyG (y otra búsqueda ya lo encuentra)
    await page.getByLabel("Código de DyG").fill(NUEVO);
    await page.getByRole("button", { name: "Buscar en DyG" }).click();
    await expect(page.getByTestId("codigos-sin-agregar")).toContainText(`ya lo tenés`);
    await expect(page.getByTestId("codigos-sin-agregar")).toContainText(`TRICICLO DYG PRUEBA ${n}`);

    await page.getByRole("link", { name: "Fotos", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Fotos de DyG" })).toBeVisible();
  });
});
