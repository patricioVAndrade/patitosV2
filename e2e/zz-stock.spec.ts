import { expect, test, type Page } from "@playwright/test";
import { pdfFactura } from "./pdf-factura";
import { digitoEan13 } from "../src/lib/ean13";

// Controlar boleta, Outlet y Pedido inteligente, uno detrás del otro: se carga una factura inventada, se escanea lo que
// llegó (con un faltante y una falla), la fallada pasa a outlet, se cobra con su etiqueta y se arma un pedido.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const n = String(Date.now()).slice(-6);
const ean = (doce: string) => doce + digitoEan13(doce);
const BARRAS = ean(`779${n}001`);
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;
const TREN = `TREN DE CONTROL ${n} CON VIAS`;
const pdf = pdfFactura(`7${n}`, [
  { cant: 3, codtex: "ZCT", codnum: n, nombre: TREN, precio: 10000 },
  { cant: 2, codtex: "ZCM", codnum: n, nombre: `MUÑECA DE CONTROL ${n} EN CAJA`, precio: 8000 },
]);

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}
/** Como un lector de códigos: teclea rápido y Enter, sin tocar ningún campo antes. */
async function escanear(page: Page, codigo: string, titulo: string | RegExp) {
  await page.getByRole("heading", { name: titulo }).first().click();
  await page.keyboard.type(codigo, { delay: 5 });
  await page.keyboard.press("Enter");
}

