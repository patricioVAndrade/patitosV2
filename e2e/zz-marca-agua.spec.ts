import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

// Marca de agua: las fotos cargadas antes se marcan desde el panel; las nuevas la llevan solas.
// La pública (con marca) y la original (privada, sin marca) quedan con el mismo nombre.

const PANEL = process.env.E2E_ADMIN_URL ?? "";
const SITIO = process.env.E2E_SITIO_URL ?? "http://localhost:3000";
const STORAGE = path.resolve("e2e/.tmp/storage");
const ORIGINALES = path.resolve("e2e/.tmp/storage-originales");

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

/** Rutas de las fotos grandes que muestra la página de un artículo. */
async function fotosDeLaPagina(page: Page): Promise<string[]> {
  const srcs = await page.locator("img").evaluateAll((imgs) => imgs.map((i) => (i as HTMLImageElement).src));
  return srcs.filter((s) => s.includes("/object/public/productos/") && /-f/.test(s))
    .map((s) => decodeURIComponent(s.split("/object/public/productos/")[1]!));
}

test.describe("Marca de agua", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("las fotos de antes se marcan desde el panel y la original queda aparte", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/marca-agua`);
    const caja = page.getByTestId("marca-agua");
    await expect(caja).not.toContainText("Contando");
    // con la base recién cargada están las fotos de la migración, sin marca
    await expect(caja).toContainText(/fotos? cargadas? antes|Todas las fotos tienen la marca/);
    const boton = caja.getByRole("button", { name: "Poner la marca de agua a todas" });
    if (await boton.isVisible()) await boton.click();
    await expect(caja).toContainText("Todas las fotos tienen la marca de agua", { timeout: 120_000 });

    // la página muestra la versión con marca, distinta de la original que quedó guardada aparte
    // (el primer artículo con foto que aparezca en el catálogo)
    await page.goto(`${SITIO}/`);
    const links = [...new Set(await page.locator('a[href^="/p/"]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href")!)))];
    let fotos: string[] = [];
    for (const href of links.slice(0, 15)) {
      await page.goto(`${SITIO}${href}`);
      fotos = await fotosDeLaPagina(page);
      if (fotos.length) break;
    }
    expect(fotos.length).toBeGreaterThan(0);
    for (const r of fotos) {
      expect(r).toMatch(/-m\.(webp|jpg)$/);
      const publica = fs.readFileSync(path.join(STORAGE, r));
      const original = fs.readFileSync(path.join(ORIGINALES, r));
      expect(publica.equals(original)).toBe(false);
      // y la vieja sin marca ya no está en la parte pública
      expect(fs.existsSync(path.join(STORAGE, r.replace(/-m\.(webp|jpg)$/, ".$1")))).toBe(false);
    }

    // la original no se puede bajar sin ser del personal
    const r = fotos[0]!;
    const sinSesion = await page.request.get(`${process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54321"}/storage/v1/object/originales/${r}`);
    expect(sinSesion.ok()).toBe(false);
  });

  test("una foto nueva se sube con marca y su original", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/articulos/nuevo`);
    await page.getByLabel("Nombre *").fill(`MARCA DE AGUA NUEVA ${Date.now().toString().slice(-6)}`);
    await page.getByTestId("input-galeria").setInputFiles("e2e/fotos/juguete2.jpg");
    await expect(page.getByText(/KB$/).first()).toBeVisible();
    await page.getByRole("button", { name: "Publicar" }).click();
    await expect(page).toHaveURL(/\/panel\/articulos\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    // en el panel se ve la miniatura; la grande con marca y su original están guardadas
    const nombres = fs.readdirSync(ORIGINALES, { recursive: true }).map(String).filter((f) => /-f-m\.(webp|jpg)$/.test(f));
    expect(nombres.length).toBeGreaterThan(0);
    const ultimo = nombres.sort((a, b) => fs.statSync(path.join(ORIGINALES, b)).mtimeMs - fs.statSync(path.join(ORIGINALES, a)).mtimeMs)[0]!;
    expect(fs.existsSync(path.join(STORAGE, ultimo))).toBe(true);
    expect(fs.readFileSync(path.join(STORAGE, ultimo)).equals(fs.readFileSync(path.join(ORIGINALES, ultimo)))).toBe(false);
  });
});
