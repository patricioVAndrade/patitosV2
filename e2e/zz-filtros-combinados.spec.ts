import { expect, test, type Page } from "@playwright/test";

// Filtros combinables de Artículos: con código de barras pero sin foto, listas, precio, fecha y orden.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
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

/** Cuántos artículos trae la lista con esos filtros en la dirección. */
async function cuantos(page: Page, f: string) {
  const respuesta = page.waitForResponse((r) => r.url().includes("/rest/v1/productos") && r.request().method() === "GET");
  await page.goto(enPanel(`/panel/articulos?f=${encodeURIComponent(f)}`));
  const r = await respuesta;
  expect(r.ok(), `${f}: ${await r.text()}`).toBe(true);
  return Number((r.headers()["content-range"] ?? "").split("/")[1]);
}

test.describe("Filtros combinados en Artículos", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("con código de barras pero sin foto, desde la hoja de filtros", async ({ page }) => {
    await entrarComoAdmin(page);
    for (const [nombre, codigo] of [[`FILTRADO CON ${n}`, `7790${n}001`], [`FILTRADO SIN ${n}`, ""]] as const) {
      await page.goto(enPanel("/panel/articulos/nuevo"));
      await page.getByLabel("Nombre *").fill(nombre);
      if (codigo) {
        await page.getByLabel("Agregar código", { exact: true }).fill(codigo);
        await page.getByLabel("Agregar código", { exact: true }).press("Enter");
      }
      await page.getByRole("button", { name: "Publicar" }).click();
      await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();
    }

    await page.goto(enPanel(`/panel/articulos?q=filtrado%20${n}`));
    const lista = page.getByTestId("lista-articulos").locator("li");
    await expect(lista).toHaveCount(2);
    await page.getByRole("button", { name: /^Filtros/ }).click();
    const hoja = page.getByRole("dialog", { name: "Filtros" });
    await hoja.getByRole("radiogroup", { name: "Foto" }).getByRole("radio", { name: "Sin" }).click();
    await hoja.getByRole("radiogroup", { name: "Código de barras" }).getByRole("radio", { name: "Con" }).click();
    await hoja.getByRole("button", { name: "Ver 1 artículo" }).click();
    await expect(hoja).toBeHidden();
    await expect(lista).toHaveCount(1);
    await expect(lista).toContainText(`FILTRADO CON ${n}`);

    // cada cartelito se saca solo
    await page.getByRole("button", { name: "Sacar el filtro Con código de barras" }).click();
    await expect(lista).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Sacar el filtro Sin foto" })).toBeVisible();
  });

  test("cada «con» y su «sin» suman todos, y se combinan entre sí", async ({ page }) => {
    await entrarComoAdmin(page);
    const vivos = await cuantos(page, "estado:publicado.borrador");
    expect(vivos).toBeGreaterThan(0);
    for (const d of ["foto", "barras", "codprov", "precio", "costo", "marca", "proveedor", "descripcion", "colores", "edad", "oferta"]) {
      expect(await cuantos(page, `con${d}`) + await cuantos(page, `sin${d}`), d).toBe(vivos);
    }
    expect(await cuantos(page, "marca:1.2") + await cuantos(page, "marca:!1.2")).toBe(vivos);
    // todos los filtros que cambian la consulta, juntos: la base los acepta
    await cuantos(page, "confoto,sinbarras,concodprov,concosto,sindescripcion,sincolores,conedad,estado:publicado,hay:disponible.pocas,categoria:1,marca:!1,proveedor:1,precio:1-900000,creado:2020-01-01_2030-01-01,orden:caro");
    expect(await cuantos(page, "creado:_2020-01-01")).toBe(0);
  });
});
