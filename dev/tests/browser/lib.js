// Browser runs (Playwright + Chrome) against a local copy of the app: python3 -m http.server 8765 in the repo, then node <file>.
// PLAYWRIGHT = path to the playwright package, CHROME = the browser, URL = the app's address (default http://localhost:8765/).
const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
async function launch(o = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined, args: ["--ignore-certificate-errors", "--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, ignoreHTTPSErrors: true, isMobile: true, hasTouch: true }, o.ctx || {}));
  const errs = []; const watch = page => { page.on("pageerror", e => errs.push("pageerror: " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR|status of 4\d\d|status of 5\d\d/.test(m.text())) errs.push("console: " + m.text().slice(0, 300)); }); page.on("dialog", d => { errs.push("dialog: " + d.message()); d.dismiss(); }); };
  const page = await ctx.newPage(); watch(page);
  return { browser, ctx, page, errs, watch };
}
module.exports = { launch, URL: process.env.URL || "http://localhost:8765/" };
