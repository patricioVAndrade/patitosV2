import { expect, test, type Page } from "@playwright/test";

// Mostrador: consultar precio escaneando (como un lector USB, que «escribe» y da Enter), cobrar con
// formas de pago y cuotas, ventas de hoy (con anular) y formas de pago editables.
// Usa el «Auto de prueba e2e» con su código de barras, que crea flujo-completo.spec.ts.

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
async function escanear(page: Page, codigo: string) {
  await page.getByRole("heading", { name: "Mostrador" }).click();
  await page.keyboard.type(codigo, { delay: 5 });
  await page.keyboard.press("Enter");
}

const pesos = (texto: string | null) => Number((texto ?? "").replace(/[^\d,]/g, "").replace(",", "."));

test.describe.configure({ mode: "serial" });

test.describe("Mostrador", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("consultar precio, código no cargado, cobrar y anular", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.getByTestId("ir-mostrador").click();
    await expect(page).toHaveURL(/\/panel\/mostrador$/);
    await page.evaluate(() => localStorage.removeItem("patitos.mostrador.cuenta"));
    await page.reload();

    // escanear en reposo: precio real en grande, con las cuotas
    await escanear(page, CODIGO);
    const ficha = page.getByTestId("ficha-precio");
    await expect(ficha).toContainText(/auto de prueba e2e/i);
    const precio = pesos(await ficha.getByTestId("precio").textContent());
    expect(precio).toBeGreaterThan(0);
    await expect(ficha.getByTestId("cuotas")).toContainText("3 ×");
    await expect(page.getByTestId("modo")).toHaveText("Consultando precios");

    // un código que no está cargado queda anotado
    await escanear(page, "7790000099999");
    await expect(page.getByTestId("no-encontrado")).toContainText("7790000099999");
    await expect(page.getByTestId("codigos-faltan")).toContainText("7790000099999");

    // cobrar: «Cobrar este», el mismo otra vez suma 1, y un «Varios»
    await escanear(page, CODIGO);
    await page.getByRole("button", { name: "Cobrar este" }).click();
    await expect(page.getByTestId("modo")).toHaveText(/^Cobrando/);
    await escanear(page, CODIGO);
    await expect(page.getByTestId("cuenta").getByLabel("Cantidad")).toHaveText("2");
    // un artículo sin código, buscado por nombre, se suma con su precio
    await page.getByLabel("Buscar por nombre").fill("auto de prueba");
    await page.getByTestId("por-nombre").getByRole("button", { name: /AUTO DE PRUEBA E2E · PB-/ }).first().click();
    await expect(page.getByTestId("cuenta").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("cuenta").getByLabel("Cantidad")).toHaveText("3");
    await page.getByRole("button", { name: "Uno menos de AUTO DE PRUEBA E2E", exact: true }).click();
    await page.getByRole("button", { name: "+ Varios (sin código)" }).click();
    await page.getByLabel("Monto").fill("1000");
    await page.getByRole("button", { name: "Sumar", exact: true }).click();
    const total = precio * 2 + 1000;
    expect(pesos(await page.getByTestId("total").textContent())).toBe(total);

    // se mantiene si se recarga la página
    await page.reload();
    expect(pesos(await page.getByTestId("total").textContent())).toBe(total);

    await page.getByRole("radio", { name: /Crédito 3 cuotas/ }).click();
    const conRecargo = Math.round(total * 1.15); // en pantalla, a pesos enteros
    const cobrar = page.getByRole("button", { name: /^Cobrado/ });
    expect(pesos(await cobrar.textContent())).toBe(conRecargo);
    await cobrar.click();
    await expect(page.getByText(/Venta guardada/)).toBeVisible();
    await expect(page.getByTestId("modo")).toHaveText("Consultando precios");

    // ventas de hoy: con el total por forma de pago; anular
    await page.getByRole("link", { name: "Ver ventas de hoy" }).click();
    await expect(page.getByTestId("resumen-ventas")).toContainText("Crédito 3 cuotas");
    const venta = page.getByTestId("lista-ventas").locator("> li").first();
    await expect(venta).toContainText(/auto de prueba e2e/i);
    expect(pesos(await venta.locator("summary > span").last().textContent())).toBe(conRecargo);
    await venta.locator("summary").click();
    page.once("dialog", (d) => d.accept());
    await venta.getByRole("button", { name: "Anular esta venta" }).click();
    await expect(page.getByTestId("lista-ventas").locator("> li").first()).toContainText("ANULADA");
  });

  test("formas de pago: el admin cambia el recargo y el mostrador lo usa", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/formas-pago`);
    const credito1 = page.getByTestId("formas-pago").locator("> li").filter({ has: page.locator('input[value="Crédito 1 cuota"]') });
    await credito1.getByLabel("Recargo %").fill("6");
    await credito1.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/guardado/)).toBeVisible();

    await page.goto(`${PANEL}/panel/mostrador`);
    await escanear(page, CODIGO);
    const precio = pesos(await page.getByTestId("precio").textContent());
    await expect(page.getByTestId("cuotas")).toContainText(new Intl.NumberFormat("es-AR").format(Math.round(precio * 1.06)));

    // vuelve como estaba
    await page.goto(`${PANEL}/panel/formas-pago`);
    await credito1.getByLabel("Recargo %").fill("5");
    await credito1.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/guardado/)).toBeVisible();
  });
});
