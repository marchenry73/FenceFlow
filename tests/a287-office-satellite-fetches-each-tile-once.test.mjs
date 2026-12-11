// a287 -- THE OFFICE'S SATELLITE OVERLAY FETCHES EACH MAP TILE ONCE, AND NEVER
// DRAWS ON THE LAST PROPERTY'S MAP.
//
//   node --test tests/a287-office-satellite-fetches-each-tile-once.test.mjs
//
// WHY THIS EXISTS. website/dashboard.html's satDraw() cleared the canvas and
// asked quote-map for every tile in view (~20) on every redraw, i.e. every
// corner placed, undo, arrow nudge and drag step, and only drew the line once
// the last tile came back. The map blanked on each click, a drag flickered,
// and an older redraw's tiles could land on a newer one (after a zoom: the
// old zoom's tiles under the new line). quote-map may be backed by paid
// imagery. Separately, openSatellite() kept the previous job's centre when the
// next job had no address (or it could not be found), so a click there
// dropped points on the OLD property's map and Save wrote them to the new job.
//
// WHAT IT CHECKS (satDraw / satTile / satQueuePaint run for real in a vm):
//   1. A first draw asks for each tile once and draws the line straight away;
//      a second draw of the same view asks for nothing.
//   2. Tiles that arrive later trigger ONE coalesced redraw that paints them.
//   3. A failed tile is not refetched on every redraw; opening the overlay
//      forgets failures (source check).
//   4. The cache is capped, oldest first.
//   5. With no place, satDraw fetches nothing, and the canvas ignores clicks;
//      openSatellite forgets the last centre before it looks this one up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

function region(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, `missing: ${from}`);
  const j = html.indexOf(to, i + from.length);
  assert.ok(j > i, `missing end: ${to}`);
  return html.slice(i, j);
}
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const projSrc = region("function satWorld(", "function satFeetPerPx(");
const cacheSrc = region("const SAT_TILES = new Map();", "function satOverlayDraw(g){");
const openSrc = code(region("async function openSatellite(){", "/* THE 3D STUDIO"));
const wireSrc = code(region("function satWire(){", "$('satUndo')"));

function harness({ cap } = {}) {
  const images = [];
  const frames = [];
  const drawn = [];
  const calls = { overlay: 0, summary: 0 };
  class FakeImage {
    constructor() { images.push(this); this.src = ""; }
  }
  const g = {
    clearRect() { drawn.length = 0; },
    drawImage(img, x, y) { drawn.push({ src: img.src, x, y }); },
  };
  const ctx = vm.createContext({
    Image: FakeImage,
    Map, Math, Number, encodeURIComponent,
    SUPA_URL: "https://example.invalid",
    window: { FENCEFLOW_CONFIG: { SUPABASE_KEY: "anon" } },
    requestAnimationFrame: (fn) => frames.push(fn),
    $: (id) => id === "satCanvas"
      ? { getContext: () => g }
      : { classList: { contains: () => true } },
    satOverlayDraw: () => { calls.overlay++; },
    satWriteSummary: () => { calls.summary++; },
    SAT: { z: 20, cLat: 27.95, cLon: -82.46, W: 840, H: 520 },
  });
  let src = projSrc + "\n" + cacheSrc;
  if (cap) src = src.replace(/const SAT_TILE_CAP = \d+;/, `const SAT_TILE_CAP = ${cap};`);
  // `const`/`let` stay script-local in a vm; expose what the test pokes at.
  src += "\nglobalThis.__tiles = SAT_TILES;";
  vm.runInContext(src, ctx);
  const runFrames = () => { const f = frames.splice(0); f.forEach((fn) => fn()); return f.length; };
  return { ctx, images, frames, drawn, calls, runFrames, tiles: ctx.__tiles };
}

