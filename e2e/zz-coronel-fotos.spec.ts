import { expect, test, type Page, type Route } from "@playwright/test";
import { readFileSync } from "node:fs";

// Aviso de fotos nuevas en Coronel: los artículos sin foto se buscan en la web de Coronel (acá simulada,
// con datos inventados) y se avisa en el Inicio cuáles ya tienen foto allá.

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

const NOMBRE = `ARTICULO SIN FOTO DE PRUEBA ${n}`;

test.describe("Fotos nuevas en Coronel", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("revisa los sin foto, avisa en el Inicio y se puede descartar", async ({ page }) => {
    test.setTimeout(90_000);
    await page.route("https://190.123.89.13:8090/**", async (ruta) => {
      const conFoto = ruta.request().url().includes(`/artic2/ZZF/9${n}/`);
      const articulos = conFoto ? [{ art_codtex: "ZZF", art_codnum: `9${n}`, adi_codigo: "", adi_descri: "", art_descri: NOMBRE, art_codbarra: "",
        art_fabdescri: "", precio: 1000, precioInicial: "1000.0000", fotoArticulo: `https://imgcoronel.dyndns.org:70/f\\ZZF-9${n}.JPG` }] : [];
      await ruta.fulfill({ json: { total: articulos.length, articulos }, headers: { "Access-Control-Allow-Origin": "*" } });
    });
    await page.route("https://imgcoronel.dyndns.org:70/**", (r) => r.fulfill({ body: readFileSync(FOTO), contentType: "image/jpeg" }));

    await entrarComoAdmin(page);
    await page.goto(enPanel(`/panel/articulos/nuevo?codigo=ZZF9${n}`));
    await page.getByLabel("Nombre *").fill(NOMBRE);
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page.getByText(/Publicado ✔ PB-\d{6}/)).toBeVisible();

    await page.goto(enPanel("/panel/coronel/fotos"));
    await page.getByRole("button", { name: "Revisar ahora" }).click();
    await expect(page.getByText(/Se revisaron \d+ artículos sin foto: \d+ tienen foto en Coronel/)).toBeVisible({ timeout: 60_000 });
    const item = page.getByTestId("fotos-disponibles").locator("> li").filter({ hasText: NOMBRE });
    await expect(item).toContainText(`Coronel ZZF9${n}`);
    await expect(item.getByRole("img", { name: "Foto de Coronel" })).toHaveCount(1);

    // el Inicio avisa y lleva a la lista
    await page.goto(enPanel("/panel"));
    await expect(page.getByTestId("aviso-fotos-coronel")).toContainText(/Coronel tiene foto para \d+ artículos? que no tienen/);
    await page.getByTestId("aviso-fotos-coronel").click();
    await expect(item).toBeVisible();
    // el artículo muestra la foto de Coronel para copiarla y pegarla
    await item.getByRole("link", { name: "Abrir el artículo para pegar la foto" }).click();
    await expect(page.getByTestId("fotos-coronel")).toContainText(`Fotos de Coronel (ZZF9${n})`);

    // «No la quiero»: deja de avisar
    await page.goto(enPanel("/panel/coronel/fotos"));
    await item.getByRole("button", { name: "No la quiero" }).click();
    await expect(item).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("fotos-disponibles").locator("> li").filter({ hasText: NOMBRE })).toHaveCount(0);
  });
});
