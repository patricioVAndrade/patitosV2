import { expect, test, type Page } from "@playwright/test";

// Guardados: apartar artículos para un cliente desde el panel y desde Cobrar, aviso al consultar,
// cobrar y entregar, pagar y retirar después, cancelar y volver atrás.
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
const tarjeta = (page: Page, nombre: string) => page.getByTestId("guardado").filter({ has: page.getByRole("heading", { name: nombre, exact: true }) });
const seguir = (page: Page) => page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();

test.describe.configure({ mode: "serial" });

test.describe("Guardados para clientes", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("guardar, avisar al consultar, cobrar y entregar", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/guardados`);
    await page.evaluate(() => localStorage.removeItem("patitos.mostrador.cuenta"));
    await page.getByRole("button", { name: "+ Guardar artículos" }).click();
    const form = page.getByTestId("form-guardado");
    await expect(form.getByRole("button", { name: "Agregá un artículo" })).toBeDisabled();

    // con el lector, dos veces el mismo; y algo sin código
    for (const n of ["1", "2"]) {
      await form.getByLabel("Código", { exact: true }).fill(CODIGO);
      await form.getByLabel("Código", { exact: true }).press("Enter");
      await expect(form.getByTestId("items-guardado").getByLabel("Cantidad")).toHaveText(n);
    }
    await form.getByRole("button", { name: "+ Algo sin código" }).click();
    await form.getByLabel("Qué es").fill("Moño de regalo");
    await form.getByLabel("Precio", { exact: true }).fill("500");
    await form.getByRole("button", { name: "Agregar", exact: true }).click();
    await form.getByLabel("Nombre", { exact: true }).fill("Clienta Prueba");
    await form.getByLabel(/^Teléfono/).fill("3582 400000");
    await form.getByRole("button", { name: "Mañana" }).click();
    await form.getByRole("button", { name: "Guardar", exact: true }).click();

    const t = tarjeta(page, "Clienta Prueba");
    await expect(t).toContainText(/2 × auto de prueba e2e/i);
    await expect(t).toContainText("Moño de regalo");
    await expect(t).toContainText("Paga al retirar");
    await expect(t.getByRole("link", { name: "Avisar por WhatsApp" })).toHaveAttribute("href", /wa\.me\/5493582400000/);

    // Inicio y Consultar avisan; Consultar no dice para quién
    await page.goto(`${PANEL}/panel`);
    await expect(page.getByTestId("aviso-guardados")).toContainText("1 guardado para un cliente");
    await page.goto(`${PANEL}/panel/consultar`);
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.getByLabel("Código", { exact: true }).fill(CODIGO);
    await page.getByRole("button", { name: "Ver", exact: true }).click();
    await expect(page.getByTestId("aviso-guardado")).toContainText("Hay 2 guardados");
    await expect(page.getByTestId("ficha-precio")).not.toContainText("Clienta");

    // cobrar y entregar: pasa a la cuenta y al cobrar queda entregado
    await page.goto(`${PANEL}/panel/guardados`);
    await t.getByRole("button", { name: "Cobrar y entregar" }).click();
    await expect(page).toHaveURL(/\/panel\/cobrar$/);
    await expect(page.getByTestId("cuenta")).toContainText("Moño de regalo");
    await expect(page.getByTestId("guardado-en-cuenta")).toContainText("queda entregado");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await page.getByRole("radio", { name: /Efectivo/ }).click();
    await page.getByRole("button", { name: /^Cobrado/ }).click();
    await expect(page.getByText(/Venta guardada/)).toBeVisible();
    await page.goto(`${PANEL}/panel/guardados`);
    await expect(page.getByText("No hay nada guardado para clientes.")).toBeVisible();
    await page.getByRole("button", { name: "Entregados y cancelados" }).click();
    await expect(t).toContainText("Entregado");
    await expect(t).toContainText("Ya está pago");

    // la venta se anula para no ensuciar las demás pruebas
    await page.goto(`${PANEL}/panel/ventas`);
    const venta = page.getByTestId("lista-ventas").locator("> li").first();
    await venta.locator("summary").click();
    await venta.getByRole("button", { name: "Anular esta venta" }).click();
    await seguir(page);
    await expect(venta).toContainText("ANULADA");
  });

  test("desde Cobrar, pagar y retirar después, cancelar y volver atrás", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/cobrar`);
    await page.evaluate(() => localStorage.removeItem("patitos.mostrador.cuenta"));
    await page.reload();
    await page.getByLabel("Código", { exact: true }).fill(CODIGO);
    await page.getByLabel("Código", { exact: true }).press("Enter");
    await page.getByRole("link", { name: "Guardar para un cliente" }).click();
    await expect(page.getByTestId("items-guardado")).toContainText(/auto de prueba e2e/i);
    await page.getByLabel("Nombre", { exact: true }).fill("Cliente Cuenta");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    const t = tarjeta(page, "Cliente Cuenta");
    await expect(t).toBeVisible();

    // la cuenta quedó vacía; si se saca algo de lo guardado, no se cierra
    await t.getByRole("button", { name: "Cobrar, retira después" }).click();
    await expect(page.getByTestId("modo")).toHaveText("1 artículo");
    await expect(page.getByTestId("guardado-en-cuenta")).toContainText("lo retira después");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await page.getByRole("radio", { name: /Efectivo/ }).click();
    await page.getByRole("button", { name: /^Cobrado/ }).click();
    await expect(page.getByText(/Venta guardada/)).toBeVisible();

    await page.goto(`${PANEL}/panel/guardados`);
    await expect(t).toContainText("Ya está pago");
    await t.getByRole("button", { name: "Cancelar guardado" }).click();
    await expect(page.getByRole("alertdialog")).toContainText("devolverle la plata");
    await seguir(page);
    await expect(page.getByText("No hay nada guardado para clientes.")).toBeVisible();
    await page.getByRole("button", { name: "Entregados y cancelados" }).click();
    await t.getByRole("button", { name: "Volver a guardar" }).click();
    await page.getByRole("button", { name: "Para retirar" }).click();
    await t.getByRole("button", { name: "Entregar", exact: true }).click();
    await expect(page.getByText("No hay nada guardado para clientes.")).toBeVisible();

    await page.goto(`${PANEL}/panel/ventas`);
    const venta = page.getByTestId("lista-ventas").locator("> li").first();
    await venta.locator("summary").click();
    await venta.getByRole("button", { name: "Anular esta venta" }).click();
    await seguir(page);
    await expect(venta).toContainText("ANULADA");
  });
});
