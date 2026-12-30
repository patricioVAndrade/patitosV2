import { expect, test, type Page } from "@playwright/test";

// Ficha del artículo: con cambios sin guardar, pregunta antes de salir y muestra cuáles son.
const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const n = String(Date.now()).slice(-8);
const NOMBRE = `CAMION PRUEBA ${n}`;

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}
const precio = (page: Page) => page.getByLabel(/^Precio Venta/);
const link = (page: Page, nombre: string) => page.getByRole("navigation").getByRole("link", { name: nombre, exact: true }).filter({ visible: true });
/** Por la lista, como se usa: así hay una página anterior. */
async function abrir(page: Page) {
  await page.goto(enPanel(`/panel/articulos?q=${encodeURIComponent(NOMBRE)}`));
  await page.getByRole("link", { name: new RegExp(NOMBRE) }).click();
  await expect(page.getByRole("heading", { name: "Editar artículo" })).toBeVisible();
}

test.describe("Salir sin guardar", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("pregunta con el detalle al ir atrás o tocar el menú, y no molesta si no hay cambios", async ({ page }) => {
    test.setTimeout(120_000);
    const dialogo = page.getByRole("alertdialog");
    const cambios = page.getByTestId("cambios-sin-guardar");
    const lista = /\/panel\/articulos(\?|$)/;
    await entrarComoAdmin(page);

    // nuevo: vacío sale directo; con algo escrito, pregunta; al publicar, no
    await page.goto(enPanel("/panel/articulos/nuevo"));
    await expect(page.getByRole("heading", { name: "Nuevo artículo" })).toBeVisible();
    await link(page, "Artículos").click();
    await expect(page).toHaveURL(lista);
    await page.getByRole("link", { name: "Nuevo", exact: true }).click();
    await page.getByLabel("Nombre *").fill(NOMBRE);
    await link(page, "Artículos").click();
    await expect(dialogo).toContainText("Este artículo nuevo todavía no se guardó");
    await expect(cambios).toContainText(`Nombre: ${NOMBRE}`);
    await dialogo.getByRole("button", { name: "Seguir editando" }).click();
    await precio(page).fill("1500");
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Editar artículo" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(lista);
    await expect(dialogo).toHaveCount(0);

    // sin tocar nada, atrás vuelve directo
    await abrir(page);
    await page.goBack();
    await expect(page).toHaveURL(lista);

    // con el precio cambiado: atrás pregunta, también dos veces seguidas, y «Seguir editando» no pierde nada
    await abrir(page);
    const ficha = page.url();
    await precio(page).fill("2000");
    for (let i = 0; i < 2; i++) {
      await page.goBack();
      await expect(cambios).toHaveText(/^Precio Venta: \$\s?1\.500 → \$\s?2\.000$/);
      expect(page.url()).toBe(ficha);
    }
    if (process.env.CAPTURAS) {
      await page.keyboard.press("Escape");
      await page.getByRole("radio", { name: /Agotado/ }).click();
      await page.goBack();
      await page.screenshot({ path: `${process.env.CAPTURAS}/salir-celular.png` });
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.screenshot({ path: `${process.env.CAPTURAS}/salir-pc.png` });
      await page.setViewportSize({ width: 412, height: 839 });
      await page.keyboard.press("Escape");
      await page.getByRole("radio", { name: /Disponible/ }).click();
      await page.goBack();
    }
    await dialogo.getByRole("button", { name: "Seguir editando" }).click();
    await expect(precio(page)).toHaveValue("2000");

    // dejándolo como estaba, sale sin preguntar y de una sola vez
    await precio(page).fill("1500");
    await page.goBack();
    await expect(page).toHaveURL(lista);
    await expect(dialogo).toHaveCount(0);

    // salir sin guardar: con atrás y con el menú
    await abrir(page);
    await precio(page).fill("2000");
    await page.goBack();
    await dialogo.getByRole("button", { name: "Salir sin guardar" }).click();
    await expect(page).toHaveURL(lista);
    await abrir(page);
    await expect(precio(page)).toHaveValue("1500");
    await precio(page).fill("2000");
    await link(page, "Cobrar").click();
    await dialogo.getByRole("button", { name: "Salir sin guardar" }).click();
    await expect(page).toHaveURL(/\/panel\/cobrar/);
    await page.goBack(); // un solo paso: la ficha no quedó dos veces en el historial
    await expect(page.getByRole("heading", { name: "Editar artículo" })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(lista);

    // guardando, no pregunta más y el cambio quedó
    await abrir(page);
    await precio(page).fill("2000");
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(page.getByText("Cambios guardados ✔")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(lista);
    await expect(dialogo).toHaveCount(0);
    await abrir(page);
    await expect(precio(page)).toHaveValue("2000");

    // Duplicar y salir de la sesión también se llevan lo que no se guardó
    await precio(page).fill("2500");
    await page.getByRole("button", { name: "Duplicar" }).click();
    await expect(cambios).toContainText("Precio Venta");
    await dialogo.getByRole("button", { name: "Seguir editando" }).click();
    await page.getByRole("button", { name: "Salir" }).filter({ visible: true }).click();
    await expect(cambios).toContainText("Precio Venta");
    await dialogo.getByRole("button", { name: "Salir sin guardar" }).click();
    await expect(page).toHaveURL(/ingresar/);
  });

  test("abierta en una pestaña aparte: atrás pregunta y va a la lista", async ({ page, context }) => {
    await entrarComoAdmin(page);
    const [otra] = await Promise.all([context.waitForEvent("page"), page.evaluate((u) => { window.open(u, "_blank"); }, enPanel("/panel/articulos/nuevo"))]);
    await otra.getByLabel("Nombre *").fill(NOMBRE);
    await otra.goBack();
    await otra.getByRole("alertdialog").getByRole("button", { name: "Salir sin guardar" }).click();
    await expect(otra).toHaveURL(/\/panel\/articulos$/);
  });
});
