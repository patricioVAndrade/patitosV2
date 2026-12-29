import { expect, test, type Page } from "@playwright/test";

// Precios para la góndola: elegir, cambiar la medida, bajar el PDF y avisar cuando cambia un precio.
const PANEL = process.env.E2E_ADMIN_URL ?? "";

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

test.describe("Precios para la góndola", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("arma los carteles, baja el PDF y avisa si después cambia el precio", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/gondola`);
    const lista = page.getByTestId("lista-gondola");
    await expect(lista).toContainText("Escaneá los artículos");

    await page.getByLabel("Código", { exact: true }).fill("PB-000003");
    await page.keyboard.press("Enter");
    await expect(lista.locator("li")).toHaveCount(1);
    // el mismo otra vez no se duplica
    await page.getByLabel("Código", { exact: true }).fill("PB-000003");
    await page.keyboard.press("Enter");
    await expect(page.getByText(/ya está en la lista/)).toBeVisible();
    await expect(lista.locator("li")).toHaveCount(1);

    await page.getByLabel("Texto del cartel de PB-000003").fill("Pelota Kanto N°5");
    await page.getByRole("radio", { name: /A medida/ }).click();
    await page.getByLabel("Ancho (mm)").fill("70");
    await page.getByLabel("Alto (mm)").fill("35");
    await page.getByLabel("Alto (mm)").blur();
    await expect(page.getByTestId("vista-previa")).toContainText("Pelota Kanto N°5");
    await expect(page.getByTestId("resumen-gondola")).toContainText("1 cartel · 1 hoja A4 (20 por hoja)");

    const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar PDF para imprimir" }).click()]);
    expect(pdf.suggestedFilename()).toMatch(/^precios gondola .*\.pdf$/);

    // se imprimió con otro precio: al volver, avisa y lo suma a la lista
    await page.reload();
    await expect(lista).toContainText("PB-000003");
    await expect(page.getByTestId("precios-cambiados")).toHaveCount(0);
    await page.evaluate(() => {
      const k = "patitos.gondola.impresos", i = JSON.parse(localStorage.getItem(k)!);
      for (const id of Object.keys(i)) i[id].precio += 100;
      localStorage.setItem(k, JSON.stringify(i));
      localStorage.removeItem("patitos.gondola");
    });
    await page.reload();
    await expect(page.getByTestId("precios-cambiados")).toContainText("Cambió el precio de 1 artículo");
    await page.getByRole("button", { name: "Agregar a la lista" }).click();
    await expect(lista).toContainText("PB-000003");
  });

  test("desde Artículos: elegir varios y mandarlos", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/articulos`);
    const l = page.getByTestId("lista-articulos");
    await l.locator('input[type="checkbox"]').nth(0).check();
    await l.locator('input[type="checkbox"]').nth(1).check();
    await page.getByTestId("barra-lote").getByRole("button", { name: "Carteles de precio" }).click();
    await expect(page).toHaveURL(/\/panel\/gondola/);
    await expect(page.getByTestId("lista-gondola").locator("li")).toHaveCount(2);
  });
});