test.describe.configure({ mode: "serial" });
test.describe("Panel: controlar boleta, outlet y pedido", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");
  let codigoOutlet = "";

  test("lo que llega se escanea contra la factura y arma el reclamo", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("archivo-factura").setInputFiles({ name: "pedido.pdf", mimeType: "application/pdf", buffer: pdf });
    await page.getByRole("button", { name: /^Cargar: 2 nuevos/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await page.getByTestId("ir-controlar").click();
    await page.getByRole("button", { name: /^Empezar a controlar/ }).click();
    const avance = page.getByTestId("avance");
    await expect(avance).toContainText("0 de 5 unidades");

    // por el código interno de la boleta
    await escanear(page, `ZCM${n}`, /^Controlar/);
    await expect(page.getByTestId("ultimo-control")).toContainText("1 de 2");
    // un código de barras que nadie cargó: se elige de la boleta y le queda guardado
    await escanear(page, BARRAS, /^Controlar/);
    await page.getByTestId("codigo-desconocido").getByRole("button", { name: new RegExp(TREN) }).click();
    await expect(page.getByTestId("ultimo-control")).toContainText("1 de 3");
    await escanear(page, BARRAS, /^Controlar/);
    await expect(page.getByTestId("ultimo-control")).toContainText("2 de 3");
    await expect(avance).toContainText("3 de 5 unidades");

    // la segunda muñeca vino con falla y no se había escaneado: cuenta como llegada y va al reclamo
    await page.getByRole("button", { name: `Más opciones de MUÑECA DE CONTROL ${n} EN CAJA` }).click();
    await page.getByLabel("Qué falla tiene").fill("caja rota");
    await page.getByLabel(/Ya lo había escaneado/).uncheck();
    await page.getByRole("button", { name: "Anotar", exact: true }).click();
    await expect(avance).toContainText("4 de 5 unidades");

    await page.getByRole("button", { name: "Terminar con 1 sin aparecer" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    const resultado = page.getByTestId("resultado-control");
    await expect(resultado).toContainText("Falta 1 y 1 con falla");
    await expect(resultado).toContainText(/\$\s?18\.000/);
    const bajada = page.waitForEvent("download");
    await page.getByRole("button", { name: "Bajar la planilla (PDF)" }).click();
    expect((await bajada).suggestedFilename()).toBe(`reclamo-coronel-7${n}.pdf`);
  });

  test("la fallada pasa a outlet, sale en la web y se cobra con su etiqueta", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/articulos"));
    await page.getByPlaceholder(/Buscar/).first().fill(`MUÑECA DE CONTROL ${n}`);
    await page.getByRole("link", { name: new RegExp(`MUÑECA DE CONTROL ${n}`) }).first().click();
    await page.getByRole("radio", { name: "Visible" }).click(); // de la factura entran ocultos
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Cambios guardados ✔")).toBeVisible();
    await page.getByTestId("a-outlet").click();

    const form = page.getByTestId("form-outlet");
    await expect(form).toContainText(`MUÑECA DE CONTROL ${n}`);
    await form.getByLabel(/^Qué falla tiene/).fill("Caja rota, la muñeca está bien");
    await form.getByTestId("galeria-outlet").setInputFiles(FOTO);
    await expect(form.getByAltText("Foto 1 de la falla")).toBeVisible();
    await form.getByRole("button", { name: "−30%" }).click();
    await expect(form.getByRole("button", { name: "Confirmá que no es peligroso" })).toBeDisabled();
    await form.getByLabel(/no lo hace peligroso/).check();
    await form.getByRole("button", { name: "Guardar y hacer la etiqueta" }).click();

    const fila = page.getByTestId("lista-outlet").locator("li").filter({ hasText: `MUÑECA DE CONTROL ${n}` });
    await expect(fila).toContainText("Queda 1");
    const bajada = page.waitForEvent("download");
    await fila.getByRole("button", { name: "Bajar la etiqueta (PDF)" }).click();
    expect((await bajada).suggestedFilename()).toMatch(/^outlet-\d+\.pdf$/);
    codigoOutlet = (await fila.locator(".font-mono").textContent())!.replace(/\D/g, "");
    expect(codigoOutlet).toHaveLength(13);

    // en la web, con la falla a la vista y sin que cambie el artículo
    await page.goto("/outlet");
    const tarjeta = page.locator("[data-outlet]").filter({ hasText: new RegExp(`de control ${n}`, "i") });
    await expect(tarjeta).toContainText("Falla: Caja rota, la muñeca está bien");
    await expect(tarjeta).toContainText("Hay uno solo");

    // un solo escaneo en Cobrar: precio de outlet
    await page.goto(enPanel("/panel/cobrar"));
    await escanear(page, codigoOutlet, "Cobrar");
    await expect(page.getByTestId("cuenta")).toContainText("Outlet");
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await page.getByRole("radio", { name: /Efectivo/ }).first().click();
    await page.getByRole("button", { name: /^Cobrado/ }).click();
    await expect(page.getByTestId("modo")).toHaveText("Cuenta vacía");
    await page.goto(enPanel("/panel/outlet"));
    await page.getByRole("button", { name: "Vendidos y retirados" }).click();
    await expect(page.getByTestId("lista-outlet")).toContainText(`MUÑECA DE CONTROL ${n}`);
    await page.goto("/outlet");
    await expect(page.locator("[data-outlet]").filter({ hasText: new RegExp(`de control ${n}`, "i") })).toHaveCount(0);
  });

  test("el pedido sugiere, explica y se arma", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/pedido"));
    await page.getByTestId("temporadas-pedido").getByRole("button", { name: /Día del Niño/ }).click();
    // quedó en Varios, así que las reglas no lo traen: se suma a mano
    await page.getByRole("button", { name: /Sumalo a esta temporada/ }).click();
    await page.getByTestId("sumar-articulo").getByLabel("Buscar por nombre").fill(TREN);
    await page.getByTestId("por-nombre").getByRole("button", { name: new RegExp(TREN) }).click();
    const fila = page.getByTestId("que-pedir").locator("> li").first();
    await expect(fila).toContainText(TREN);
    await fila.getByRole("button", { name: /¿Por qué/ }).click();
    await expect(fila).toContainText("Lo que hay (sin contar)");
    await fila.getByLabel(/^Cuántos hay/).fill("1");
    await fila.getByLabel(/^Cuántos pedir/).fill("4");
    await expect(page.getByTestId("resumen-pedido")).toContainText("1 artículo · 4 unidades");
    await page.getByRole("button", { name: "Armar pedido" }).click();
    const pedido = page.getByTestId("pedidos").locator("> li").first();
    await expect(pedido).toContainText(TREN);
    await expect(pedido).toContainText(`ZCT${n}`);
    await pedido.getByRole("button", { name: "Ya lo pedí" }).click();
    await expect(pedido).toContainText("Pedido, falta que llegue");

    // lo anotado como de moda suma en el pedido y se puede quitar
    await page.getByRole("link", { name: "En alza" }).click();
    await page.getByLabel("Qué está de moda").fill(`tren de control ${n}`);
    await page.getByRole("button", { name: "Anotar", exact: true }).click();
    await expect(page.getByTestId("en-alza")).toContainText("Tenemos 1 artículo.");
    await page.getByRole("button", { name: "Quitar" }).first().click();
    await page.getByRole("link", { name: "Temporadas" }).click();
    await expect(page.getByLabel("Calendario de temporadas")).toContainText("Vuelta al cole 2027");

    // una fecha propia, y la de otra temporada para el año siguiente
    const nombre = `Prueba ${n} 2027`;
    await page.getByRole("button", { name: "+ Agregar una temporada o fecha" }).click();
    await page.getByRole("dialog").getByLabel("Nombre").fill(nombre);
    await page.getByRole("dialog").getByRole("button", { name: "Guardar" }).click();
    const mia = page.getByRole("main").locator("li").filter({ has: page.getByRole("heading", { name: nombre }) });
    await mia.getByRole("button", { name: "Cambiar" }).click();
    await page.getByRole("dialog").getByLabel("Sumar una categoría").selectOption({ label: "Varios" });
    await expect(page.getByRole("dialog").getByRole("button", { name: "Quitar Varios" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Crear la del año siguiente" }).click();
    await expect(page.getByRole("heading", { name: `Prueba ${n} 2028` })).toBeVisible();
  });
});
