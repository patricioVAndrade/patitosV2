import { expect, test, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";

// «Coronel: precios y vincular»: la lista completa de Coronel (acá simulada, con datos inventados)
// contra nuestros artículos. Revisar precios de los de Coronel y vincular los que no tienen proveedor
// (por nombre idéntico, o parecido con la misma foto).

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => `${PANEL}${ruta}`;
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;
const n = String(Date.now()).slice(-6);
const b = (sufijo: string) => `779${n}${sufijo}`.slice(0, 13);

async function entrarComoAdmin(page: Page) {
  await page.goto(enPanel("/panel"));
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

const CODIGO = `JAC9${n}`;
const NOMBRE_IGUAL = `PELOTA SIN PROVEEDOR ${n} GRANDE - 555`;
const NOMBRE_FOTO = `JUGUETE CON FOTO ${n} EN CAJA`;
/** un nombre que no se parece a nada de Coronel: sólo lo encuentra la foto */
const NOMBRE_OTRO = `COSA QZX ${n} WVK`;

/** El servicio de Coronel, simulado: la lista completa (con relleno) y la ficha de cada artículo. */
async function coronelFalso(route: Route) {
  const u = route.request().url();
  const cors = { "Access-Control-Allow-Origin": "*" };
  if (u.includes("/listaDePrecio?")) {
    const fila = (codtex: string, codnum: string, descri: string, precio: number, barra = `${codtex}${codnum}`) =>
      ({ art_codtex: codtex, art_codnum: codnum, art_descri: descri, art_codbarra: barra, art_aliva: "21.0", art_preclista: `${precio}.0000` });
    const articulos = [
      fila("JAC", `9${n}`, `PERFUME DE PRUEBA ${n} 65CC`, 7000, b("01")),
      fila("JAC", `9${n}`, `PERFUME DE PRUEBA ${n} 65CC`, 7000, b("05")), // otro modelo: su código de barras le falta
      fila("COR", `7${n}`, NOMBRE_IGUAL, 3100, b("04")),
      fila("COR", `8${n}`, `${NOMBRE_FOTO} GRANDE - 777`, 9900),
      ...Array.from({ length: 150 }, (_, k) => fila("REL", String(100000 + k), `RELLENO DE LISTA ${k} ZZ${k}`, 1000 + k)),
    ];
    return route.fulfill({ json: { total: articulos.length, articulos }, headers: cors });
  }
  if (u.includes("/buscar-imagen?")) {
    return route.fulfill({ headers: cors, json: { ok: true, resultados: [
      { codtex: "COR", codnum: `8${n}`, descripcion: `${NOMBRE_FOTO} GRANDE - 777`, precio: 9900, foto: "https://imgcoronel.dyndns.org:70/f/c.JPG", score: 0.95 },
      { codtex: "REL", codnum: "100001", descripcion: "RELLENO DE LISTA 1 ZZ1", precio: 1001, foto: null, score: 0.6 },
    ] } });
  }
  const ficha = (codtex: string, codnum: string, descri: string, precio: number, foto: string) =>
    ({ art_codtex: codtex, art_codnum: codnum, adi_codigo: "", adi_descri: "", art_descri: descri, art_codbarra: "", art_fabdescri: "MARCA PRUEBA", precio, precioInicial: `${precio}.0000`, fotoArticulo: `https://imgcoronel.dyndns.org:70/f\\${foto}.JPG` });
  let articulos: unknown[] = [];
  if (u.includes(`/artic2/JAC/9${n}/`)) articulos = [ficha("JAC", `9${n}`, `PERFUME DE PRUEBA ${n} 65CC`, 6380, "a")];
  else if (u.includes(`/artic2/COR/7${n}/`)) articulos = [ficha("COR", `7${n}`, NOMBRE_IGUAL, 3100, "b")];
  else if (u.includes(`/artic2/COR/8${n}/`)) articulos = [ficha("COR", `8${n}`, `${NOMBRE_FOTO} GRANDE - 777`, 9900, "c")];
  await route.fulfill({ json: { total: articulos.length, articulos }, headers: cors });
}

async function nuevoArticulo(page: Page, nombre: string, foto?: string) {
  await page.goto(enPanel("/panel/articulos/nuevo"));
  await page.getByLabel("Nombre *").fill(nombre);
  if (foto) {
    await page.getByTestId("input-galeria").setInputFiles(foto);
    await expect(page.getByText(/KB$/).first()).toBeVisible();
  }
  await page.getByRole("button", { name: "Publicar" }).click();
  await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();
}

test.describe("Coronel: precios y vincular", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("revisa costos con la lista y vincula los que no tienen proveedor", async ({ page }) => {
    test.setTimeout(120_000);
    await page.route("https://190.123.89.13:8090/**", coronelFalso);
    await page.route("**/panel/proveedor/foto**", (r) => r.fulfill({ body: readFileSync(FOTO), contentType: "image/jpeg" }));
    await page.route("https://imgcoronel.dyndns.org:70/**", (r) => r.fulfill({ body: readFileSync(FOTO), contentType: "image/jpeg" }));
    await page.route("**/panel/factura/leer", (r) => r.fulfill({
      json: { hojas: [{
        proveedor: "Coronel Mayorista", numero: `0007-${n}`,
        renglones: [{ codigo: `JAC 9${n}`, descripcion: `PERFUME DE PRUEBA ${n} 65CC`, cantidad: 1, precio_unitario: 4466, total: 4466, codigo_barras: null }],
        total_factura: 4466,
      }] },
    }));

    await entrarComoAdmin(page);
    // uno de Coronel (desde una factura: costo de lista 6380)…
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("fotos-factura").setInputFiles(FOTO);
    await page.getByTestId("factura-proveedor").getByLabel("Proveedor").selectOption("Coronel");
    await page.getByTestId("factura-proveedor").getByRole("button", { name: "Seguir" }).click();
    await expect(page.getByTestId("coronel-resumen")).toContainText("se encontraron 1 de 1");
    await page.getByLabel("Traer las fotos de Coronel a los que no tienen foto").uncheck();
    await page.getByRole("button", { name: /^Cargar: 1 nuevos/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByTestId("factura-lista")).toBeVisible({ timeout: 30_000 });
    // …y dos sin proveedor: uno con el mismo nombre que en Coronel y otro parecido, con la misma foto
    await nuevoArticulo(page, NOMBRE_IGUAL);
    await nuevoArticulo(page, NOMBRE_FOTO, FOTO);
    await nuevoArticulo(page, NOMBRE_OTRO, FOTO);

    await page.goto(enPanel("/panel/coronel"));
    await page.getByRole("button", { name: "Traer la lista de Coronel" }).click();

    // precios: el perfume subió de 6380 a 7000
    const precios = page.getByTestId("coronel-precios");
    const fila = page.getByTestId("coronel-cambios").locator("li").filter({ hasText: `PERFUME DE PRUEBA ${n}` });
    await expect(fila).toContainText("$ 6.380");
    await expect(fila).toContainText("$ 7.000");
    await expect(fila).toContainText("+10%");
    await expect(precios.getByTestId("coronel-no-encontrados")).toBeVisible(); // los de muestra no están en la lista simulada
    await expect(precios.getByTestId("coronel-barras")).toContainText("Sumar 2 códigos de barras de Coronel que faltan en 1 artículo");
    await precios.getByLabel("Ponerles también el precio de venta sugerido").check();
    await expect(fila).toContainText("$ 14.000");
    // sólo éste
    await precios.getByRole("button", { name: "Destildar todos" }).click();
    await fila.getByRole("checkbox").check();
    await precios.getByRole("button", { name: /^Actualizar 1 costo y precios/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByText(/Se actualizó el costo de 1 y el precio de 1; se sumaron 2 códigos de barras/)).toBeVisible();
    await expect(page.getByTestId("coronel-cambios").locator("li").filter({ hasText: `PERFUME DE PRUEBA ${n}` })).toHaveCount(0);

    // vincular: el de nombre idéntico es seguro; el parecido con la misma foto queda elegido
    await page.getByRole("tab", { name: /Vincular/ }).click();
    const vincular = page.getByTestId("coronel-vincular");
    await expect(vincular.getByTestId("coronel-seguros").locator("li").filter({ hasText: NOMBRE_IGUAL })).toContainText("mismo nombre");
    const probable = vincular.getByTestId("coronel-probables").locator("> li").filter({ hasText: NOMBRE_FOTO });
    await expect(probable.getByTestId("foto-coincide")).toBeVisible({ timeout: 20_000 });
    await expect(probable.getByRole("radio", { name: /Es este/ }).first()).toBeChecked();
    // buscar por foto: aparece el de nombre distinto, con la foto 95% parecida y elegido
    await expect(vincular.getByTestId("coronel-probables").locator("> li").filter({ hasText: NOMBRE_OTRO })).toHaveCount(0);
    await vincular.getByTestId("buscar-por-foto").getByRole("button", { name: /Buscar por foto/ }).click();
    const porFoto = vincular.getByTestId("coronel-probables").locator("> li").filter({ hasText: NOMBRE_OTRO });
    await expect(porFoto).toContainText("encontrado por foto", { timeout: 30_000 });
    await expect(porFoto.getByTestId("foto-coronel").first()).toHaveText("foto 95% parecida");
    await expect(porFoto.getByRole("radio", { name: /Es este/ }).first()).toBeChecked();
    await expect(porFoto).not.toContainText("RELLENO DE LISTA 1"); // 0,6 no alcanza
    // sólo estos dos (los de muestra que pudieran aparecer, no)
    await vincular.getByRole("button", { name: "Destildar todos" }).click();
    await vincular.getByTestId("coronel-seguros").locator("li").filter({ hasText: NOMBRE_IGUAL }).getByRole("checkbox").check();
    await vincular.getByRole("button", { name: /^Vincular \d+ con Coronel/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByText(/Se vincularon \d+ con Coronel/)).toBeVisible({ timeout: 30_000 });

    // quedó con Coronel de proveedor y su código
    await page.goto(enPanel(`/panel/consultar`));
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.getByLabel("Código").fill(b("04"));
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page.getByTestId("ficha-precio")).toContainText(NOMBRE_IGUAL);
    // y el código de barras del otro modelo del perfume
    await page.getByLabel("Código").fill(b("05"));
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page.getByTestId("ficha-precio")).toContainText(`PERFUME DE PRUEBA ${n}`);
  });
});
