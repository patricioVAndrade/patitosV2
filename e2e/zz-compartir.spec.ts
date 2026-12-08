import { expect, test, type Page } from "@playwright/test";

// Compartir un artículo: botón en la tienda (imagen + link, WhatsApp, Facebook, copiar) y la
// vista previa del link (etiquetas Open Graph + tarjeta JPG que se prepara desde el panel).
// Corre después de flujo-completo.spec.ts (mismos datos de ejemplo).

const PANEL = process.env.E2E_ADMIN_URL ?? "";

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

/** Link de un artículo con foto de la tienda */
async function unArticuloConFoto(page: Page): Promise<string> {
  await page.goto("/c/jugueteria");
  const tarjeta = page.locator("article").filter({ has: page.locator('img[src*="/storage/"]') }).first();
  return (await tarjeta.locator("a").first().getAttribute("href"))!;
}

const meta = (page: Page, propiedad: string) => page.locator(`meta[property="${propiedad}"], meta[name="${propiedad}"]`).first().getAttribute("content");

test.describe.configure({ mode: "serial" });

test.describe("Compartir", () => {
  test("la ficha tiene la vista previa para links", async ({ page }) => {
    await page.goto(await unArticuloConFoto(page));
    expect(await meta(page, "og:title")).toBeTruthy();
    expect(await meta(page, "og:description")).toMatch(/Consultá disponibilidad/);
    expect(await meta(page, "og:url")).toMatch(/^http.*\/p\/PB-\d+\//);
    expect(await meta(page, "og:site_name")).toBe("Patito's Bebe");
    expect(await meta(page, "og:image")).toMatch(/\/storage\/v1\/object\/public\/productos\//);
    expect(await meta(page, "twitter:card")).toBe("summary_large_image");
    // la portada usa la tarjeta general del local
    await page.goto("/");
    expect(await meta(page, "og:image")).toMatch(/\/og\.jpg$/);
    expect((await page.request.get("/og.jpg")).headers()["content-type"]).toMatch(/image\/jpeg/);
  });

  test("botón Compartir: imagen con el link, WhatsApp, Facebook y copiar", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(await unArticuloConFoto(page));
    const sku = (await page.getByText(/Código del artículo: PB-\d+/).textContent())!.match(/PB-\d+/)![0];
    const canonico = (await meta(page, "og:url"))!;

    await page.getByRole("button", { name: "Compartir", exact: true }).click();
    const dialogo = page.getByRole("dialog", { name: "Compartir" });
    await expect(dialogo.getByTestId("imagen-compartir")).toBeVisible({ timeout: 20_000 });
    await dialogo.getByRole("radio", { name: "Historia / estado" }).click();
    await expect(dialogo.getByTestId("imagen-compartir")).toBeVisible({ timeout: 20_000 });
    await expect(dialogo.getByRole("link", { name: "Imagen" })).toHaveAttribute("download", `patitos-${sku}-historia.jpg`);

    const wa = new URL((await dialogo.getByRole("link", { name: "WhatsApp" }).getAttribute("href"))!);
    expect(wa.hostname).toBe("wa.me");
    expect(wa.searchParams.get("text")).toContain(canonico);
    const fb = new URL((await dialogo.getByRole("link", { name: "Facebook" }).getAttribute("href"))!);
    expect(fb.searchParams.get("u")).toBe(canonico);

    await dialogo.getByRole("button", { name: "Copiar link" }).click();
    await expect(dialogo.getByRole("button", { name: "Copiado" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(canonico);
    await expect(dialogo).toContainText("sticker «Enlace»");
  });

  test.describe("con el panel", () => {
    test.skip(!PANEL, "Definí E2E_ADMIN_URL");

    test("preparar las vistas previas y que la ficha use la tarjeta", async ({ page }) => {
      await entrarComoAdmin(page);
      await page.goto(`${PANEL}/panel/revisar?ver=faltan`);
      const aviso = page.getByTestId("preparar-tarjetas");
      await expect(aviso).toContainText("sin vista previa para links");
      await aviso.getByRole("button", { name: "Preparar vistas previas" }).click();
      await expect(page.getByText(/vistas previas listas/)).toBeVisible({ timeout: 60_000 });
      await expect(aviso).toHaveCount(0);

      await page.goto(await unArticuloConFoto(page));
      const imagen = (await meta(page, "og:image"))!;
      expect(imagen).toMatch(/\/productos\/tarjetas\/[0-9a-f-]{36}-[0-9a-f]{8}\.jpg$/);
      expect(await meta(page, "og:image:width")).toBe("1200");
      const r = await page.request.get(imagen);
      expect(r.ok()).toBe(true);
      expect(r.headers()["content-type"]).toMatch(/image\/jpeg/);
    });

    test("compartir desde el editor: link escrito en la imagen y accesos directos", async ({ page }) => {
      await entrarComoAdmin(page);
      await page.goto(`${PANEL}/panel/articulos`);
      await page.waitForLoadState("networkidle");
      await page.locator('a[href^="/panel/articulos/"]:not([href$="/nuevo"])').first().click();
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Compartir" }).click();
      await expect(page.getByTestId("imagen-compartir")).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole("link", { name: "WhatsApp" })).toHaveAttribute("href", /^https:\/\/wa\.me\/\?text=/);
      await expect(page.getByRole("link", { name: "Facebook" })).toHaveAttribute("href", /facebook\.com\/sharer/);
    });
  });
});
