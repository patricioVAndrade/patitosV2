import { expect, test, type Page } from "@playwright/test";

// Filtros de Artículos por proveedor: «Sin proveedor» y «ver solo los de X proveedor».
// Corre después de las pruebas de Coronel, que dejan artículos con proveedor Coronel.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

// hace algo que recarga la lista y devuelve cuántos artículos quedaron
async function contarTras(page: Page, accion: () => Promise<unknown>) {
  const respuesta = page.waitForResponse((r) => r.url().includes("/rest/v1/productos") && r.request().method() === "GET");
  await accion();
  const r = await respuesta;
  const total = Number((r.headers()["content-range"] ?? "").split("/")[1]);
  await expect(page.getByText(`${total.toLocaleString("es-AR")} artículos`, { exact: true })).toBeVisible();
  return total;
}

test.describe("Filtro por proveedor en Artículos", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("«Sin proveedor» y elegir un proveedor no se pisan entre sí", async ({ page }) => {
    await entrarComoAdmin(page);
    const todos = await contarTras(page, () => page.goto(enPanel("/panel/articulos")));
    const sinProveedor = await contarTras(page, () => page.getByRole("tab", { name: "Sin proveedor" }).click());

    const elegir = page.getByLabel("Ver solo artículos de un proveedor");
    const deCoronel = await contarTras(page, () => elegir.selectOption({ label: "Coronel" }));
    // elegir un proveedor saca el «Sin proveedor»
    await expect(page.getByRole("tab", { name: "Todos" })).toHaveAttribute("aria-selected", "true");
    expect(deCoronel).toBeGreaterThan(0);
    expect(sinProveedor + deCoronel).toBeLessThanOrEqual(todos);

    // se combina con los otros filtros
    expect(await contarTras(page, () => page.getByRole("tab", { name: "Sin foto" }).click())).toBeLessThanOrEqual(deCoronel);
    await expect(elegir).toHaveValue(/\d+/);

    // y «Sin proveedor» vuelve el proveedor a «Todos»
    expect(await contarTras(page, () => page.getByRole("tab", { name: "Sin proveedor" }).click())).toBe(sinProveedor);
    await expect(elegir).toHaveValue("");

    // se puede abrir directo con ?prov=
    const id = await elegir.locator("option", { hasText: "Coronel" }).getAttribute("value");
    expect(await contarTras(page, () => page.goto(enPanel(`/panel/articulos?prov=${id}`)))).toBe(deCoronel);
    await expect(elegir).toHaveValue(id!);
  });
});
