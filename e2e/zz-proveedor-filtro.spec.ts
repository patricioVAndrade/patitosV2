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
    const filtros = page.getByRole("dialog", { name: "Filtros" });
    const dato = (nombre: string, valor: string) => filtros.getByRole("radiogroup", { name: nombre, exact: true }).getByRole("radio", { name: valor });
    await page.getByRole("button", { name: /^Filtros/ }).click();
    const sinProveedor = await contarTras(page, () => dato("Proveedor", "Sin").click());

    const lista = filtros.getByRole("group", { name: "Proveedor", exact: true });
    await lista.getByRole("button").click();
    const coronel = lista.getByRole("checkbox", { name: "Coronel" });
    const deCoronel = await contarTras(page, () => coronel.click());
    // elegir un proveedor saca el «Sin proveedor»
    await expect(dato("Proveedor", "Todos")).toBeChecked();
    expect(deCoronel).toBeGreaterThan(0);
    expect(sinProveedor + deCoronel).toBeLessThanOrEqual(todos);

    // se combina con los otros filtros: con foto + sin foto = todos los de Coronel
    const sinFoto = await contarTras(page, () => dato("Foto", "Sin").click());
    const conFoto = await contarTras(page, () => dato("Foto", "Con").click());
    expect(sinFoto + conFoto).toBe(deCoronel);
    await expect(coronel).toBeChecked();
    expect(await contarTras(page, () => dato("Foto", "Todos").click())).toBe(deCoronel);

    // y «Sin proveedor» saca el proveedor elegido
    expect(await contarTras(page, () => dato("Proveedor", "Sin").click())).toBe(sinProveedor);
    await expect(coronel).not.toBeChecked();

    // los enlaces de antes (?prov=) siguen andando
    await coronel.click();
    await expect(page).toHaveURL(/f=proveedor/);
    const id = new URL(page.url()).searchParams.get("f")!.split(":")[1];
    expect(await contarTras(page, () => page.goto(enPanel(`/panel/articulos?prov=${id}`)))).toBe(deCoronel);
    await expect(page.getByRole("button", { name: "Sacar el filtro Proveedor: Coronel" })).toBeVisible();
  });
});
