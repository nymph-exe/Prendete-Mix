// Song names in any script: the cover placeholder shows the title's first letter whatever its script, and a pasted
// "Title - Artist" in Hangul or Cyrillic is read as a song in the page as in the unit tests.
const { launch } = require("./lib.js"); const B = process.env.URL || "http://localhost:8765/";
(async () => {
  const { browser, page, errs } = await launch(); const out = []; const say = (n, c, x) => out.push((c ? "ok   " : "FAIL ") + n + (c ? "" : "  " + JSON.stringify(x)));
  await page.goto(B); await page.waitForSelector(".pl, .empty", { timeout: 30000 });
  const ini = await page.evaluate(() => ["夜に駆ける", "좋은 날", "Группа крови", "¡Hola!", "...", "", "𠮷野家"].map(t => placeholder({ t, id: "x" }).textContent));
  say("cover placeholders show the first letter in any script", JSON.stringify(ini) === JSON.stringify(["夜", "좋", "Г", "H", "♪", "♪", "𠮷"]), ini);
  const songs = await page.evaluate(() => ["좋은 날 - 아이유", "música como Кино - Группа крови"].flatMap(t => Reader.read(t).references.map(x => x.title + " / " + x.artist)));
  say("Hangul and Cyrillic songs are read in the page", songs.includes("좋은 날 / 아이유") && songs.includes("Кино / Группа крови"), songs);
  console.log(out.join("\n")); console.log(errs.length ? errs.slice(0, 5).join("\n") : "no errors"); await browser.close();
})();
