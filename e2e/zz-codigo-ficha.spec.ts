import { expect, test, type Page } from "@playwright/test";

// Ficha del artículo: el lector agrega el código sin tocar ningún campo, y un código no se repite.
const PANEL = process.env.E2E_ADMIN_URL ?? "";
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const n = String(Date.now()).slice(-8);
const verificador = (once: string) => {
  const s = [...once].reverse().reduce((t, d, i) => t + Number(d) * (i % 2 ? 1 : 3), 0);
  return once + String((10 - (s % 10)) % 10);
};
const UPC = verificador(`036${n}`); // 12 números

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}
/** Como un lector USB: las teclas muy seguidas y Enter. */
async function escanear(page: Page, codigo: string) {
  await page.keyboard.type(codigo, { delay: 2 });
  await page.keyboard.press("Enter");
}
async function crear(page: Page, nombre: string) {
  await page.goto(enPanel("/panel/articulos/nuevo"));
  await page.getByLabel("Nombre *").fill(nombre);
  await page.getByLabel(/^Precio Venta/).fill("1500");
  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Editar artículo" })).toBeVisible();
}

test.describe("Código en la ficha", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("el lector lo agrega solo, baja hasta el código, se guarda y no se repite en otro artículo", async ({ page }) => {
    test.setTimeout(120_000);
    await entrarComoAdmin(page);
    await crear(page, `CAMION LECTOR ${n}`);
    const aviso = page.getByTestId("codigo-sin-guardar");
    const codigos = page.getByTestId("codigos");

    // sin tocar nada
    await page.evaluate(() => { window.scrollTo(0, 0); (document.activeElement as HTMLElement | null)?.blur(); });
    await expect(aviso).toBeHidden();
    await escanear(page, UPC);
    await expect(codigos).toContainText(UPC);
    await expect(aviso).toContainText(`Agregaste el código ${UPC}. Falta guardar.`);
    await expect(aviso).toBeInViewport();
    if (process.env.CAPTURAS) { await page.waitForTimeout(3500); await page.screenshot({ path: `${process.env.CAPTURAS}/1-codigo-agregado.png` }); }

    // con el cursor en otro campo (y su texto elegido): el campo queda como estaba
    const otro = verificador(`037${n}`);
    await page.getByLabel(/^Precio Venta/).selectText();
    await escanear(page, otro);
    await expect(aviso).toContainText("Agregaste 2 códigos");
    await expect(page.getByLabel(/^Precio Venta/)).toHaveValue("1500");
    await page.getByLabel(/^Colores \/ modelos/).focus();
    await escanear(page, otro);
    await expect(page.getByText("Ese código ya está en la lista")).toBeVisible();
    await expect(page.getByLabel(/^Colores \/ modelos/)).toHaveValue("");

    await aviso.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Cambios guardados ✔")).toBeVisible();
    await expect(aviso).toBeHidden();
    await page.reload();
    await expect(codigos).toContainText(UPC);
    await expect(codigos).toContainText(otro);

    // en otro artículo: avisa de quién es, también si el lector lo manda con el 0 adelante
    await crear(page, `MUÑECA DISTINTA ${n}`);
    for (const c of [UPC, `0${UPC}`]) {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await escanear(page, c);
      await expect(page.getByText(`El código ${c} ya es de CAMION LECTOR ${n}`)).toBeInViewport();
      await expect(codigos).not.toContainText(c);
    }
    if (process.env.CAPTURAS) { await page.waitForTimeout(3500); await page.screenshot({ path: `${process.env.CAPTURAS}/2-codigo-de-otro.png` }); }
  });

  test("generar un código para el que no trae: queda guardado y aparece en Etiquetas", async ({ page }) => {
    await entrarComoAdmin(page);
    await crear(page, `TITERE SIN CODIGO ${n}`);
    const generar = page.getByRole("button", { name: "No trae código: generar uno" });
    const seccion = page.getByTestId("codigos").locator("..");
    if (process.env.CAPTURAS) { await seccion.evaluate((e) => e.scrollIntoView({ block: "center" })); await page.waitForTimeout(3500); await page.screenshot({ path: `${process.env.CAPTURAS}/6-generar.png` }); }
    await generar.click();
    const listo = page.getByTestId("codigo-generado");
    await expect(listo).toContainText("generado y guardado");
    const codigo = (await listo.textContent())!.match(/20\d{11}/)![0];
    await expect(page.getByTestId("codigos")).toContainText(codigo);
    await expect(generar).toBeHidden();
    if (process.env.CAPTURAS) { await seccion.evaluate((e) => e.scrollIntoView({ block: "center" })); await page.waitForTimeout(400); await page.screenshot({ path: `${process.env.CAPTURAS}/7-generado.png` }); }

    // ya está guardado, y guardar otros cambios no lo pierde
    await page.reload();
    await expect(page.getByTestId("codigos")).toContainText(codigo);
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Cambios guardados ✔")).toBeVisible();
    await page.goto(enPanel("/panel/etiquetas"));
    const lista = page.getByTestId("con-codigo-propio");
    await expect(lista).toContainText("Artículos con código generado");
    await expect(lista.locator("li").filter({ hasText: `TITERE SIN CODIGO ${n}` })).toContainText(codigo);
  });

  test("factura: avisa antes de cargar si el código de barras ya es de otro artículo", async ({ page }) => {
    test.setTimeout(120_000);
    const barras = verificador(`779${n}0`);
    await page.route("**/panel/factura/leer", (r) => r.fulfill({
      json: { hojas: [{
        proveedor: "Popeye", numero: `0009-${n}`,
        renglones: [{ codigo: `REP${n}`, descripcion: `BALDE PLAYERO ${n}`, cantidad: 1, precio_unitario: 5000, total: 5000, codigo_barras: barras }],
        total_factura: 5000,
      }] },
    }));
    await entrarComoAdmin(page);
    await crear(page, `TRICICLO AZUL ${n}`);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await escanear(page, barras);
    await page.getByTestId("codigo-sin-guardar").getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Cambios guardados ✔")).toBeVisible();

    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("fotos-factura").setInputFiles(FOTO);
    const paso = page.getByTestId("factura-proveedor");
    const nuevos = page.getByTestId("factura-nuevos");
    await expect(paso.or(nuevos)).toBeVisible({ timeout: 15_000 });
    if (await paso.isVisible()) {
      await paso.getByLabel("Proveedor").selectOption("Popeye");
      await paso.getByRole("button", { name: "Seguir" }).click();
    }
    const aviso = page.getByTestId("codigo-de-otro");
    await expect(aviso).toContainText(`El código de barras ${barras} ya es de TRICICLO AZUL ${n}`);
    if (process.env.CAPTURAS) { await aviso.evaluate((e) => e.scrollIntoView({ block: "center" })); await page.screenshot({ path: `${process.env.CAPTURAS}/3-factura.png` }); }
    await aviso.getByRole("button", { name: "Es el mismo artículo" }).click();
    await expect(aviso).toBeHidden();
    await expect(nuevos).toContainText("No se crea");
    await page.getByRole("button", { name: /^Cargar: 1 con código/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByTestId("factura-lista")).toContainText("1 ya cargados ahora tienen el código del proveedor");
  });
});
