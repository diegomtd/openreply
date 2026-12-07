import { strict as assert } from "node:assert";
import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dependency = process.env.ANZOL_BROWSER_MODULE;
if (!dependency) throw new Error("Defina ANZOL_BROWSER_MODULE com o módulo Playwright do teste.");
const capture = process.env.ANZOL_BROWSER_CAPTURE;
if (capture) await mkdir(capture, { recursive: true });

const media = {
  desktop: (await stat("public/landing/boia-desktop.webp")).size,
  mobile: (await stat("public/landing/boia-mobile.webp")).size,
  water: (await stat("public/landing/sob-a-agua.webp")).size,
};
assert.ok(media.mobile < 55_000, "A abertura no celular deve ficar abaixo de 55 KB.");
assert.ok(media.desktop + media.water < 180_000, "A arte da história no desktop deve ficar abaixo de 180 KB.");
console.log("Arte da história: " + media.mobile + " bytes no celular e " + (media.desktop + media.water) + " no desktop.");

const { chromium } = await import(pathToFileURL(dependency).href);
const browser = await chromium.launch();
const baseUrl = "http://127.0.0.1:3000/";

async function seek(page, id, index) {
  await page.locator("#" + id).evaluate((element) => {
    const top = element.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.42;
    window.scrollTo({ top, behavior: "instant" });
  });
  await page.waitForFunction(
    (current) => document.querySelector("[data-story-stage]").dataset.storyStage === String(current),
    index,
  );
}

try {
  for (const width of [390, 768, 1280]) {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    await context.addInitScript(() => {
      const BrowserAudioContext = window.AudioContext;
      window.anzolAudioContexts = 0;
      window.AudioContext = class extends BrowserAudioContext {
        constructor(...parameters) {
          super(...parameters);
          window.anzolAudioContexts++;
        }
      };
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(baseUrl, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);

    await page.getByRole("heading", { name: "Quantas vendas ficaram sem resposta no seu Direct?", exact: true }).waitFor();
    const art = await page.evaluate(() => Array.from(document.images, (element) => element.currentSrc).filter((url) => url.includes("/landing/boia")));
    assert.equal(art.length, 1);
    assert.ok(art[0].endsWith(width <= 680 ? "/boia-mobile.webp" : "/boia-desktop.webp"));

    if (capture && width !== 768) {
      await page.screenshot({ path: join(capture, "abertura-" + width + ".png"), animations: "disabled" });
    }
    await page.getByRole("link", { name: "Veja uma venda acontecer" }).click();
    const stage = page.locator("[data-story-stage]");
    const sound = page.getByRole("button", { name: "Ativar som" });
    assert.equal(await sound.getAttribute("aria-pressed"), "false");
    assert.equal(await page.evaluate(() => window.anzolAudioContexts), 0);
    await sound.click();
    const mute = page.getByRole("button", { name: "Silenciar" });
    await mute.waitFor();
    assert.equal(await mute.getAttribute("aria-pressed"), "true");
    assert.equal(await page.evaluate(() => window.anzolAudioContexts), 1);
    await mute.click();
    assert.equal(await sound.getAttribute("aria-pressed"), "false");

    if (width > 800) {
      assert.equal(await stage.evaluate((element) => getComputedStyle(element).position), "sticky");
      for (const [id, index] of [["comentario", 0], ["direct", 1], ["funil", 2], ["retorno", 3], ["direct", 1]]) {
        await seek(page, id, index);
        if (capture && index === 2) {
          await stage.screenshot({ path: join(capture, "kanban-desktop.png"), animations: "disabled" });
        }
      }
      await stage.getByText("Resposta recebida", { exact: true }).waitFor();
    } else {
      assert.equal(await stage.isVisible(), false);
      assert.equal(await page.locator("#funil").getByText("Funil da loja").isVisible(), true);
      if (capture && width === 390) {
        await page.locator("#funil").screenshot({ path: join(capture, "kanban-celular.png"), animations: "disabled" });
      }
    }

    await page.getByRole("link", { name: "Ir para o simulador" }).click();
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
    assert.equal(await page.getByRole("link", { name: "Acessar o Anzol" }).first().getAttribute("href"), "/login");
    assert.deepEqual(errors, []);
    console.log("História e demonstração validadas em Chromium: " + width + "px");
    await context.close();
  }

  const reduced = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    reducedMotion: "reduce",
  });
  const page = await reduced.newPage();
  await page.goto(baseUrl, { waitUntil: "load" });
  assert.equal(await page.locator("[data-story-stage]").isVisible(), false);
  assert.equal(await page.locator("#retorno").getByText("Retorno para Marina").isVisible(), true);
  console.log("As quatro cenas também funcionam com movimento reduzido.");
  await reduced.close();
} finally {
  await browser.close();
}
