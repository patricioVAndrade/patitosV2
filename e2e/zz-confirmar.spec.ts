import { expect, test } from "@playwright/test";

// Las confirmaciones del panel no dependen de window.confirm: hay navegadores del celular que lo bloquean
// y contestan «no» sin mostrar nada (parecía que el botón de Cargar no andaba).

const PANEL = process.env.E2E_ADMIN_URL ?? "";

test("con los carteles del navegador bloqueados, igual pregunta y hace lo que se confirma", async ({ page }) => {
  test.skip(!PANEL, "Definí E2E_ADMIN_URL");
  await page.addInitScript(() => { window.confirm = () => false; });
  await page.goto(`${PANEL}/panel`);
  await page.getByRole("button", { name: "Ingresar con Google" }).click();
  await page.getByLabel("Email").fill("pato08070@gmail.com");
  await page.getByLabel("Nombre").fill("Pato");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.waitForLoadState("networkidle");

  await page.goto(`${PANEL}/panel/cobrar`);
  await page.getByRole("button", { name: "+ Varios (sin código)" }).click();
  await page.getByLabel(/Monto/).first().fill("1500");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("modo")).not.toHaveText(/vac/i);

  const vaciar = page.getByRole("button", { name: "Vaciar", exact: true });
  await vaciar.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(vaciar).toBeVisible(); // sigue la cuenta
  await vaciar.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Sí, seguir" }).click();
  await expect(vaciar).toHaveCount(0);
});
