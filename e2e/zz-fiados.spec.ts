import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// Fiados (alta con control de nombres parecidos, anotar, pagar, vender fiado), gift cards (crear, imprimir,
// validar, usar una sola vez con diferencia o vuelto) y la pantalla de pagos de Mercado Pago.

const PANEL = process.env.E2E_ADMIN_URL ?? "";

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}
async function escanear(page: Page, codigo: string, titulo: string) {
  await page.getByRole("heading", { name: titulo, exact: true }).click();
  await page.keyboard.type(codigo, { delay: 5 });
  await page.keyboard.press("Enter");
}
/** Un artículo sin código, para que la cuenta tenga un monto justo. */
async function varios(page: Page, monto: string) {
  await page.getByRole("button", { name: "+ Varios (sin código)" }).click();
  await page.getByLabel("Monto", { exact: true }).fill(monto);
  await page.getByLabel("Qué es").fill("Pelota de prueba");
  await page.getByRole("button", { name: "Sumar", exact: true }).click();
}
/** Crea una gift card y devuelve su código (sale de la lista). */
async function crearGift(page: Page, monto: string, para: string) {
  await page.goto(`${PANEL}/panel/gift-cards`);
  await page.getByRole("button", { name: "+ Nueva" }).click();
  const hoja = page.getByRole("dialog", { name: "Nueva gift card" });
  await hoja.getByLabel("Monto $").fill(monto);
  await hoja.getByLabel("Para (opcional)").fill(para);
  await hoja.getByLabel("¿Cómo la pagaron?").selectOption({ label: "Efectivo" });
  const bajada = page.waitForEvent("download");
  await hoja.getByRole("button", { name: "Crear e imprimir" }).click();
  const pdf = readFileSync((await (await bajada).path())!);
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  const renglon = page.getByTestId("lista-gift").getByRole("listitem").filter({ hasText: `Para ${para}` });
  return (await renglon.getByText(/^GC-/).textContent())!.replace(/-/g, "");
}

test.describe.configure({ mode: "serial" });

