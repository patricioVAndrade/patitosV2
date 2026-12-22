import { expect, test, type Page } from "@playwright/test";

// Consultar precio escaneando (como un lector USB, que «escribe» y da Enter), cobrar con formas de
// pago y cuotas, ventas de hoy (con anular) y formas de pago editables.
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
async function escanear(page: Page, codigo: string, titulo: string) {
  await page.getByRole("heading", { name: titulo, exact: true }).click();
  await page.keyboard.type(codigo, { delay: 5 });
  await page.keyboard.press("Enter");
}

const pesos = (texto: string | null) => Number((texto ?? "").replace(/[^\d,]/g, "").replace(",", "."));

test.describe.configure({ mode: "serial" });

test.describe("Consultar precio y cobrar", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("consultar precio y código no cargado", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.getByTestId("ir-consultar").click();
    await expect(page).toHaveURL(/\/panel\/consultar$/);
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await expect(page.getByTestId("esperando")).toBeVisible();

    // precio real en grande, con las cuotas
    const T = "Consultar precio";
    await escanear(page, CODIGO, T);
    const ficha = page.getByTestId("ficha-precio");
    await expect(ficha).toContainText(/auto de prueba e2e/i);
    expect(pesos(await ficha.getByTestId("precio").textContent())).toBeGreaterThan(0);
    await expect(ficha.getByTestId("cuotas")).toContainText("3 cuotas de");

    // un código que no está cargado queda anotado
    await escanear(page, "7790000099999", T);
    await expect(page.getByTestId("no-encontrado")).toContainText("7790000099999");
    await expect(page.getByTestId("codigos-faltan")).toContainText("7790000099999");

    // la cámara elegida se recuerda; el link viejo del mostrador lleva a Cobrar
    await page.reload();
    await expect(page.getByRole("radio", { name: "Sin cámara" })).toHaveAttribute("aria-checked", "true");
    await page.goto(`${PANEL}/panel/mostrador`);
    await expect(page).toHaveURL(/\/panel\/cobrar$/);
  });

  test("cobrar y anular", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.getByTestId("ir-cobrar").click();
    await expect(page).toHaveURL(/\/panel\/cobrar$/);
    await page.evaluate(() => localStorage.removeItem("patitos.mostrador.cuenta"));
    await page.reload();
    await expect(page.getByTestId("modo")).toHaveText("Cuenta vacía");

    // todo lo que se escanea se suma; el mismo otra vez suma 1
    const T = "Cobrar";
    await escanear(page, CODIGO, T);
    await expect(page.getByTestId("modo")).toHaveText("1 artículo");
    const precio = pesos(await page.getByTestId("total").textContent());
    expect(precio).toBeGreaterThan(0);
    await escanear(page, CODIGO, T);
    await expect(page.getByTestId("cuenta").getByLabel("Cantidad")).toHaveText("2");
    // un artículo sin código, buscado por nombre, se suma con su precio
    await page.getByRole("button", { name: "Buscar por nombre" }).click();
    await page.getByLabel("Buscar por nombre").fill("auto de prueba");
    await page.getByTestId("por-nombre").getByRole("button", { name: /AUTO DE PRUEBA E2E · PB-/ }).first().click();
    await expect(page.getByTestId("cuenta").locator("li")).toHaveCount(1);
    await expect(page.getByTestId("cuenta").getByLabel("Cantidad")).toHaveText("3");
    await page.getByRole("button", { name: "Uno menos de AUTO DE PRUEBA E2E", exact: true }).click();
    await page.getByRole("button", { name: "+ Varios (sin código" }).click();
    await page.getByLabel("Monto").fill("1000");
    await page.getByRole("button", { name: "Sumar", exact: true }).last().click();
    const total = precio * 2 + 1000;
    expect(pesos(await page.getByTestId("total").textContent())).toBe(total);

    // se mantiene si se recarga la página
    await page.reload();
    expect(pesos(await page.getByTestId("total").textContent())).toBe(total);

    // celular: el total queda abajo y «Cobrar» abre las formas de pago
    await page.getByRole("button", { name: "Cobrar", exact: true }).click();
    await page.getByRole("radio", { name: /Crédito 3 cuotas/ }).click();
    const conRecargo = Math.round(total * 1.15); // en pantalla, a pesos enteros
    const cobrar = page.getByRole("button", { name: /^Cobrado/ });
    expect(pesos(await cobrar.textContent())).toBe(conRecargo);
    await cobrar.click();
    await expect(page.getByText(/Venta guardada/)).toBeVisible();
    await expect(page.getByTestId("modo")).toHaveText("Cuenta vacía");

    // ventas de hoy: con el total por forma de pago; anular
    await page.getByRole("link", { name: "Ventas", exact: true }).last().click();
    await expect(page.getByTestId("resumen-ventas")).toContainText("Crédito 3 cuotas");
    // descarga en Excel (ventas, artículos con cantidades y detalle)
    const [excel] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Descargar Excel/ }).click()]);
    expect(excel.suggestedFilename()).toMatch(/^ventas .*\.xlsx$/);
    await expect(page.getByTestId("articulos-vendidos")).toContainText(/auto de prueba e2e/i);
    const venta = page.getByTestId("lista-ventas").locator("> li").first();
    await expect(venta).toContainText(/auto de prueba e2e/i);
    expect(pesos(await venta.locator("summary > span").last().textContent())).toBe(conRecargo);
    await venta.locator("summary").click();
    await venta.getByRole("button", { name: "Anular esta venta" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByTestId("lista-ventas").locator("> li").first()).toContainText("ANULADA");
  });


  test("PC: se cobra todo con el teclado, sin hacer clic", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "es-AR", timezoneId: "America/Argentina/Buenos_Aires" });
    const page = await ctx.newPage();
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/cobrar`);
    await page.evaluate(() => localStorage.removeItem("patitos.mostrador.cuenta"));
    await page.reload();
    await expect(page.getByTestId("modo")).toHaveText("Cuenta vacía");
    const lector = async (codigo: string) => { await page.keyboard.type(codigo, { delay: 5 }); await page.keyboard.press("Enter"); };

    // sin tocar nada: el lector suma
    await lector(CODIGO);
    await expect(page.getByTestId("modo")).toHaveText("1 artículo");
    const precio = pesos(await page.getByTestId("total").textContent());
    // aunque el cursor haya quedado en «buscar por nombre», el lector suma igual y el campo queda limpio
    await page.getByRole("button", { name: "Buscar por nombre" }).click();
    await page.getByLabel("Buscar por nombre").fill("pel");
    await lector(CODIGO);
    await expect(page.getByTestId("cuenta").getByLabel("Cantidad")).toHaveText("2");
    await expect(page.getByLabel("Buscar por nombre")).toHaveValue("pel");
    await page.getByLabel("Buscar por nombre").blur();
    await page.locator("body").click({ position: { x: 5, y: 400 } });

    // + y − cambian el último; un número elige la forma de pago; Enter guarda
    // (a mano: entre tecla y tecla pasa más tiempo que entre las teclas del lector)
    const tecla1 = async (k: string) => { await page.waitForTimeout(120); await page.keyboard.press(k); };
    await tecla1("+");
    await expect(page.getByTestId("cuenta").getByLabel("Cantidad")).toHaveText("3");
    await tecla1("-");
    await expect(page.getByTestId("cuenta").getByLabel("Cantidad")).toHaveText("2");
    const credito3 = page.getByRole("radio", { name: /Crédito 3 cuotas/ });
    const tecla = (await credito3.locator("kbd").textContent())!.trim();
    await tecla1(tecla);
    await expect(credito3).toHaveAttribute("aria-checked", "true");
    expect(pesos(await page.getByRole("button", { name: /^Cobrado/ }).textContent())).toBe(Math.round(precio * 2 * 1.15));
    await tecla1("Enter");
    await expect(page.getByText(/Venta guardada/)).toBeVisible();
    await expect(page.getByTestId("modo")).toHaveText("Cuenta vacía");

    // se anula para no ensuciar las demás pruebas
    await page.goto(`${PANEL}/panel/ventas`);
    const venta = page.getByTestId("lista-ventas").locator("> li").first();
    await venta.locator("summary").click();
    await venta.getByRole("button", { name: "Anular esta venta" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByTestId("lista-ventas").locator("> li").first()).toContainText("ANULADA");
    await ctx.close();
  });
  test("al cargar un artículo, un código que ya es de otro avisa y no se agrega", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.getByRole("link", { name: "Cargar artículo nuevo" }).click();
    await expect(page.getByRole("button", { name: "Escanear código" })).toBeVisible();
    await page.getByLabel("Agregar código").fill(CODIGO);
    await page.getByRole("button", { name: "Agregar", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "ya es de" })).toContainText(/AUTO DE PRUEBA E2E/i);
    await expect(page.getByTestId("codigos")).not.toContainText(CODIGO);
    // uno nuevo sí se agrega
    await page.getByLabel("Agregar código").fill("7790000088881");
    await page.getByRole("button", { name: "Agregar", exact: true }).click();
    await expect(page.getByTestId("codigos")).toContainText("7790000088881");
  });

  test("formas de pago: el admin cambia el recargo y Consultar lo usa", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/formas-pago`);
    const credito1 = page.getByTestId("formas-pago").locator("> li").filter({ has: page.locator('input[value="Crédito 1 cuota"]') });
    await credito1.getByLabel("Recargo %").fill("6");
    await credito1.getByRole("button", { name: "Guardar" }).click();
    // pide confirmar, mostrando qué cambia
    await expect(page.getByRole("alertdialog")).toContainText("Recargo:");
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, guardar" }).click();
    await expect(page.getByText(/guardado/)).toBeVisible();

    await page.goto(`${PANEL}/panel/consultar`);
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await escanear(page, CODIGO, "Consultar precio");
    const precio = pesos(await page.getByTestId("precio").textContent());
    await expect(page.getByTestId("cuotas")).toContainText(new Intl.NumberFormat("es-AR").format(Math.round(precio * 1.06)));

    // vuelve como estaba
    await page.goto(`${PANEL}/panel/formas-pago`);
    await credito1.getByLabel("Recargo %").fill("5");
    await credito1.getByRole("button", { name: "Guardar" }).click();
    // pide confirmar, mostrando qué cambia
    await expect(page.getByRole("alertdialog")).toContainText("Recargo:");
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, guardar" }).click();
    await expect(page.getByText(/guardado/)).toBeVisible();
  });
});
