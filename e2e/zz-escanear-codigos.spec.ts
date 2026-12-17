import { expect, test, type Page } from "@playwright/test";

// Escanear los códigos que faltan: guarda el código en el artículo que se muestra y pasa al siguiente.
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

test.describe("Escanear códigos que faltan", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("guarda el código, pasa al siguiente y no repite códigos", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/escanear-codigos"));
    const actual = page.getByTestId("escanear-actual");
    await expect(actual).toBeVisible();
    const primero = await actual.locator("p.font-semibold").textContent();
    const lector = page.getByLabel("Código de barras");

    // uno que no cierra el verificador no se guarda
    await lector.fill("4006381333932");
    await lector.press("Enter");
    await expect(page.getByText(/no cierra el último número/)).toBeVisible();
    await expect(actual.locator("p.font-semibold")).toHaveText(primero!);

    // uno bueno se guarda y aparece el siguiente
    await lector.fill("4006381333931");
    await lector.press("Enter");
    await expect(page.getByText(/4006381333931 guardado en PB-/)).toBeVisible();
    await expect(actual.locator("p.font-semibold")).not.toHaveText(primero!);

    // el mismo código en otro artículo: avisa de quién es y no lo guarda
    await lector.fill("4006381333931");
    await lector.press("Enter");
    await expect(page.getByText(/Ese código ya es de PB-/)).toBeVisible();
  });
});
