import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

// «DyG: precios y vincular»: el catálogo completo de la web de DyG (acá simulado, con datos inventados,
// en el mismo HTML que la web) contra nuestros artículos. El costo es el precio de la web menos el 10%.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;
const n = String(Date.now()).slice(-5);

const COD_DYG = `8${n}`;
const COD_VIEJO = `7${n}`;
const NOMBRE_DYG = `AUTITO DYG PRUEBA ${n}`;
const NOMBRE_IGUAL = `MUÑECA DYG IGUAL ${n} EN CAJA`;
const NOMBRE_VIEJO = `ALGO VIEJO QWZ ${n}`;

const tarjeta = (i: number, cod: string, nombre: string, precio: string) => `
<span id="id_sc_field_fot_foto_${i}"><span ><a href="javascript:nm_mostra_img('/scriptcase/tmp/sc_${cod}g.jpg', 421, 480)"><img border="0" src="/scriptcase/tmp/sc_${cod}c.jpg"/></a></span></span>
<span id="id_sc_field_descripcioncodigo_${i}"><span >C\u00f3d.: ${cod.padStart(6, "0")}</span></span>
<span id="id_sc_field_descripcioncatalogo_${i}" style="background-color:;">${nombre} </span>
<span id="id_sc_field_precioventa_${i}"><span >P. Lista: $ ${precio}</span></span>`;

function catalogo(): Uint8Array {
  const html = `<html><body>${[
    tarjeta(1, COD_DYG, NOMBRE_DYG, "11 000,00"),
    tarjeta(2, `6${n}`, NOMBRE_IGUAL, "5 000,00"),
    // un artículo de DyG con el mismo número que el código viejo de uno nuestro: no se vincula por código
    tarjeta(3, COD_VIEJO, `OTRA COSA DE DYG ${n}`, "3 000,00"),
    ...Array.from({ length: 600 }, (_, k) => tarjeta(10 + k, String(100000 + k), `RELLENO DYG ${k} ZZ${k}`, "1 000,00")),
  ].join("")}</body></html><!--fin-catalogo-dyg-->`;
  return new Uint8Array([...html].map((c) => c.charCodeAt(0) & 0xff));
}

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

async function nuevoArticulo(page: Page, nombre: string, opciones: { proveedor?: string; codigo?: string; costo?: string } = {}) {
  await page.goto(enPanel("/panel/articulos/nuevo"));
  await page.getByLabel("Nombre *").fill(nombre);
  if (opciones.proveedor) {
    await page.getByText("Más datos (descripción, edad, proveedor, etiquetas)").click();
    await page.getByLabel("Proveedor").selectOption(opciones.proveedor);
  }
  if (opciones.codigo) {
    await page.getByLabel("Agregar código").fill(opciones.codigo);
    await page.getByRole("button", { name: "Agregar", exact: true }).click();
    await expect(page.getByText(`Código ${opciones.codigo} agregado ✔`)).toBeVisible();
  }
  if (opciones.costo) await page.getByLabel(/Precio Costo/).fill(opciones.costo);
  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();
}

test.describe("DyG: precios y vincular", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("revisa costos con el catálogo de la web y vincula por nombre", async ({ page }) => {
    test.setTimeout(120_000);
    const pedidos: string[] = [];
    await page.route("**/panel/proveedor/dyg/catalogo", (r) => {
      pedidos.push(JSON.parse(r.request().postData() ?? "{}").texto);
      return r.fulfill({ body: Buffer.from(catalogo()), contentType: "text/html; charset=iso-8859-1" });
    });
    await page.route("**/panel/proveedor/foto**", (r) => r.fulfill({ body: readFileSync(FOTO), contentType: "image/jpeg" }));

    await entrarComoAdmin(page);
    await nuevoArticulo(page, NOMBRE_DYG, { proveedor: "DyG", codigo: COD_DYG, costo: "9000" });
    await nuevoArticulo(page, NOMBRE_IGUAL);
    await nuevoArticulo(page, NOMBRE_VIEJO, { codigo: COD_VIEJO });

    await page.goto(enPanel("/panel/dyg"));
    await expect(page.getByRole("heading", { name: "DyG", level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Precios y vincular" })).toBeVisible();
    await page.getByRole("button", { name: "Traer la lista de DyG" }).click();
    await expect(page.getByText(/Lista de DyG del .*: 603 artículos/)).toBeVisible({ timeout: 30_000 });
    expect(new Set(pedidos)).toEqual(new Set(["A", "E", "O", "I", "U"]));

    // precios: 11.000 en la web, menos el 10% → costo 9.900 (era 9.000)
    const fila = page.getByTestId("coronel-cambios").locator("li").filter({ hasText: NOMBRE_DYG });
    await expect(fila).toContainText("$ 9.000");
    await expect(fila).toContainText("$ 9.900");
    await expect(fila).toContainText("+10%");
    await page.getByTestId("coronel-precios").getByRole("button", { name: "Destildar todos" }).click();
    await fila.getByRole("checkbox").check();
    await page.getByRole("button", { name: /^Actualizar 1 costo/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByText(/Se actualizó el costo de 1/)).toBeVisible();

    // vincular: el de nombre idéntico es seguro; el de código viejo igual a uno de DyG, no
    await page.getByRole("tab", { name: /Vincular/ }).click();
    const vincular = page.getByTestId("coronel-vincular");
    await expect(vincular.getByTestId("coronel-seguros").locator("li").filter({ hasText: NOMBRE_IGUAL })).toContainText("mismo nombre");
    await expect(vincular.getByTestId("coronel-seguros").locator("li").filter({ hasText: NOMBRE_VIEJO })).toHaveCount(0);
    await expect(vincular).not.toContainText("Buscar por foto");
    await vincular.getByRole("button", { name: "Destildar todos" }).click();
    await vincular.getByTestId("coronel-seguros").locator("li").filter({ hasText: NOMBRE_IGUAL }).getByRole("checkbox").check();
    await vincular.getByRole("button", { name: /^Vincular 1 con DyG/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByText(/Se vincularon 1 con DyG/)).toBeVisible({ timeout: 30_000 });
  });
});
