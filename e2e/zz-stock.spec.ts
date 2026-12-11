import { expect, test, type Page } from "@playwright/test";

// Control de stock: contar un estante escaneando, que Cobrar reste, que Consultar lo muestre,
// que la web cambie sola y «Para pedir». Usa el «Auto de prueba e2e» (lo crea flujo-completo.spec.ts).

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const CODIGO = "7790000000017";

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

/** Como un lector de códigos: teclea rápido y Enter, sin tocar ningún campo antes. */
async function lector(page: Page, codigo: string) {
  await page.waitForTimeout(150);
  await page.keyboard.type(codigo, { delay: 5 });
  await page.keyboard.press("Enter");
}

test.describe.configure({ mode: "serial" });

test.describe("Control de stock", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("contar un estante, vender, ver el stock y lo que hay que pedir", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/stock`);
    await page.evaluate(() => localStorage.removeItem("patitos.conteo"));
    await page.reload();
    await expect(page.getByTestId("resumen-stock")).toContainText("Contados");

    // contar: cada escaneo suma 1, con el lector y sin hacer clic
    await page.getByRole("button", { name: /Contar un estante/ }).click();
    await page.getByLabel("Qué estante es").fill("Autos");
    await page.locator("h1").click();
    for (let k = 0; k < 4; k++) {
      await lector(page, CODIGO);
      await expect(page.getByTestId("conteo-total")).toHaveText(`${k + 1} ${k ? "unidades" : "unidad"}`);
    }
    await page.getByRole("button", { name: /Uno menos de Auto de prueba e2e/i }).click();
    await expect(page.getByTestId("conteo-total")).toHaveText("3 unidades");

    // si se recarga la página, el conteo sigue
    await page.reload();
    await page.getByRole("button", { name: /Seguir el conteo \(1 artículo\)/ }).click();
    await expect(page.getByTestId("conteo-total")).toHaveText("3 unidades");

    await page.getByRole("button", { name: "Terminé el estante" }).click();
    // la primera vez dice «Se cuentan por primera vez» (si la prueba se repite, ya estaba contado)
    await expect(page.getByTestId("revisar-conteo")).toContainText(/Se cuentan por primera vez|coincide/);
    await page.getByRole("button", { name: "Guardar conteo" }).click();
    await expect(page.getByText(/Conteo guardado/)).toBeVisible();
    await expect(page.getByTestId("resumen-stock")).toContainText(/Contados: [1-9]/);

    // Consultar precio muestra cuántos hay
    await page.goto(`${PANEL}/panel/consultar`);
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.locator("h1").click();
    await lector(page, CODIGO);
    await expect(page.getByTestId("stock-ficha")).toHaveText("3 en el local");

    // vender 1 en Cobrar: quedan 2 y la web pasa a «quedan pocas»
    await page.goto(`${PANEL}/panel/cobrar`);
    await page.evaluate(() => localStorage.removeItem("patitos.mostrador.cuenta"));
    await page.reload();
    await page.locator("h1").click();
    await lector(page, CODIGO);
    await expect(page.getByTestId("modo")).toHaveText("1 artículo");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await page.getByRole("radio", { name: /Efectivo/ }).click();
    await page.getByRole("button", { name: /^Cobrado/ }).click();
    await expect(page.getByText(/Venta guardada/)).toBeVisible();

    // la ficha del artículo: 2 unidades, y la web dice «Pocas»
    await page.goto(`${PANEL}/panel/consultar`);
    await page.locator("h1").click();
    await lector(page, CODIGO);
    await expect(page.getByTestId("stock-ficha")).toHaveText("2 en el local");

    // para pedir: aparece con lo vendido
    await page.goto(`${PANEL}/panel/stock`);
    const pedir = page.getByTestId("para-pedir");
    await expect(pedir).toContainText(/Auto de prueba e2e/i);
    await expect(pedir).toContainText("hay 2");
    const [excel] = await Promise.all([page.waitForEvent("download"), pedir.getByRole("button", { name: /Descargar Excel/ }).click()]);
    expect(excel.suggestedFilename()).toMatch(/^para pedir .*\.xlsx$/);

    // desde la ficha: se ve, se corrige y se deja de contar (para no tocar otras pruebas)
    await pedir.getByRole("link", { name: /Auto de prueba e2e/i }).click();
    const bloque = page.getByTestId("stock-articulo");
    await expect(bloque.getByLabel("Unidades en el local")).toHaveValue("2");
    await expect(page.getByRole("radio", { name: "Pocas" })).toHaveAttribute("aria-checked", "true");
    await bloque.getByLabel("Unidades en el local").fill("7");
    await bloque.getByRole("button", { name: "Guardar stock" }).click();
    await expect(page.getByText(/Stock guardado: 7 unidades/)).toBeVisible();
    await expect(page.getByRole("radio", { name: "Disponible" })).toHaveAttribute("aria-checked", "true");
    page.once("dialog", (d) => d.accept());
    await bloque.getByRole("button", { name: "Dejar de contar" }).click();
    await expect(bloque.getByLabel("Unidades en el local")).toHaveValue("");
  });
});
