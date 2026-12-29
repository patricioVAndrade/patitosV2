import { expect, test, type Page } from "@playwright/test";

// Navidad y Reyes: decoración prendida desde el panel, aviso de horarios, cartita para Papá Noel
// (con deseos del catálogo y escritos) y el resumen de lo que piden.
// Corre al final: cambia la temporada de la web.

const PANEL = process.env.E2E_ADMIN_URL ?? "";

async function entrarComoAdmin(page: Page) {
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");
}

type Modo = "Por fechas" | "Siempre" | "Apagada";
async function temporada(page: Page, modos: { navidad: Modo; reyes: Modo }, aviso?: string) {
  await page.goto(`${PANEL}/panel/web`);
  for (const cual of ["navidad", "reyes"] as const) {
    await page.getByTestId(`temporada-${cual}`).getByRole("radio", { name: new RegExp(`^${modos[cual]}`) }).click();
  }
  if (aviso !== undefined) await page.getByLabel(/^Texto/).fill(aviso);
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText(/Guardado ✔/)).toBeVisible();
}

const deseo = `una bici celeste ${Date.now().toString().slice(-5)}`;

test.describe.configure({ mode: "serial" });

test.describe("Navidad", () => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");

  test("se prende desde el panel, con el aviso de horarios", async ({ page }) => {
    await entrarComoAdmin(page);
    await temporada(page, { navidad: "Siempre", reyes: "Por fechas" }, "24 y 31 abrimos de 9 a 13 h");
    await page.goto("/");
    await expect(page.getByTestId("aviso-web")).toContainText("24 y 31 abrimos de 9 a 13 h");
    await expect(page.getByRole("heading", { level: 1, name: "¡Está llegando Papá Noel!" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Lo nuevo para Navidad" })).toBeVisible();
    await page.getByRole("link", { name: "Escribir mi cartita" }).click();
    await expect(page).toHaveURL(/\/cartita$/);
  });

  test("cartita: lo que no está en la web y lo del catálogo", async ({ page }) => {
    // una búsqueda sin resultados lleva a la cartita con eso ya escrito
    await page.goto(`/?q=${encodeURIComponent(deseo)}`);
    await page.getByRole("link", { name: /Pedíselo a Papá Noel/ }).click();
    await expect(page.getByTestId("deseos")).toContainText(deseo);

    await page.getByLabel("Me llamo").fill("Tomi");
    await page.getByLabel("Escribí lo que quieras pedir").fill("un perrito de peluche");
    await page.getByRole("button", { name: "Sumar" }).click();
    await page.getByLabel("…o elegilo del catálogo").fill("pelota");
    await page.getByTestId("resultados-cartita").locator("button").first().click();
    await expect(page.getByTestId("deseos").locator("li")).toHaveCount(3);

    await page.getByRole("button", { name: "¡Lista! Ver mi cartita" }).click();
    await expect(page.getByTestId("imagen-cartita")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("link", { name: "Descargar" })).toHaveAttribute("download", /^cartita-papa-noel-tomi\.jpg$/);
    const wa = decodeURIComponent((await page.getByRole("link", { name: "¿Lo tienen?" }).getAttribute("href")) ?? "");
    expect(wa).toContain("cartita para Papá Noel de Tomi");
    expect(wa).toContain(deseo);
    expect(wa).toMatch(/Cód: PB-\d+\)\nhttps?:\/\/\S+\/p\/PB-\d+/);
  });

  test("el panel muestra lo que piden y no está en la web", async ({ page }) => {
    await entrarComoAdmin(page);
    await page.goto(`${PANEL}/panel/cartitas`);
    // lo escrito parecido se agrupa (si la prueba corrió antes, «una bici celeste» ya puede estar con otro número)
    await expect(page.getByTestId("cartitas-textos")).toContainText(/una bici celeste \d+/);
    await expect(page.getByTestId("cartitas-textos")).toContainText("un perrito de peluche");
    await expect(page.getByTestId("mas-pedidos")).toContainText(/pelota/i);
    const [excel] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /Descargar Excel/ }).click()]);
    expect(excel.suggestedFilename()).toMatch(/\.xlsx$/);
  });

  test("Reyes: portada, cartita y lo de Navidad oculto", async ({ page }) => {
    await entrarComoAdmin(page);
    await temporada(page, { navidad: "Apagada", reyes: "Siempre" }, "");
    await expect(page.getByTestId("hoy-se-ve")).toContainText("Reyes");
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "¡Ya vienen los Reyes Magos!" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Lo nuevo para Reyes" })).toBeVisible();
    await expect(page.getByText(/Navidad|Papá Noel/)).toHaveCount(0);
    await page.getByRole("link", { name: "Escribir mi cartita" }).click();
    await expect(page.getByText("Queridos Reyes Magos:")).toBeVisible();
    await page.getByLabel("Me llamo").fill("Tomi");
    await page.getByLabel("Escribí lo que quieras pedir").fill("un camello de peluche");
    await page.getByRole("button", { name: "Sumar" }).click();
    await page.getByRole("button", { name: "¡Lista! Ver mi cartita" }).click();
    await expect(page.getByTestId("imagen-cartita")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("link", { name: "Descargar" })).toHaveAttribute("download", "cartita-reyes-magos-tomi.jpg");
    const wa = decodeURIComponent((await page.getByRole("link", { name: "¿Lo tienen?" }).getAttribute("href")) ?? "");
    expect(wa).toContain("cartita para los Reyes Magos de Tomi");
  });

  test("apagada: la web vuelve a la normalidad", async ({ page }) => {
    await entrarComoAdmin(page);
    await temporada(page, { navidad: "Apagada", reyes: "Apagada" }, "");
    await page.goto("/");
    await expect(page.getByTestId("aviso-web")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "¡Está llegando Papá Noel!" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Recién llegados" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Cartita/ })).toHaveCount(0);
    await page.goto("/cartita"); // sin temporada no hay cartita: va al inicio
    await expect(page).toHaveURL(/\/$/);
    await temporada(page, { navidad: "Por fechas", reyes: "Por fechas" });
  });
});
