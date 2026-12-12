/**
 * How high the land is above the sea at one place, in metres.
 *
 * Google's 3D map aims its camera at a height above the sea, so a camera aimed
 * at zero looks past a yard on higher ground. The figure comes from the public
 * Terrain Tiles on AWS (Mapzen/Tilezen, free, no key), one 256px image whose
 * colours are the height. Only a map square about a mile wide is asked for,
 * never the address. 0 when it can't be had: a slightly low picture is better
 * than none.
 */
const ZOOM = 14;

/** Which tile and which pixel in it hold a place. */
export function heightPixel(lat, lon) {
  const n = 2 ** ZOOM, rad = lat * Math.PI / 180;
  const x = (lon + 180) / 360 * n;
  const y = (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n;
  return { tx: Math.floor(x), ty: Math.floor(y), px: Math.floor((x % 1) * 256), py: Math.floor((y % 1) * 256) };
}

/** The "terrarium" colour code. Anything off the planet is no answer. */
export function heightOf(r, g, b) {
  const m = r * 256 + g + b / 256 - 32768;
  return m > -450 && m < 9000 ? m : 0;
}

export async function groundHeight(lat, lon, waitMs = 4000) {
  try {
    const { tx, ty, px, py } = heightPixel(lat, lon);
    const r = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${tx}/${ty}.png`,
      { signal: AbortSignal.timeout(waitMs) });
    if (!r.ok) return 0;
    // No colour correction: the numbers are the colours exactly as stored.
    const img = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    const g = c.getContext('2d');
    g.drawImage(img, px, py, 1, 1, 0, 0, 1, 1);
    return heightOf(...g.getImageData(0, 0, 1, 1).data);
  } catch (_) {
    return 0;
  }
}
