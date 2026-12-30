import { expect, test, type Page } from "@playwright/test";

// Al entrar a un artículo y volver, la lista sigue con lo que se había buscado y filtrado.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const n = String(Date.now()).slice(-6);
const NOMBRE = `RECORDAR AUTITO ${n}`;

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

test.describe("Recordar la búsqueda", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("la búsqueda y el filtro siguen al volver de un artículo", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/articulos/nuevo"));
    await page.getByLabel("Nombre *").fill(NOMBRE);
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();

    await page.goto(enPanel("/panel/articulos"));
    await page.getByLabel("Buscar artículos").fill(`autito ${n}`);
    await page.getByRole("button", { name: /^Filtros/ }).click();
    await page.getByRole("radiogroup", { name: "Código de barras" }).getByRole("radio", { name: "Sin" }).click();
    await page.getByRole("button", { name: "Cerrar filtros" }).click();
    await expect(page).toHaveURL(/q=autito/);
    await expect(page).toHaveURL(/f=sinbarras/);
    await page.getByRole("link", { name: new RegExp(NOMBRE) }).first().click();
    await expect(page).toHaveURL(/\/panel\/articulos\/[0-9a-f-]{36}/);

    // «atrás»
    await page.goBack();
    await expect(page.getByLabel("Buscar artículos")).toHaveValue(`autito ${n}`);
    await expect(page.getByRole("button", { name: "Sacar el filtro Sin código de barras" })).toBeVisible();
    await expect(page.getByRole("link", { name: new RegExp(NOMBRE) }).first()).toBeVisible();

    // y si se vuelve a entrar desde el menú, también
    await page.goto(enPanel("/panel"));
    await page.goto(enPanel("/panel/articulos"));
    await expect(page.getByLabel("Buscar artículos")).toHaveValue(`autito ${n}`);
    await expect(page.getByRole("button", { name: "Sacar el filtro Sin código de barras" })).toBeVisible();

    // un enlace del Inicio («?f=…») manda sobre lo recordado
    await page.goto(enPanel("/panel/articulos?f=sinfoto"));
    await expect(page.getByRole("button", { name: "Sacar el filtro Sin foto" })).toBeVisible();
    await expect(page.getByLabel("Buscar artículos")).toHaveValue("");
  });
});
