import { expect, test, type Page } from "@playwright/test";

// Notas internas de cada artículo: se escriben en la ficha y las toma y resuelve cualquiera del personal.
const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const ADMIN = "pato08070@gmail.com";
const n = String(Date.now()).slice(-8);
const NOMBRE = `TREN CON NOTA ${n}`;

async function entrar(page: Page, email: string, nombre: string) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Nombre").fill(nombre);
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

  test("se agregan en la ficha, se resuelven y no aparecen en la tienda", async ({ page, browser }) => {
    test.setTimeout(120_000);
    await entrar(page, ADMIN, "Pato");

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
    await notas.getByTestId("nota").filter({ hasText: "a medio escribir" }).getByRole("button", { name: "Resuelta" }).click();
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
    
    // otra persona la ve, la toma y la resuelve; no puede cambiar el texto
    const ctx = await browser.newContext();
    const emp = await ctx.newPage();
    const EMPLEADA = `notas${n}@ejemplo.com`;
    await entrar(emp, EMPLEADA, "Sofi");
    const adm = await page.context().newPage();
    await adm.goto(enPanel("/panel/usuarios"));
    await adm.locator(`li[data-email="${EMPLEADA}"]`).getByRole("button", { name: "Aprobar" }).click();
    await expect(adm.getByText("Usuario actualizado")).toBeVisible();
    await adm.close();
    await emp.goto(enPanel("/panel/notas"));
    await emp.getByLabel("Buscar nota").fill(n);
    const pedido = (p: Page) => p.getByTestId("lista-notas").getByRole("listitem").filter({ hasText: "Pedirle más" });
    await expect(pedido(emp)).toContainText("Pato ·");
    await expect(pedido(emp).getByRole("button", { name: "Editar" })).toHaveCount(0);
    await pedido(emp).getByRole("button", { name: "La tomo yo" }).click();
    await expect(pedido(emp)).toContainText("La tomaste vos");
    // la pantalla del otro quedó vieja: avisa y se actualiza
    await pedido(page).getByRole("button", { name: "La tomo yo" }).click();
    await expect(page.getByText("Otra persona ya tomó o cambió esa nota")).toBeVisible();
    await expect(pedido(page)).toContainText("La tomó Sofi");
    await captura(page, "3-tomada");
    await pedido(emp).getByRole("button", { name: "Resuelta" }).click();
    await expect(pedido(emp)).toHaveCount(0);
    await ctx.close();
    await page.getByRole("button", { name: "Resueltas", exact: true }).click();
    await expect(pedido(page)).toContainText("Resuelta por Sofi");
    await pedido(page).getByRole("button", { name: "Volver a abrir" }).click();
    await page.getByRole("button", { name: "Pendientes", exact: true }).click();
    await expect(lista.getByTestId("nota")).toHaveCount(2);

    const caja = lista.getByRole("listitem").filter({ hasText: "Falta una caja" });
    await caja.getByRole("button", { name: "Editar" }).click();
    await lista.getByLabel("Editar nota").fill(`Faltan dos cajas ${n}`);
    await lista.getByRole("button", { name: "Guardar nota" }).click();
    const dos = lista.getByRole("listitem").filter({ hasText: "Faltan dos cajas" });
    await dos.getByRole("button", { name: "Resuelta" }).click();
    await expect(lista.getByTestId("nota")).toHaveCount(1);
    await page.getByRole("button", { name: "Resueltas", exact: true }).click();
    await dos.getByRole("button", { name: "Volver a abrir" }).click();
    await page.getByRole("button", { name: "Pendientes", exact: true }).click();
    await expect(lista.getByTestId("nota")).toHaveCount(2);
    await lista.getByRole("link", { name: new RegExp(NOMBRE) }).first().click();
    await expect(page.getByRole("heading", { name: "Editar artículo" })).toBeVisible();
  });
});