test.describe("Fiados, gift cards y Mercado Pago", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");
  test.beforeEach(({ page }) => entrarComoAdmin(page));

  test("alta, nombres parecidos, fiado y pago", async ({ page }) => {
    await page.goto(`${PANEL}/panel/fiados`);
    await page.getByRole("button", { name: "+ Nueva persona" }).click();
    let form = page.getByTestId("form-persona");
    await form.getByLabel("Nombre y apellido").fill("Gonzalo Pérez");
    await form.getByLabel(/Teléfono/).fill("3582 40-0000");
    await form.getByRole("button", { name: "Dar de alta" }).click();
    const cuenta = page.getByTestId("cuenta-fiado");
    await expect(cuenta).toContainText("Gonzalo Pérez");

    // casi el mismo nombre: no deja abrir otra cuenta sin confirmar, y ofrece la que ya está
    await cuenta.getByRole("button", { name: "‹ Volver" }).click();
    await page.getByRole("button", { name: "+ Nueva persona" }).click();
    form = page.getByTestId("form-persona");
    await form.getByLabel("Nombre y apellido").fill("Gonsalo Peres");
    await expect(form.getByRole("alert")).toContainText("Gonzalo Pérez");
    await expect(form.getByRole("button", { name: "Dar de alta" })).toBeDisabled();
    await form.getByRole("button", { name: "Es esta" }).click();

    await cuenta.getByRole("button", { name: "Anotar fiado" }).click();
    await page.getByLabel("Monto $").fill("12.500");
    await page.getByLabel("Qué se lleva").fill("Muñeca de prueba");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(cuenta.getByTestId("saldo")).toContainText("12.500");
    await expect(cuenta.getByTestId("movimientos")).toContainText(/Muñeca de prueba[\s\S]*\d:\d\d/);
    await expect(cuenta.getByRole("link", { name: "Recordar por WhatsApp" })).toHaveAttribute("href", /5493582400000/);

    // un pago no puede ser mayor que la deuda
    await cuenta.getByRole("button", { name: "Registrar pago" }).click();
    await page.getByLabel("Monto $").fill("20000");
    await expect(page.getByRole("button", { name: "Guardar", exact: true })).toBeDisabled();
    await page.getByLabel("Monto $").fill("2500");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(cuenta.getByTestId("saldo")).toContainText("10.000");
  });

  test("vender fiado desde Cobrar y anular la venta", async ({ page }) => {
    await page.goto(`${PANEL}/panel/cobrar`);
    await varios(page, "3000");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click(); // en el celular, el pago se abre abajo
    const pago = page.getByTestId("panel-pago");
    await pago.getByRole("radio", { name: /^Fiado/ }).click();
    await expect(pago.getByRole("button", { name: "Elegí a quién se le anota" })).toBeDisabled();
    await pago.getByLabel("¿A quién se le anota?").fill("gonza");
    await pago.getByRole("button", { name: /Gonzalo Pérez/ }).click();
    await pago.getByRole("button", { name: /^Anotar fiado/ }).click();
    await expect(page.getByText(/Venta guardada.*Fiado a Gonzalo Pérez/)).toBeVisible();

    await page.goto(`${PANEL}/panel/ventas`);
    const venta = page.getByTestId("lista-ventas").getByRole("listitem").filter({ hasText: "Fiado a Gonzalo Pérez" }).first();
    await expect(venta).toContainText("3.000");
    await expect(page.getByTestId("caja")).toContainText("Pagos de fiados");
    await page.goto(`${PANEL}/panel/fiados`);
    await expect(page.getByTestId("lista-fiados")).toContainText("13.000");

    await page.goto(`${PANEL}/panel/ventas`);
    await venta.locator("summary").click();
    await venta.getByRole("button", { name: "Anular esta venta" }).click();
    await page.getByRole("button", { name: "Sí, seguir" }).click();
    await expect(venta).toContainText("ANULADA");
    await page.goto(`${PANEL}/panel/fiados`);
    await expect(page.getByTestId("lista-fiados")).toContainText("10.000");
  });

  test("gift card: paga la diferencia y no se usa dos veces", async ({ page }) => {
    const codigo = await crearGift(page, "5000", "Emma");
    await page.getByLabel("Código de la gift card").fill(codigo.toLowerCase());
    await page.getByRole("button", { name: "Validar", exact: true }).click();
    await expect(page.getByTestId("gift-valida")).toContainText("5.000");

    await page.goto(`${PANEL}/panel/cobrar`);
    await varios(page, "8000");
    await escanear(page, codigo, "Cobrar");
    const pago = page.getByTestId("panel-pago");
    await expect(pago.getByTestId("falta")).toContainText("3.000");
    await pago.getByRole("radio", { name: /Efectivo/ }).click();
    await pago.getByRole("button", { name: /^Cobrado.*3\.000/ }).click();
    await expect(page.getByText(/Venta guardada.*Gift card \+ Efectivo/)).toBeVisible();

    // ya se usó: ni en Cobrar ni al validar
    await varios(page, "8000");
    await escanear(page, codigo, "Cobrar");
    await expect(page.getByText(/ya se usó el/).first()).toBeVisible();
    await expect(pago.getByTestId("gift-puesta")).toHaveCount(0);
    // y un código inventado tampoco vale
    await escanear(page, "GC22222222", "Cobrar");
    await expect(page.getByText(/no está dado de alta/).first()).toBeVisible();
    await page.getByRole("button", { name: "Vaciar" }).click();
    await page.getByRole("button", { name: "Sí, seguir" }).click();
  });

  test("gift card: si sobra, se devuelve", async ({ page }) => {
    const codigo = await crearGift(page, "5000", "Tomi");
    await page.goto(`${PANEL}/panel/cobrar`);
    await varios(page, "4200");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    const pago = page.getByTestId("panel-pago");
    await pago.getByRole("button", { name: "Tiene gift card" }).click();
    await pago.getByLabel(/escribí el código/).fill(codigo);
    await pago.getByRole("button", { name: "Usar" }).click();
    await expect(pago.getByTestId("sobra")).toContainText("800");
    await expect(pago.getByRole("radiogroup")).toHaveCount(0);
    await pago.getByRole("button", { name: "Guardar venta con gift card" }).click();
    await expect(page.getByText(/devolver.*800/)).toBeVisible();
    await page.goto(`${PANEL}/panel/ventas`);
    await expect(page.getByTestId("caja")).toContainText("Devuelto de gift cards");
    await expect(page.getByTestId("caja")).toContainText("Gift cards vendidas");
  });

  test("Mercado Pago: sin conectar avisa, y conectado muestra lo que entra", async ({ page }) => {
    await page.goto(`${PANEL}/panel/mercado-pago`);
    await expect(page.getByTestId("mp-sin-conectar")).toBeVisible();

    const pago = (id: string, monto: number, medio: string) => ({ id, fecha: new Date().toISOString(), monto, medio, estado: "acreditado", detalle: null, quien: null });
    let pagos = [pago("1001", 15000, "Transferencia")];
    await page.route("**/panel/mercado-pago/pagos?*", (r) => r.fulfill({ json: { pagos, incompleto: false } }));
    await page.reload();
    await expect(page.getByTestId("mp-total")).toContainText("15.000");
    pagos = [pago("1002", 2000, "Tarjeta de débito"), ...pagos];
    await page.getByRole("button", { name: "Actualizar" }).click();
    await expect(page.getByTestId("mp-lista").getByRole("listitem").first()).toContainText(/Tarjeta de débito\s*Nuevo/);
    await page.getByLabel("Buscar por monto").fill("15.000");
    await expect(page.getByTestId("mp-lista").getByRole("listitem")).toHaveCount(1);
  });
});
