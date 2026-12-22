import { expect, test, type Page } from "@playwright/test";
import { pdfFactura } from "./pdf-factura";
import { digitoEan13 } from "../src/lib/ean13";

/** Un EAN-13 válido a partir de 12 números. */
const ean = (doce: string) => doce + digitoEan13(doce);

// "Cargar desde factura": lee un PDF con el formato de Coronel (armado acá, con datos inventados),
// reconoce por código los artículos que ya están y crea los nuevos ocultos.
// Corre al final (por eso el nombre "zz-"): crea artículos y no debe cambiarles las cuentas a las otras pruebas.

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

// Códigos distintos en cada corrida, así la prueba se puede repetir sobre la misma base
const n = String(Date.now()).slice(-6);
const numero = `9${n}`;
const pdf = pdfFactura(numero, [
  { cant: 1, codtex: "SBG", codnum: "266465", nombre: "ALFOMBRA PIANO MUSICAL 45X30CM BABYGUS EN CAJA 16X16CM -", sigue: "55471", precio: 12000 },
  { cant: 2, codtex: "ZZT", codnum: n, nombre: `ROBOT DE PRUEBA ${n} A PILAS EN CAJA 20X14CM X1 COLORES`, sigue: "SURTIDOS - ZT-77", precio: 13250 },
  { cant: 1, codtex: "ZZP", codnum: n, nombre: `PONCHO DE PRUEBA ${n} 60X120CM`, precio: 7900.5, adic: "ROJO" },
  { cant: 1, codtex: "ZZP", codnum: n, nombre: `PONCHO DE PRUEBA ${n} 60X120CM`, precio: 7900.5, adic: "AZUL" },
]);
const archivo = { name: "pedido.pdf", mimeType: "application/pdf", buffer: pdf };
const FOTO = (process.env.E2E_FOTOS ?? "e2e/fotos/juguete1.jpg").split(",")[0]!;

test.describe.configure({ mode: "serial" }); // la segunda prueba usa lo que cargó la primera

