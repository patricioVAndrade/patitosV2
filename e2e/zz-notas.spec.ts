import { expect, test, type Page } from "@playwright/test";

// Notas internas de cada artículo: se escriben en la ficha y se juntan en «Mis notas».
const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const n = String(Date.now()).slice(-8);
const NOMBRE = `TREN CON NOTA ${n}`;

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}
async function captura(page: Page, nombre: string) {
  if (!process.env.CAPTURAS) return;
  await page.waitForTimeout(4000); // que se vaya el cartelito
  await page.screenshot({ path: `${process.env.CAPTURAS}/${nombre}.png` });
}

test.describe("Notas internas", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("se agregan en la ficha, se marcan listas y no aparecen en la tienda", async ({ page }) => {
    test.setTimeout(120_000);
    await entrarComoAdmin(page);

    // artículo nuevo: la nota se guarda junto con él
    await page.goto(enPanel("/panel/articulos/nuevo"));
    await page.getByLabel("Nombre *").fill(NOMBRE);
    await page.getByRole("button", { name: "Agregar una nota interna" }).click();
    await page.getByLabel("Nota nueva").fill(`Falta una caja ${n}`);
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByRole("heading", { name: "Editar artículo" })).toBeVisible();
    const notas = page.getByTestId("notas");
    await expect(notas.getByTestId("nota")).toHaveText(new RegExp(`Falta una caja ${n}`));

    // otra, con el botón: queda guardada sin tocar «Guardar cambios»
    await notas.getByRole("button", { name: "Agregar una nota interna" }).click();
    await notas.getByLabel("Nota nueva").fill(`Pedirle más al proveedor ${n}`);
    await notas.getByRole("button", { name: "Agregar nota", exact: true }).click();
    await expect(notas.getByTestId("nota")).toHaveCount(2);
    await captura(page, "1-ficha");

    // escrita sin agregar: avisa antes de salir
    await notas.getByRole("button", { name: "Agregar una nota interna" }).click();
    await notas.getByLabel("Nota nueva").fill("a medio escribir");
    await page.getByRole("navigation").getByRole("link", { name: "Artículos", exact: true }).filter({ visible: true }).click();
    await expect(page.getByTestId("cambios-sin-guardar")).toContainText("Nota sin agregar: a medio escribir");
    await page.getByRole("alertdialog").getByRole("button", { name: "Seguir editando" }).click();
    // y «Guardar cambios» también la guarda
    await page.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(notas.getByTestId("nota")).toHaveCount(3);
    await notas.getByTestId("nota").filter({ hasText: "a medio escribir" }).getByRole("button", { name: "Listo" }).click();
    await expect(notas.getByTestId("nota")).toHaveCount(2);
    await page.reload();
    await expect(notas.getByTestId("nota")).toHaveCount(2);
    const enTienda = await page.request.get(page.url().replace(/.*/, `${process.env.E2E_URL ?? "http://localhost:3000"}/?q=${encodeURIComponent(NOMBRE)}`));
    expect(await enTienda.text()).not.toContain(`Falta una caja ${n}`);

    // Inicio avisa y lleva a la lista
    await page.goto(enPanel("/panel"));
    await expect(page.getByTestId("aviso-notas")).toContainText("notas pendientes");
    await page.getByTestId("aviso-notas").click();
    const lista = page.getByTestId("lista-notas");
    await page.getByLabel("Buscar nota").fill(n);
    await expect(lista.getByTestId("nota")).toHaveCount(2);
    await captura(page, "2-lista");
    const caja = lista.getByRole("listitem").filter({ hasText: "Falta una caja" });
    await caja.getByRole("button", { name: "Editar" }).click();
    await lista.getByLabel("Editar nota").fill(`Faltan dos cajas ${n}`);
    await lista.getByRole("button", { name: "Guardar nota" }).click();
    const dos = lista.getByRole("listitem").filter({ hasText: "Faltan dos cajas" });
    await dos.getByRole("button", { name: "Listo" }).click();
    await expect(lista.getByTestId("nota")).toHaveCount(1);
    await page.getByRole("button", { name: "Listas", exact: true }).click();
    await dos.getByRole("button", { name: "Volver a abrir" }).click();
    await page.getByRole("button", { name: "Pendientes", exact: true }).click();
    await expect(lista.getByTestId("nota")).toHaveCount(2);
    await lista.getByRole("link", { name: new RegExp(NOMBRE) }).first().click();
    await expect(page.getByRole("heading", { name: "Editar artículo" })).toBeVisible();
  });
});
