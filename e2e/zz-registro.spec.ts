import { expect, test, type Page } from "@playwright/test";

// Registro de eventos: los errores y lo que se confirma en el panel quedan anotados, con quién y dónde.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const n = String(Date.now()).slice(-6);

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

test.describe("Registro de eventos", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("errores y acciones del panel quedan en el registro", async ({ page }) => {
    await entrarComoAdmin(page);

    // una acción confirmada (aviso verde)
    await page.goto(enPanel("/panel/articulos/nuevo"));
    await page.getByLabel("Nombre *").fill(`REGISTRO PRUEBA ${n}`);
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();

    // un error de programa que nadie agarró
    await page.goto(enPanel("/panel/marcas"));
    await expect(page.getByRole("heading", { name: "Marcas", exact: true })).toBeVisible();
    await page.evaluate((m) => { setTimeout(() => { throw new Error(m); }); }, `falla de prueba ${n}`);
    await page.waitForTimeout(1500);

    // el Inicio avisa que hubo errores
    await page.goto(enPanel("/panel"));
    await expect(page.getByTestId("aviso-errores")).toContainText(/Hubo \d+ error/);
    await page.getByTestId("aviso-errores").click();

    const tabla = page.getByTestId("registro");
    await expect(tabla).toContainText(`falla de prueba ${n}`);
    await expect(tabla).toContainText(/Publicado ✔ PB-\d{6}/);
    const fila = tabla.locator("tr").filter({ hasText: `falla de prueba ${n}` });
    await expect(fila).toContainText("Error");
    await expect(fila).toContainText("/panel/marcas");
    await expect(fila).toContainText("Pato");

    // detalle: dispositivo, versión y el error completo
    await fila.click();
    await expect(tabla).toContainText("Dispositivo:");
    await expect(tabla).toContainText('"pila"');

    // filtros
    await page.getByRole("tab", { name: "Errores" }).click();
    await expect(tabla).not.toContainText(/Publicado ✔ PB-\d{6}/);
    await page.getByRole("tab", { name: "Todos" }).click();
    await page.getByPlaceholder("Texto, pantalla, persona…").fill(`prueba ${n}`);
    await expect(tabla).toContainText(`falla de prueba ${n}`);
    await expect(tabla).not.toContainText(/Publicado ✔ PB-\d{6}/);
  });
});
