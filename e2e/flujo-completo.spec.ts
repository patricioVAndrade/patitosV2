import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

// Fotos de ejemplo para subir (cualquier imagen sirve)
const FOTOS = (process.env.E2E_FOTOS ?? "").split(",").filter(Boolean);
const ADMIN = "pato08070@gmail.com";
// Dominio del panel (ej. http://admin.localhost:3000). Vacío = mismo dominio que el catálogo.
const PANEL = process.env.E2E_ADMIN_URL ?? "";
const enPanel = (ruta: string) => (/^\/(panel|ingresar|pendiente)/.test(ruta) ? `${PANEL}${ruta}` : ruta);
const EMPLEADA = `sofi.${Date.now()}@gmail.com`;

async function ingresarCon(page: Page, email: string, nombre: string) {
  await page.goto(enPanel("/panel"));
  await expect(page).toHaveURL(/\/ingresar/);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Nombre").fill(nombre);
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

/** Navega y espera a que la página esté lista para usarse */
async function ir(page: Page, url: string) {
  await page.goto(enPanel(url));
  await page.waitForLoadState("networkidle");
}

test.describe.configure({ mode: "serial" });

test.describe("Catálogo público", () => {
  test("muestra artículos, busca sin tildes y abre la ficha", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Todo el catálogo" })).toBeVisible();
    await expect(page.locator("article").first()).toBeVisible();
    await page.getByLabel("Buscar en el catálogo").fill("pelota futbol");
    await expect(page).toHaveURL(/q=pelota/);
    await expect(page.locator("article").first()).toContainText(/pelota/i);
    await page.locator("article").first().getByRole("link", { name: /pelota/i }).click();
    await expect(page).toHaveURL(/\/p\/PB-\d{6}\//);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/pelota/i);
    await expect(page.getByRole("link", { name: /Consultar por WhatsApp|Avisame/ }).first()).toHaveAttribute("href", /wa\.me\/5493582405970/);
  });

  test("categorías y carga de más resultados", async ({ page }) => {
    await page.goto("/c/jugueteria");
    await expect(page.locator("article").first()).toBeVisible();
    // Al bajar, se cargan más artículos solos (o con el botón "Ver más")
    await page.mouse.wheel(0, 20000);
    const boton = page.getByRole("button", { name: /Ver más/ });
    // puede desaparecer justo antes del clic si ya se cargó todo solo: no es un error
    if (await boton.isVisible().catch(() => false)) await boton.click({ timeout: 3000 }).catch(() => undefined);
    await expect.poll(() => page.locator("article").count()).toBeGreaterThan(24);
  });

  test("un link viejo sin nombre redirige al correcto y un SKU inexistente da 404", async ({ page }) => {
    await page.goto("/p/PB-000001");
    await expect(page).toHaveURL(/\/p\/PB-000001\/billetera/);
    const r = await page.goto("/p/PB-999999");
    expect(r?.status()).toBe(404);
  });
});

test.describe("Separación catálogo / panel", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL para probar el dominio separado");

  test("en el dominio público el panel y el login no existen", async ({ page }) => {
    for (const ruta of ["/panel", "/panel/articulos", "/ingresar", "/pendiente"]) {
      const r = await page.goto(ruta);
      expect(r?.status(), ruta).toBe(404);
    }
  });

  test("en el dominio del panel el catálogo redirige al público", async ({ page }) => {
    await page.goto(`${PANEL}/c/jugueteria`);
    const publico = new URL(process.env.E2E_URL ?? "http://localhost:3000").host;
    await expect(page).toHaveURL(new RegExp(`^https?://${publico.replace(/\./g, "\\.")}/c/jugueteria`));
    await page.goto(`${PANEL}/`);
    await expect(page).toHaveURL(/\/ingresar/);
  });
});