test.describe("Panel: cargar desde factura", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("lee el PDF, reconoce lo que ya está y crea lo nuevo oculto", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("archivo-factura").setInputFiles(archivo);

    const control = page.getByTestId("factura-control");
    await expect(control).toContainText(`Coronel · n.º ${numero} · 4 renglones`);
    await expect(control).toContainText("Se leyó completa");

    // el que ya estaba se reconoce por Codtex+Codnum
    await expect(page.getByTestId("factura-existentes")).toContainText("ALFOMBRA PIANO MUSICAL");
    // los nuevos: nombre completo (dos renglones) y los dos modelos del poncho juntos
    const nuevos = page.getByTestId("factura-nuevos");
    await expect(nuevos.locator("> li")).toHaveCount(2);
    await expect(nuevos).toContainText(`ROBOT DE PRUEBA ${n} A PILAS EN CAJA 20X14CM X1 COLORES SURTIDOS - ZT-77`);
    await expect(nuevos).toContainText(`Cód. ZZT${n} · ×2`);
    await expect(nuevos).toContainText("modelos: ROJO, AZUL");

    // se puede corregir antes de cargar
    const robot = nuevos.locator("> li").filter({ hasText: "ROBOT DE PRUEBA" });
    await robot.getByRole("button", { name: "Cambiar" }).click();
    await robot.getByLabel("Precio").fill("25900");

    await page.getByRole("button", { name: /^Cargar: 2 nuevos/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    const lista = page.getByTestId("factura-lista");
    await expect(lista).toContainText("2 artículos nuevos");

    // quedó oculto, con el código del proveedor, el costo y el precio corregido
    await lista.getByRole("link", { name: new RegExp(`ROBOT DE PRUEBA ${n}`) }).click();
    await expect(page.getByLabel("Nombre *")).toHaveValue(new RegExp(`ROBOT DE PRUEBA ${n}`));
    await expect(page.locator("li.chip", { hasText: `ZZT${n}` })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Oculto" })).toHaveAttribute("aria-checked", "true");
    await expect(page.locator("#costo")).toHaveValue("13250");

    // y no aparece en el catálogo público
    await page.goto(`/?q=${encodeURIComponent(`robot de prueba ${n}`)}`);
    await expect(page.locator("article").filter({ hasText: `ROBOT DE PRUEBA ${n}` })).toHaveCount(0);
  });

  test("la misma factura otra vez: avisa y no duplica", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("archivo-factura").setInputFiles(archivo);
    await expect(page.getByText("esta factura ya se cargó")).toBeVisible();
    await expect(page.getByTestId("factura-nuevos")).toHaveCount(0);
    await expect(page.getByTestId("factura-existentes").locator("> li")).toHaveCount(3);
  });

  test("un PDF de otro proveedor se lee con la IA, como si fueran fotos", async ({ page }) => {
    let hojas = 0;
    await page.route("**/panel/factura/leer", async (r) => {
      hojas = (r.request().postDataBuffer()?.toString("latin1").match(/hoja-\d+\.jpg/g) ?? []).length;
      await r.fulfill({ json: { hojas: [{ proveedor: "Otra Empresa SRL", numero: "X-1", renglones: [
        { codigo: "OT1", descripcion: "ARTICULO DE OTRA EMPRESA", cantidad: 2, precio_unitario: 1000, total: 2000 },
      ], total_factura: 2000 }] } });
    });
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    const otro = Buffer.from(pdf.toString("latin1").replace("CORONEL MAYORISTA", "OTRA EMPRESA SRL ."), "latin1");
    await page.getByTestId("archivo-factura").setInputFiles({ ...archivo, buffer: otro });
    // dibujar la hoja del PDF para mandarla puede tardar en una máquina lenta
    const paso = page.getByTestId("factura-proveedor");
    const error = page.locator("p[role=alert]");
    await expect(paso.or(error)).toBeVisible({ timeout: 30_000 });
    if (await error.isVisible()) throw new Error(`La página mostró: ${await error.textContent()}`);
    await expect(paso).toContainText("Se leyó 1 renglón");
    expect(hojas).toBeGreaterThan(0);
  });

  test("foto con muchos renglones: si la IA tarda demasiado, se lee en dos partes y se junta", async ({ page }) => {
    const pedidos: string[][] = [];
    const r = (k: number) => ({ codigo: `PAR${n}${k}`, descripcion: `ARTICULO PARTIDO ${k}`, cantidad: 1, precio_unitario: 100, total: 100 });
    await page.route("**/panel/factura/leer", async (ruta) => {
      const nombres = ruta.request().postDataBuffer()?.toString("latin1").match(/filename="([^"]+)"/g) ?? [];
      pedidos.push(nombres);
      if (nombres.length === 1) return ruta.fulfill({ status: 502, json: { error: "La IA no pudo leer la foto (3046: Request timeout).", demorada: true } });
      await ruta.fulfill({ json: { hojas: [
        { proveedor: "Empresa Partida SRL", numero: `P-${n}`, renglones: [r(1), r(2), r(3), r(4)], total_factura: null },
        { renglones: [r(3), r(4), r(5), r(6)], total_factura: 600 },
      ] } });
    });
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("fotos-factura").setInputFiles(FOTO);
    await expect(page.getByTestId("factura-proveedor")).toContainText("Se leyeron 6 renglones", { timeout: 30_000 });
    expect(pedidos.map((x) => x.length)).toEqual([1, 2]); // primero entera; después, arriba y abajo
    expect(pedidos[1]!.join(" ")).toMatch(/arriba-.*abajo-/);
  });

  test("foto: la IA lee los renglones, se elige el proveedor, se controla y guarda los códigos de barras", async ({ page }) => {
    // La IA corre en Cloudflare: acá se simula su respuesta (con datos inventados)
    const barras = ean(`779${n}000`.slice(0, 12));
    await page.route("**/panel/factura/leer", (r) => r.fulfill({
      json: {
        hojas: [{
          proveedor: "Distribuidora Inventada", numero: `0002-${n}`,
          renglones: [
            { codigo: "SBG 266465", descripcion: "** ALFOMBRA PIANO MUSICAL 45X30CM", cantidad: 1, precio_unitario: 12100, total: 12100, codigo_barras: barras },
            { codigo: `FOT${n}`, descripcion: `TAMBOR DE FOTO ${n}`, cantidad: 2, precio_unitario: 22356, total: 44712, codigo_barras: null },
            // mal leído: 2 × 9000 no da 20000
            { codigo: `FOU${n}`, descripcion: `VINCHA DE FOTO ${n}`, cantidad: 2, precio_unitario: 9000, total: 20000, codigo_barras: null },
          ],
          total_factura: 76812,
        }],
      },
    }));
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("fotos-factura").setInputFiles(FOTO);

    // no conocemos «Distribuidora Inventada»: hay que elegir
    const paso = page.getByTestId("factura-proveedor");
    await expect(paso).toContainText("Se leyeron 3 renglones");
    await expect(paso).toContainText("Distribuidora Inventada");
    await paso.getByLabel("Proveedor").selectOption("Coronel");
    await paso.getByRole("button", { name: "Seguir" }).click();

    const control = page.getByTestId("factura-control");
    await expect(control).toContainText(`Coronel · n.º 0002-${n} · 3 renglones`);
    await expect(control).toContainText(`VINCHA DE FOTO ${n}): 2 × $9.000 no da el total de $20.000`);
    await expect(page.getByTestId("factura-existentes")).toContainText("ALFOMBRA PIANO MUSICAL");
    await expect(page.getByTestId("factura-nuevos").locator("> li")).toHaveCount(2);

    await page.getByRole("button", { name: /^Cargar: 2 nuevos/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByTestId("factura-lista")).toContainText("Se guardó 1 código de barras");

    // ahora Consultar precio reconoce la alfombra por su código de barras
    await page.goto(enPanel("/panel/consultar"));
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.getByLabel("Código").fill(barras);
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page.getByTestId("ficha-precio")).toContainText("ALFOMBRA PIANO MUSICAL");
  });

  test("foto con el código de barras dentro de la descripción y todo ya cargado: guarda sólo los códigos", async ({ page }) => {
    const barras = ean(`780${n}001`.slice(0, 12));
    await page.route("**/panel/factura/leer", (r) => r.fulfill({
      json: {
        hojas: [{
          proveedor: "Coronel Mayorista", numero: `0003-${n}`,
          renglones: [
            // como las facturas nuevas de Coronel: «C.Barra:» al final del nombre, sin columna aparte
            { codigo: "SBG 266465", descripcion: `ALFOMBRA PIANO MUSICAL 45X30CM - 57309 - C.Barra: ${barras}`, adicional: "ROSA", cantidad: 1, precio_unitario: 12100, total: 12100, codigo_barras: null },
          ],
          total_factura: 12100,
        }],
      },
    }));
    await entrarComoAdmin(page);
    await page.goto(enPanel("/panel/factura"));
    await page.getByTestId("fotos-factura").setInputFiles(FOTO);
    const paso = page.getByTestId("factura-proveedor");
    await expect(paso.or(page.getByTestId("factura-existentes"))).toBeVisible({ timeout: 15_000 });
    if (await paso.isVisible()) {
      await paso.getByLabel("Proveedor").selectOption("Coronel");
      await paso.getByRole("button", { name: "Seguir" }).click();
    }
    await expect(page.getByTestId("factura-existentes")).toContainText(`cód. barras ${barras}`);
    await expect(page.getByTestId("factura-existentes")).not.toContainText("C.BARRA");

    await page.getByRole("button", { name: /^Cargar: .*1 código de barras/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
    await expect(page.getByTestId("factura-lista")).toContainText("Se guardó 1 código de barras");
    // el modelo de la columna «Adicional» queda anotado en el artículo
    await expect(page.getByTestId("factura-lista")).toContainText("Se anotaron los modelos");

    // etiquetas: la alfombra ya tiene código de barras de fábrica, no hace falta imprimirle
    await page.getByRole("link", { name: /Imprimir etiquetas de los que no tienen código/ }).click();
    await expect(page).toHaveURL(/\/panel\/etiquetas/);
    await expect(page.getByText(/1 ya tenían código de barras de fábrica/)).toBeVisible();

    await page.goto(enPanel("/panel/consultar"));
    await page.getByRole("radio", { name: "Sin cámara" }).click();
    await page.getByLabel("Código").fill(barras);
    await page.getByRole("button", { name: "Ver" }).click();
    await expect(page.getByTestId("ficha-precio")).toContainText("ALFOMBRA PIANO MUSICAL");
  });
});
