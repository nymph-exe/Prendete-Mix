// Browser runs (Playwright + Chrome) against a local copy of the app: python3 -m http.server 8765 in the repo, then node <file>.
// PLAYWRIGHT = path to the playwright package, CHROME = the browser, URL = the app's address (default http://localhost:8765/).
// No local server? CHECKOUT=1 opens the published site but answers every request for one of its files from this checkout, so a
// branch's code runs at the real address (same origin, same storage rules) without publishing it. CHECKOUT_ROOT serves another
// folder instead (an older version checked out elsewhere, to compare with).
const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
async function launch(o = {}) {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined, proxy: process.env.HTTPS_PROXY ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" } : undefined, args: ["--ignore-certificate-errors", "--autoplay-policy=no-user-gesture-required"] });
  const ctx = await browser.newContext(Object.assign({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, ignoreHTTPSErrors: true, isMobile: true, hasTouch: true }, o.ctx || {}));
  const errs = []; const watch = page => { page.on("pageerror", e => errs.push("pageerror: " + e.message)); page.on("console", m => { if (m.type() === "error" && !/Failed to load resource|net::ERR|status of 4\d\d|status of 5\d\d|blocked by CORS policy/.test(m.text())) errs.push("console: " + m.text().slice(0, 300)); }); page.on("dialog", d => { errs.push("dialog: " + d.message()); d.dismiss(); }); };
  if (process.env.CHECKOUT === "1") await serveCheckout(ctx);
  const page = await ctx.newPage(); watch(page);
  return { browser, ctx, page, errs, watch };
}
const SITE = "https://nymph-exe.github.io/Prendete-Mix/";
const TYPES = { html: "text/html", js: "application/javascript", mjs: "application/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", webmanifest: "application/manifest+json", wasm: "application/wasm", onnx: "application/octet-stream" };
async function serveCheckout(ctx) {
  const fs = require("fs"), path = require("path"), ROOT = path.resolve(process.env.CHECKOUT_ROOT || path.resolve(__dirname, "../../.."));
  await ctx.route(SITE + "**", async r => { const rel = decodeURIComponent(new URL(r.request().url()).pathname.replace(/^\/Prendete-Mix\/?/, "")) || "index.html";
    const f = path.join(ROOT, rel); if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return r.continue();
    return r.fulfill({ status: 200, contentType: TYPES[path.extname(f).slice(1)] || "application/octet-stream", body: fs.readFileSync(f) }); });
}
module.exports = { launch, URL: process.env.URL || (process.env.CHECKOUT === "1" ? SITE : "http://localhost:8765/") };
