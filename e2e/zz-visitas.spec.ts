import { expect, test, type Page } from "@playwright/test";

// Visitas a la web: alguien entra a la página y el panel lo muestra «ahora», con lo que mira.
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

test.describe("Visitas a la web", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("un visitante busca en la web y el panel lo ve ahora", async ({ page, browser }) => {
    const visitante = await browser.newPage();
    const avisos = visitante.waitForRequest((r) => r.url().includes("/rpc/latido"));
    await visitante.goto("/?q=auto");
    await avisos;
    await visitante.waitForTimeout(500);

    await entrarComoAdmin(page);
    await expect(page.getByTestId("en-la-web")).toContainText(/[1-9]\d* persona/);
    await page.goto(enPanel("/panel/visitas"));
    await expect(page.getByTestId("visitas-ahora")).not.toHaveText("0");
    await expect(page.getByText("Búsqueda: «auto»").first()).toBeVisible();
    await visitante.close();
  });
});
