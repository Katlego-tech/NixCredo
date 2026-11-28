import { chromium } from "@playwright/test";
const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
let checks = 0;
for (const width of [360, 390, 768, 1024, 1440]) {
  await page.setViewportSize({ width, height: 900 });
  for (const theme of ["dark", "light"]) {
    await page.goto("http://127.0.0.1:4173/shop");
    await page.evaluate((t) => {
      localStorage.setItem("nixcredo-theme", t);
    }, theme);
    for (const path of [
      "/shop",
      "/shop/customers/new",
      "/shop/iou/new",
      "/shop/iou/example",
      "/phone",
      "/r/example",
    ]) {
      await page.goto("http://127.0.0.1:4173" + path);
      await page.locator("h1").waitFor();
      const state = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > innerWidth,
        theme: document.documentElement.dataset.theme,
      }));
      if (state.overflow || state.theme !== theme)
        throw Error(JSON.stringify({ width, theme, path, state }));
      checks++;
    }
  }
}
await page.goto("http://127.0.0.1:4173/shop");
await page.getByRole("button", { name: "Switch to dark mode" }).click();
await page.reload();
if ((await page.locator("html").getAttribute("data-theme")) !== "dark")
  throw Error("Theme did not persist");
await page.screenshot({
  path: new URL("./verification-desktop.png", import.meta.url).pathname.slice(
    1,
  ),
  fullPage: true,
});
await page.setViewportSize({ width: 390, height: 844 });
await page.screenshot({
  path: new URL("./verification-mobile.png", import.meta.url).pathname.slice(1),
  fullPage: true,
});
await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
await page.context().setOffline(true);
await page.reload();
await page.locator("h1").waitFor();
if (errors.length) throw Error(errors.join("\n"));
console.log(
  `${checks} route/theme/viewport combinations passed; theme persistence and offline shell reload passed; no page errors.`,
);
await browser.close();
