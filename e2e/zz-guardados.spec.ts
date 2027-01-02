import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Guardados: apartar artículos para un cliente desde el panel y desde Cobrar, aviso al consultar,
// cobrar y entregar, pagar y retirar después, cancelar y volver atrás.
// Usa el «Auto de prueba e2e» con su código de barras, que crea flujo-completo.spec.ts.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const CODIGO = "7790000000017";
const FOTOS = path.resolve("e2e/.tmp/storage-guardados");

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
    await form.getByLabel("Qué es").fill("moño de regalo");
    await form.getByLabel("Precio", { exact: true }).fill("500");
    await form.getByRole("button", { name: "Agregar", exact: true }).click();
    // foto de lo guardado: se saca con el celular o se elige de la galería; se puede quitar
    await form.getByTestId("galeria-guardado").setInputFiles(["e2e/fotos/juguete1.jpg", "e2e/fotos/juguete2.jpg"]);
    await expect(form.getByTestId("fotos-elegidas").locator("img")).toHaveCount(2);
    await form.getByRole("button", { name: "Quitar la foto 2" }).click();
    await expect(form.getByTestId("fotos-elegidas").locator("img")).toHaveCount(1);
    await form.getByLabel("Nombre", { exact: true }).fill("clienta prueba");
    await form.getByLabel(/^Teléfono/).fill("3582 400000");
    await form.getByRole("button", { name: "Mañana" }).click();
    await form.getByRole("button", { name: "Guardar", exact: true }).click();

    const t = tarjeta(page, "CLIENTA PRUEBA");
    await expect(t).toContainText(/2 × auto de prueba e2e/i);
    await expect(t).toContainText("MOÑO DE REGALO");
    await expect(t).toContainText("Paga al retirar");
    await expect(t.getByTestId("fecha-precio").first()).toHaveText("Precio de hoy");
    await expect(t.getByRole("button", { name: /Pasar al precio de hoy/ })).toHaveCount(0); // no cambió
    await expect(t.getByRole("link", { name: "Avisar por WhatsApp" })).toHaveAttribute("href", /wa\.me\/5493582400000/);

    // la foto se ve en la tarjeta y en grande; no se puede ver sin haber entrado al panel
    await expect(t.getByTestId("fotos-guardado").locator("img")).toHaveCount(1);
    await t.getByRole("button", { name: "Ver la foto 1 en grande" }).click();
    await expect(page.getByRole("dialog", { name: "Foto 1 en grande" }).locator("img")).toBeVisible();
    await page.keyboard.press("Escape");
    // al cambiar otra cosa, la foto queda
    await t.getByRole("button", { name: "Cambiar", exact: true }).click();
    await expect(form.getByTestId("fotos-elegidas").locator("img")).toHaveCount(1);
    await form.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(t.getByTestId("fotos-guardado").locator("img")).toHaveCount(1);
    const guardadas = fs.readdirSync(FOTOS, { recursive: true }).map(String).filter((r) => r.endsWith(".jpg"));
    expect(guardadas.length).toBeGreaterThan(0);
    const sinSesion = await page.request.get(`${process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54321"}/storage/v1/object/guardados/${guardadas[0]}`);
    expect(sinSesion.status()).toBe(400);

    // Inicio y Consultar avisan; Consultar no dice para quién
    await page.goto(`${PANEL}/panel`);
    await expect(page.getByTestId("aviso-guardados")).toContainText("1 guardado para un cliente");
    await page.goto(`${PANEL}/panel/consultar`);
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.getByLabel("Código", { exact: true }).fill(CODIGO);
    await page.getByRole("button", { name: "Ver", exact: true }).click();
    await expect(page.getByTestId("aviso-guardado")).toContainText("Hay 2 guardados");
    await expect(page.getByTestId("ficha-precio")).not.toContainText(/clienta/i);

    // cobrar y entregar: pasa a la cuenta y al cobrar queda entregado
    await page.goto(`${PANEL}/panel/guardados`);
    await t.getByRole("button", { name: "Cobrar y entregar" }).click();
    await expect(page).toHaveURL(/\/panel\/cobrar$/);
    await expect(page.getByTestId("cuenta")).toContainText("MOÑO DE REGALO");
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
    await page.getByLabel("Nombre", { exact: true }).fill("cliente cuenta");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    const t = tarjeta(page, "CLIENTE CUENTA");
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

  test("cobrado como fiado y retira después: no figura como pago", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/cobrar`);
    await page.evaluate(() => localStorage.removeItem("patitos.mostrador.cuenta"));
    await page.reload();
    await page.getByLabel("Código", { exact: true }).fill(CODIGO);
    await page.getByLabel("Código", { exact: true }).press("Enter");
    await page.getByRole("link", { name: "Guardar para un cliente" }).click();
    await page.getByLabel("Nombre", { exact: true }).fill("cliente fiado");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    const t = tarjeta(page, "CLIENTE FIADO");
    await t.getByRole("button", { name: "Cobrar, retira después" }).click();
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await page.getByRole("radio", { name: /^Fiado/ }).click();
    await page.getByRole("button", { name: "+ Nueva persona" }).click();
    await page.getByTestId("form-persona").getByLabel("Nombre y apellido").fill("Zulema Guardatti");
    await page.getByRole("button", { name: "Dar de alta" }).click();
    await page.getByRole("button", { name: /^Anotar fiado/ }).click();
    await expect(page.getByText(/Venta guardada/)).toBeVisible();

    await page.goto(`${PANEL}/panel/guardados`);
    await expect(t).toContainText("Anotado en Fiados");
    await expect(t).not.toContainText("Ya está pago");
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
