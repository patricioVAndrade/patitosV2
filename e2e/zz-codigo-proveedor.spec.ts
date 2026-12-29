import { expect, test, type Page } from "@playwright/test";

// Dos proveedores con el mismo código interno: la factura pregunta a qué artículo se refiere.
const PANEL = process.env.E2E_ADMIN_URL ?? "";
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const n = String(Date.now()).slice(-6);

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

test.describe("Mismo código en dos proveedores", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("pregunta, y lo que se eligió se recuerda para la próxima factura", async ({ page }) => {
    test.setTimeout(120_000);
    let renglon = { descripcion: "", precio: 0, numero: "" };
    await page.route("**/panel/factura/leer", (r) => r.fulfill({ json: { hojas: [{
      proveedor: "Ilegible", numero: renglon.numero, total_factura: renglon.precio,
      renglones: [{ codigo: n, descripcion: renglon.descripcion, cantidad: 1, precio_unitario: renglon.precio, total: renglon.precio, codigo_barras: null }],
    }] } }));
    const factura = async (proveedor: string, descripcion: string, precio: number, numero: string) => {
      renglon = { descripcion, precio, numero };
      await page.goto(enPanel("/panel/factura"));
      await page.getByTestId("fotos-factura").setInputFiles(FOTO);
      const paso = page.getByTestId("factura-proveedor");
      await expect(paso).toContainText("Se leyó 1 renglón");
      const conocido = await paso.getByLabel("Proveedor", { exact: true }).locator("option", { hasText: new RegExp(`^${proveedor}$`) }).count();
      await paso.getByLabel("Proveedor", { exact: true }).selectOption(conocido ? proveedor : "otro");
      if (!conocido) await paso.getByLabel("Nombre del proveedor").fill(proveedor);
      await paso.getByRole("button", { name: "Seguir" }).click();
      await expect(page.getByTestId("factura-control")).toContainText(proveedor);
    };
    const cargar = async () => {
      await page.getByRole("button", { name: /^Cargar: 1 / }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
      await expect(page.getByTestId("factura-lista")).toBeVisible();
    };
    const OTRO = `Mayorista ${n}`;
    await entrarComoAdmin(page);
    await factura("Popeye", `BARRILETE CELESTE ${n}`, 4000, `1-${n}`);
    await cargar();

    // el mismo código, de otro proveedor: no lo da por hecho
    await factura(OTRO, `LINTERNA MINERA ${n}`, 9000, `2-${n}`);
    await expect(page.getByTestId("factura-existentes")).toBeHidden();
    const duda = page.getByTestId("factura-parecidos");
    await expect(duda.getByTestId("codigo-otro-proveedor")).toContainText(`El código ${n} también es de un artículo de Popeye`);
    await expect(duda).toContainText(`BARRILETE CELESTE ${n}`);
    await expect(page.getByRole("button", { name: "No hay nada para cargar" })).toBeDisabled();
    if (process.env.CAPTURAS) { await duda.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 160)); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.CAPTURAS}/5-otro-proveedor.png` }); }
    await duda.getByLabel("Es otro: crearlo nuevo").check();
    await cargar();
    await expect(page.getByTestId("factura-lista")).toContainText("1 artículos nuevos");

    // la próxima vez cada factura reconoce el suyo, sin preguntar
    await factura(OTRO, `LINTERNA MINERA ${n}`, 9500, `3-${n}`);
    await expect(page.getByTestId("factura-existentes")).toContainText(`LINTERNA MINERA ${n}`);
    await expect(page.getByTestId("codigo-otro-proveedor")).toBeHidden();
    await factura("Popeye", `BARRILETE CELESTE ${n}`, 4000, `4-${n}`);
    await expect(page.getByTestId("factura-existentes")).toContainText(`BARRILETE CELESTE ${n}`);
  });
});
