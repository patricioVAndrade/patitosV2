import { expect, test, type Page } from "@playwright/test";
import { digitoEan13 } from "../src/lib/ean13";
import { codigoInterno } from "../src/lib/etiquetasLista";

// Etiquetas con código: un artículo sin código de barras recibe uno interno (20…), se baja el PDF
// y después Consultar precio lo encuentra por ese código.

const PANEL = process.env.E2E_ADMIN_URL ?? "";

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

test.describe("Etiquetas con código", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("crea el código interno, baja el PDF y Consultar lo reconoce", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/etiquetas`);
    await page.evaluate(() => localStorage.removeItem("patitos.etiquetas"));
    await page.reload();
    await expect(page.getByTestId("lista-etiquetas")).toContainText("Escaneá, buscá por nombre");

    // un artículo sin código de barras (lo crea la carga masiva de flujo-completo)
    await page.getByLabel("Buscar por nombre").fill("peluche masivo uno");
    await page.getByRole("button", { name: /PELUCHE MASIVO UNO/i }).first().click();
    const lista = page.getByTestId("lista-etiquetas");
    await expect(lista).toContainText("(se crea al descargar)");
    const sku = (await lista.textContent())!.match(/PB-\d+/)![0];
    const codigo = codigoInterno(sku, digitoEan13);

    await page.getByRole("button", { name: /Una etiqueta más de/ }).first().click();
    await page.getByRole("radio", { name: /Grande/ }).click();
    await expect(page.getByTestId("resumen-etiquetas")).toContainText("2 etiquetas · 1 hoja A4 + la lista · se crean 1 código");

    const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Descargar PDF para imprimir" }).click()]);
    expect(pdf.suggestedFilename()).toMatch(/^etiquetas grande .*\.pdf$/);
    await expect(page.getByText(/Se guardó 1 código nuevo/)).toBeVisible();
    await expect(lista).toContainText("(interno)");

    // la lista queda guardada en el equipo
    await page.reload();
    await expect(page.getByTestId("lista-etiquetas")).toContainText(sku);

    // con la lista vacía (u otro equipo), aparece entre los que ya tienen código y sale el mismo
    await page.evaluate(() => localStorage.removeItem("patitos.etiquetas"));
    await page.reload();
    const propios = page.getByTestId("con-codigo-propio");
    await expect(propios).toContainText(codigo);
    await expect(page.getByTestId("lista-etiquetas")).not.toContainText(sku);
    await propios.getByLabel("Filtrar los que ya tienen código").fill("peluche masivo uno");
    await expect(propios.locator("li")).toHaveCount(1);
    await propios.getByRole("button", { name: /Agregar etiqueta de/ }).click();
    await expect(page.getByTestId("lista-etiquetas")).toContainText("(interno)");
    await expect(page.getByTestId("resumen-etiquetas")).not.toContainText("se crea");
    if (process.env.CAPTURAS) {
      await propios.getByLabel("Filtrar los que ya tienen código").fill("");
      await propios.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 80));
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${process.env.CAPTURAS}/4-etiquetas.png` });
    }

    // Consultar precio lo encuentra por el código nuevo
    await page.goto(`${PANEL}/panel/consultar`);
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.getByLabel("Código").fill(codigo);
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page.getByTestId("ficha-precio")).toContainText(/PELUCHE MASIVO UNO/i);
  });

  test("desde Artículos: elegir varios y mandarlos a etiquetas", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/articulos?f=sinbarras`);
    const l = page.getByTestId("lista-articulos");
    await l.locator('input[type="checkbox"]').nth(0).check();
    await page.getByTestId("barra-lote").getByRole("button", { name: "Etiquetas" }).click();
    await expect(page).toHaveURL(/\/panel\/etiquetas/);
    await expect(page.getByTestId("lista-etiquetas").locator("li").first()).toBeVisible();
  });
});
