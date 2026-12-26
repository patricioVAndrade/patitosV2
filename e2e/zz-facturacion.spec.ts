import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// Facturación por ARCA contra el ARCA simulado (e2e/arca-falso.mjs), que controla la firma de verdad:
// datos y prueba de conexión, factura desde Cobrar, corte sin respuesta, PDF y nota de crédito desde Ventas.

const PANEL = process.env.E2E_ADMIN_URL ?? "";

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}
async function vender(page: Page, monto: string, que: string) {
  await page.goto(`${PANEL}/panel/cobrar`);
  await page.getByRole("button", { name: "+ Varios (sin código)" }).click();
  await page.getByLabel("Monto", { exact: true }).fill(monto);
  await page.getByLabel("Qué es").fill(que);
  await page.getByRole("button", { name: "Sumar", exact: true }).click();
  await page.getByRole("button", { name: "Cobrar", exact: true }).click(); // en el celular, el pago se abre abajo
  await page.getByRole("radio", { name: /^Efectivo/ }).click();
  await page.getByRole("button", { name: /^Cobrado/ }).last().click();
  await expect(page.getByLabel("Última venta")).toBeVisible();
}
const foto = async (page: Page, nombre: string) => { if (process.env.E2E_CAPTURAS) await page.screenshot({ path: `${process.env.E2E_CAPTURAS}/${nombre}.png` }); };

test.describe.configure({ mode: "serial" });

test.describe("Facturación ARCA", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");
  test.beforeEach(({ page }) => entrarComoAdmin(page));

  test("sin configurar no se ofrece; se cargan los datos y la conexión anda", async ({ page }) => {
    await page.goto(`${PANEL}/panel/arca`);
    const quien = page.getByLabel("Quién factura");
    await quien.getByLabel("CUIT").fill("20123456787");
    await expect(quien.getByRole("alert")).toContainText("no existe");
    await quien.getByLabel("CUIT").fill("20123456786");
    await quien.getByLabel("Nombre o razón social").fill("Persona de Prueba");
    await quien.getByLabel("Ingresos Brutos").fill("Exento");
    await quien.getByLabel("Inicio de actividades").fill("2020-01-01");
    await quien.getByLabel("Punto de venta").fill("5");
    await quien.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("Datos guardados ✔")).toBeVisible();
    await page.getByRole("button", { name: "Probar conexión" }).click();
    await expect(page.getByLabel("Probar", { exact: true }).getByRole("status")).toContainText("La próxima factura C es la n.º 1");
    await foto(page, "ajustes");

    // el pedido de certificado: dos archivos, y la clave privada no sale de la computadora
    const bajadas: string[] = [];
    page.on("download", (d) => bajadas.push(d.suggestedFilename()));
    const pedidos: string[] = [];
    page.on("request", (r) => { if (r.postData()?.includes("PRIVATE KEY")) pedidos.push(r.url()); });
    await page.getByRole("button", { name: "Crear el pedido y la clave privada" }).click();
    await page.getByRole("button", { name: "Sí, seguir" }).click();
    await expect.poll(() => bajadas).toEqual(["patitos-arca.csr", "patitos-arca.key"]);
    expect(pedidos).toEqual([]);
  });

  test("factura desde Cobrar con el CUIL, y su PDF", async ({ page }) => {
    await vender(page, "18500", "Muñeca de prueba");
    await page.getByRole("button", { name: "Hacer factura C" }).click();
    const hoja = page.getByRole("dialog", { name: "Factura C" });
    await hoja.getByLabel("CUIL, CUIT o DNI").fill("20-12345678-7");
    await expect(hoja.getByRole("alert")).toContainText("no existe");
    await hoja.getByLabel("CUIL, CUIT o DNI").fill("20-12345678-6");
    await hoja.getByLabel("Nombre (opcional)").fill("Cliente de Prueba");
    await foto(page, "formulario");
    await hoja.getByRole("button", { name: /Hacer factura por \$\s?18.500/ }).click();
    const f = page.getByTestId("factura-venta");
    await expect(f).toContainText("Factura C 00005-00000001");
    await expect(f).toContainText("CUIL 20-12345678-6");
    await expect(f).toContainText("DE PRUEBA");
    await expect(page.getByRole("button", { name: "Hacer factura C" })).toHaveCount(0); // una sola por venta
    await foto(page, "lista");
    const bajada = page.waitForEvent("download");
    await f.getByRole("button", { name: "Descargar PDF" }).click();
    const d = await bajada;
    expect(d.suggestedFilename()).toBe("Factura C 00005-00000001.pdf");
    if (process.env.E2E_CAPTURAS) await d.saveAs(`${process.env.E2E_CAPTURAS}/factura.pdf`);
    expect(readFileSync((await d.path())!).subarray(0, 5).toString()).toBe("%PDF-");
  });

  test("ARCA corta sin contestar: queda sin terminar y no sale dos veces", async ({ page }) => {
    await vender(page, "1111,11", "Venta que se corta");
    await page.getByRole("button", { name: "Hacer factura C" }).click();
    await page.getByRole("button", { name: /Hacer factura por/ }).click();
    await expect(page.getByRole("alert").filter({ hasText: "no sabemos si la factura salió" })).toBeVisible();
    await page.goto(`${PANEL}/panel/ventas`);
    const venta = page.getByTestId("lista-ventas").getByRole("listitem").filter({ hasText: "Venta que se corta" }).first();
    await expect(venta).toContainText("Factura sin terminar");
    await venta.locator("summary").click();
    await venta.getByRole("button", { name: "Terminar" }).click();
    await expect(venta.getByTestId("factura-venta")).toContainText("Factura C 00005-00000002");
  });

  test("anular la factura con nota de crédito desde Ventas", async ({ page }) => {
    await page.goto(`${PANEL}/panel/ventas`);
    const venta = page.getByTestId("lista-ventas").getByRole("listitem").filter({ hasText: "Muñeca de prueba" }).first();
    await venta.locator("summary").click();
    await foto(page, "ventas");
    await venta.getByRole("button", { name: "Anular factura" }).click();
    await page.getByRole("button", { name: "Sí, seguir" }).click();
    const f = venta.getByTestId("factura-venta");
    await expect(f).toContainText("Nota de crédito C 00005-00000001");
    await expect(f).toContainText("anulada con nota de crédito");
    await expect(f.getByRole("button", { name: "Hacer factura C" })).toBeVisible(); // se puede hacer otra, corregida
    const bajada = page.waitForEvent("download");
    await f.getByRole("button", { name: "Descargar PDF" }).last().click();
    const d = await bajada;
    if (process.env.E2E_CAPTURAS) await d.saveAs(`${process.env.E2E_CAPTURAS}/nota.pdf`);
    expect(d.suggestedFilename()).toBe("Nota de credito C 00005-00000001.pdf");
  });
});