test("a redraw of the same view fetches nothing and draws the line at once", () => {
  const h = harness();
  h.ctx.satDraw();
  const first = h.images.length;
  // 840x520 -> (ceil(840/256)+1) x (ceil(520/256)+1) = 5 x 4.
  assert.equal(first, 20, "a view is 5x4 tiles");
  assert.equal(new Set(h.images.map((i) => i.src)).size, 20, "each tile asked for once");
  assert.ok(h.images.every((i) => /action=tile&z=20&y=\d+&x=\d+&apikey=anon$/.test(i.src)));
  assert.equal(h.calls.overlay, 1, "the line is drawn without waiting for tiles");
  for (let n = 0; n < 5; n++) h.ctx.satDraw();   // clicks, undo, nudges
  assert.equal(h.images.length, first, "a redraw asked quote-map for tiles again");
  assert.equal(h.calls.overlay, 6);
});

test("tiles that arrive later paint in one coalesced redraw", () => {
  const h = harness();
  h.ctx.satDraw();
  assert.equal(h.drawn.length, 0);
  h.images.forEach((img) => img.onload());
  assert.equal(h.frames.length, 1, "20 tile loads should queue ONE repaint");
  assert.equal(h.runFrames(), 1);
  assert.equal(h.drawn.length, 20, "the repaint draws every loaded tile");
  assert.equal(h.calls.overlay, 2, "and the line over them");
  // Panned by half a tile: shared tiles come from the cache.
  h.ctx.SAT.cLon += 0.0003;
  const before = h.images.length;
  h.ctx.satDraw();
  assert.ok(h.images.length - before <= 4, "a small pan should only fetch the new edge");
});

test("a failed tile is not refetched on every redraw; opening forgets failures", () => {
  const h = harness();
  h.ctx.satDraw();
  h.images[0].onerror();
  h.ctx.satDraw(); h.ctx.satDraw();
  assert.equal(h.images.length, 20, "a broken tile was asked for again on a redraw");
  assert.match(openSrc, /for\s*\(const \[k, t\] of SAT_TILES\) if\s*\(t\.failed\) SAT_TILES\.delete\(k\);/,
    "openSatellite should give failed tiles another chance");
});

test("the tile cache is capped, oldest first", () => {
  const h = harness({ cap: 25 });
  h.ctx.satDraw();                    // 20 tiles at z20
  h.ctx.SAT.z = 21; h.ctx.satDraw();  // 20 more at z21
  assert.equal(h.tiles.size, 25);
  const keys = [...h.tiles.keys()];
  assert.ok(keys.slice(-20).every((k) => k.startsWith("21/")), "newest tiles kept");
  assert.ok(keys.slice(0, 5).every((k) => k.startsWith("20/")), "oldest z20 tiles evicted first");
  const real = cacheSrc.match(/const SAT_TILE_CAP = (\d+);/);
  assert.ok(real && Number(real[1]) >= 40, "the cap must hold at least two views");
});

test("with no place there is no map, and a click drops nothing", () => {
  const h = harness();
  h.ctx.SAT.cLat = null; h.ctx.SAT.cLon = null;
  h.ctx.satDraw();
  assert.equal(h.images.length, 0, "no place: no tile requests (NaN URLs)");
  assert.equal(h.calls.overlay, 0);
  assert.equal(h.calls.summary, 1, "the summary still resets");
  // openSatellite forgets the old centre BEFORE the address lookup can bail out.
  const reset = openSrc.indexOf("SAT.cLat = SAT.cLon = null;");
  assert.ok(reset >= 0, "openSatellite keeps the last property's centre");
  assert.ok(reset < openSrc.indexOf("satNoAddressErr"), "reset must come before the no-address return");
  assert.ok(reset < openSrc.indexOf("satNotPlacedErr"), "reset must come before the not-found return");
  assert.match(wireSrc, /'pointerdown', e => \{\s*if\(!satHasPlace\(\)\) return;/);
  assert.match(wireSrc, /if\(!wasDrag && satHasPlace\(\)\)\{/);
  assert.match(code(html.slice(html.indexOf("const SAT = {"), html.indexOf("const SAT = {") + 200)),
    /cLat:null, cLon:null/, "SAT should start with no place");
});
