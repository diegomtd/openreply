import { strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";

const dependency = process.env.ANZOL_BROWSER_MODULE;
if (!dependency) throw new Error("Defina ANZOL_BROWSER_MODULE com o módulo Playwright do teste.");
const { chromium } = await import(pathToFileURL(dependency).href);
const browser = await chromium.launch();

try {
  for (const width of [390, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("http://127.0.0.1:3000/", { waitUntil: "load" });

    await page.getByRole("heading", { name: "Do comentário à venda no Direct.", exact: true }).waitFor();
    await page.getByRole("link", { name: "Testar uma venda" }).click();
    await page.getByLabel("Comentário na publicação").fill("Qual é o endereço?");
    const run = page.getByRole("button", { name: "Testar", exact: true });
    await run.click();
    await page.getByText("Nenhuma DM simulada.", { exact: false }).waitFor();

    await page.getByLabel("Comentário na publicação").fill("Quero o CATALOGO!");
    await run.click();
    await page.getByRole("button", { name: "Quero ver os modelos", exact: true }).click();
    await page.getByText("Coleção da semana · Respondeu no Direct").waitFor();

    await page.getByRole("button", { name: "Janela fechada", exact: true }).click();
    await page.getByText("Tarefa criada na simulação.", { exact: false }).waitFor();
    await page.getByRole("button", { name: "Janela aberta", exact: true }).click();
    await page.getByText("Mensagem agendada na simulação", { exact: false }).waitFor();

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1), false,
      "A página não deve produzir rolagem horizontal em " + width + "px.");
    await page.getByRole("heading", { name: "Comece com um perfil." }).waitFor();
    assert.deepEqual(errors, []);
    console.log("Demonstração validada em Chromium: " + width + "px");
    await context.close();
  }
} finally {
  await browser.close();
}
