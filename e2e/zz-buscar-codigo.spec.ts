import { expect, test, type Page } from "@playwright/test";

// Buscar un artículo por el código del proveedor (el de la boleta) en Artículos, Consultar y Escanear códigos.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

test.describe("Buscar por código del proveedor", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("el código de la boleta encuentra el artículo aunque no esté en el nombre", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/articulos/nuevo?codigo=98431"));
    await page.getByLabel("Nombre").first().fill("Tambor buscado por código");
    await page.getByLabel(/Categoría/).first().selectOption({ label: "Juguetería" });
    await page.getByRole("button", { name: /Guardar/ }).first().click();
    await page.waitForLoadState("networkidle");

    await page.goto(enPanel("/panel/articulos"));
    await page.getByLabel("Buscar artículos").fill("98431");
    const lista = page.getByTestId("lista-articulos").getByRole("listitem");
    await expect(lista).toHaveCount(1);
    await expect(lista.first()).toContainText(/tambor buscado por código/i);
    await expect(lista.first()).toContainText("Cód. 98431");

    // un número corto no trae los que lo tienen en el medio del código
    await page.getByLabel("Buscar artículos").fill("tambor 843");
    await expect(lista).toHaveCount(0);

    await page.goto(enPanel("/panel/escanear-codigos"));
    await page.getByLabel("Buscar", { exact: true }).fill("98431");
    await expect(page.getByTestId("escanear-actual")).toContainText(/tambor buscado por código/i);
  });
});