test.describe("Panel", () => {
  test("el admin entra con Google y ve el resumen", async ({ page }) => {
    await ingresarCon(page, ADMIN, "Pato");
    await expect(page).toHaveURL(/\/panel$/);
    await expect(page.getByText("Publicados")).toBeVisible();
    // en el celular, las herramientas (Usuarios, Historial, Precios…) están en "Más"
    await page.getByRole("link", { name: "Más" }).click();
    await expect(page.getByRole("link", { name: /Usuarios/ })).toBeVisible();
    await expect(page.getByRole("link", { name: /Historial/ })).toBeVisible();
  });

  test("una empleada nueva queda pendiente hasta que el admin la aprueba", async ({ browser }) => {
    const ctxE = await browser.newContext();
    const emp = await ctxE.newPage();
    await ingresarCon(emp, EMPLEADA, "Sofi");
    await expect(emp).toHaveURL(/\/pendiente/);
    await expect(emp.getByText("Tu acceso está pendiente")).toBeVisible();

    const ctxA = await browser.newContext();
    const adm = await ctxA.newPage();
    await ingresarCon(adm, ADMIN, "Pato");
    await ir(adm, "/panel/usuarios");
    await adm.locator(`li[data-email="${EMPLEADA}"]`).getByRole("button", { name: "Aprobar" }).click();
    await expect(adm.getByText("Usuario actualizado")).toBeVisible();

    await emp.reload();
    await emp.waitForLoadState("networkidle");
    await expect(emp).toHaveURL(/\/panel$/);
    // una empleada no ve Usuarios ni Historial (logs)…
    await emp.getByRole("link", { name: "Más" }).click();
    await expect(emp.getByRole("link", { name: /Precios/ })).toBeVisible();   // las herramientas de todos sí
    await expect(emp.getByRole("link", { name: /Usuarios/ })).toHaveCount(0);
    await expect(emp.getByRole("link", { name: /Historial/ })).toHaveCount(0);
    await emp.getByRole("link", { name: "Inicio" }).click();
    // …pero sí ve y carga costos; no puede eliminar definitivamente
    await emp.getByLabel("Código").fill("WIL225199");
    await emp.getByRole("button", { name: "Buscar" }).click();
    await expect(emp.getByTestId("resultado")).toContainText("costo");
    await emp.getByTestId("resultado").getByRole("link", { name: /Editar/ }).click();
    await emp.waitForLoadState("networkidle");
    await expect(emp.getByLabel("Precio Costo")).toBeVisible();
    await expect(emp.getByRole("button", { name: "Eliminar" })).toHaveCount(0);
    await ctxE.close();
    await ctxA.close();
  });

  test("escanear un código existente y marcarlo agotado", async ({ page }) => {
    await ingresarCon(page, ADMIN, "Pato");
    await page.getByLabel("Código").fill("WIL225199");
    await page.getByRole("button", { name: "Buscar" }).click();
    const r = page.getByTestId("resultado");
    await expect(r).toContainText("BILLETERA HOMBRE NAUTICA");
    await r.getByRole("button", { name: "Agotado" }).click();
    await expect(page.getByText("Actualizado ✔")).toBeVisible();
    await ir(page, "/p/PB-000001");
    await expect(page.getByText("Agotado").first()).toBeVisible();
  });

  test("código desconocido → artículo nuevo con foto y marca nueva → aparece en la web", async ({ page }) => {
    test.skip(FOTOS.length < 1, "Definí E2E_FOTOS con rutas de imágenes");
    await ingresarCon(page, ADMIN, "Pato");
    await page.getByLabel("Código").fill("7790000000017");
    await page.getByRole("button", { name: "Buscar" }).click();
    await page.getByRole("link", { name: /Crear artículo nuevo/ }).click();
    await expect(page.getByTestId("codigos")).toContainText("7790000000017");
    await page.getByLabel("Nombre *").fill("Auto de prueba e2e");
    // la marca se elige de la lista: si no está, «Marcas ↗» la carga (en otra pestaña)
    const marcas = await page.context().newPage();
    await marcas.goto(page.url().replace(/\/panel\/.*$/, "/panel/marcas"));
    await marcas.getByLabel("Nombre de la marca nueva").fill("Marca E2E");
    await marcas.getByRole("button", { name: "Agregar" }).click();
    await expect(marcas.getByText(/Marca «MARCA E2E» cargada/)).toBeVisible();
    await marcas.close();
    await page.reload();
    await page.getByLabel("Nombre *").fill("Auto de prueba e2e");
    await page.getByLabel("Marca").fill("marca e2");
    await page.getByRole("option", { name: "MARCA E2E" }).click();
    await page.getByLabel("Precio Venta").fill("12500");
    await page.getByLabel("Mostrar precio").check();
    await page.getByTestId("input-galeria").setInputFiles(FOTOS[0]!);
    await expect(page.getByText(/KB$/).first()).toBeVisible();
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();
    await expect(page).toHaveURL(/\/panel\/articulos\/[0-9a-f-]{36}$/);

    await ir(page, "/?q=auto%20de%20prueba%20e2e");
    const tarjeta = page.locator("article").first();
    await expect(tarjeta).toContainText("Auto de prueba e2e");
    await expect(tarjeta).toContainText("Marca E2E");
    await expect(tarjeta).toContainText("12.500");
    const src = await tarjeta.locator("img").getAttribute("src");
    expect(src).toMatch(/storage\/v1\/object\/public\/productos\/\d{4}-\d{2}\/.+-t\.webp$/);
    const foto = await page.request.get(src!);
    expect(foto.status()).toBe(200);
    expect((await foto.body()).length).toBeLessThan(60_000);
    // la foto queda cuadrada aunque la original no lo sea
    const lados = await page.evaluate(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    }, src!);
    expect(lados[0]).toBe(lados[1]);
  });

  test("duplicar un artículo (otro color) comparte la foto y los colores se ven en la web", async ({ page }) => {
    test.skip(FOTOS.length < 1, "Definí E2E_FOTOS con rutas de imágenes");
    await ingresarCon(page, ADMIN, "Pato");
    await ir(page, "/panel/articulos");
    await page.getByLabel("Buscar artículos").fill("auto de prueba e2e");
    await page.getByTestId("lista-articulos").getByRole("link").first().click();
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Duplicar" }).click();
    await expect(page.getByText(/Copia de PB-\d{6}/)).toBeVisible();
    await expect(page.getByLabel("Nombre *")).toHaveValue("AUTO DE PRUEBA E2E");
    await expect(page.getByTestId("codigos")).not.toContainText("7790000000017"); // los códigos no se copian
    await page.getByLabel("Nombre *").fill("Auto de prueba e2e azul");
    await page.getByLabel("Colores / modelos (opcional)").fill("azul, celeste");
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();

    await ir(page, "/?q=auto%20de%20prueba%20e2e");
    await expect(page.locator("article")).toHaveCount(2);
    const fotos = await page.locator("article img").evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).src));
    expect(fotos[0]).toBe(fotos[1]); // misma foto, no se subió dos veces
    await page.locator("article", { hasText: /azul/i }).getByRole("link", { name: /azul/i }).click();
    await expect(page.getByText("Colores / modelos", { exact: true })).toBeVisible();
    await expect(page.getByText("azul, celeste")).toBeVisible();
  });

  test("código de una lista de proveedor → nombre y precio sugerido completados", async ({ page }) => {
    await ingresarCon(page, ADMIN, "Pato");
    await ir(page, `/panel/articulos/nuevo?codigo=${process.env.E2E_CODIGO_LISTA ?? "ILU202226"}`);
    await expect(page.getByText(/Encontrado en la lista de/)).toBeVisible();
    await expect(page.getByLabel("Nombre *")).not.toHaveValue("");
    await expect(page.getByLabel("Precio Venta")).not.toHaveValue("");
  });

  test("autocompletar desde las listas al escribir el nombre", async ({ page }) => {
    await ingresarCon(page, ADMIN, "Pato");
    await ir(page, "/panel/articulos/nuevo");
    await page.getByLabel("Nombre *").fill("aromatizador textil");
    const sug = page.getByTestId("sugerencias");
    await expect(sug).toBeVisible();
    await sug.getByRole("button").first().click();
    await expect(page.getByLabel("Nombre *")).toHaveValue(/AROMATIZADOR/);
    await expect(page.getByTestId("codigos")).toContainText(/\w+/);
  });

  test("carga masiva: publica los que tienen nombre y marca el que falta", async ({ page }) => {
    test.skip(FOTOS.length < 3, "Definí E2E_FOTOS con 3 imágenes");
    await ingresarCon(page, ADMIN, "Pato");
    await ir(page, "/panel/masiva");
    await page.getByTestId("input-masiva").setInputFiles(FOTOS.slice(0, 3));
    await expect(page.locator('[data-estado="listo"]')).toHaveCount(3, { timeout: 20_000 });
    await page.getByLabel("Nombre del artículo 1").fill("Peluche masivo uno");
    await page.getByLabel("Nombre del artículo 2").fill("Peluche masivo dos");
    await page.getByLabel("Código del artículo 2").fill("7791111111116");
    await page.getByRole("button", { name: /Publicar 3 artículos/ }).click();
    await expect(page.locator('[data-estado="ok"]')).toHaveCount(2, { timeout: 45_000 });
    await expect(page.locator('[data-estado="error"]')).toContainText("Falta el nombre");
  });

  test("artículos: asignar marca en lote y filtrar", async ({ page }) => {
    await ingresarCon(page, ADMIN, "Pato");
    await ir(page, "/panel/articulos?f=sinmarca");
    const lista = page.getByTestId("lista-articulos");
    await expect(lista.locator("li").first()).toBeVisible();
    await lista.locator('input[type="checkbox"]').nth(0).check();
    await lista.locator('input[type="checkbox"]').nth(1).check();
    await page.getByTestId("barra-lote").getByLabel("Cambiar marca").selectOption({ label: "DURAVIT" });
    await expect(page.getByText("2 artículos actualizados ✔")).toBeVisible();
  });

  test("filtros «Sin código de barras» y «Sin foto» (y que el Inicio cuente lo mismo)", async ({ page }) => {
    await ingresarCon(page, ADMIN, "Pato");
    await ir(page, "/panel/articulos?f=sinbarras");
    const lista = page.getByTestId("lista-articulos");
    await expect(lista).toContainText(/Peluche masivo/i); // la carga masiva los crea sin código de barras

    // el número del Inicio es el mismo que muestra la lista al entrar
    await ir(page, "/panel");
    const tarjeta = page.getByRole("link", { name: /Sin foto/ });
    await expect(tarjeta).toContainText(/\d/);
    const n = Number((await tarjeta.textContent())!.replace(/\D/g, ""));
    await tarjeta.click();
    await expect(page.getByText(/^[\d.]+ artículos$/)).toHaveText(`${n.toLocaleString("es-AR")} artículos`);
  });

  test("el historial muestra quién hizo cada cambio", async ({ page }) => {
    await ingresarCon(page, ADMIN, "Pato");
    await ir(page, "/panel/historial");
    const h = page.getByTestId("historial");
    await expect(h).toContainText("Pato");
    await expect(h).toContainText("stock: disponible → agotado");

    // y en la ficha del artículo: cuándo se modificó y sus últimos cambios
    await h.getByRole("link").first().click();
    const c = page.getByTestId("cambios-articulo");
    await expect(c).toContainText("Última modificación el");
    await c.getByText(/Cambios de este artículo/).click();
    await expect(c).toContainText("Pato");
  });
});
