/**
 * Files in the crew chat: what may be sent, how a picture is made small, where
 * it is put, and how it is shown. The rules are the server's
 * (supabase_r110_chat_like_texting.sql); this says no sooner and in words.
 */
export const BUCKET = 'chat-files';
export const MAX_FILES = 10;
export const MAX_BYTES = 25 * 1024 * 1024;
const MAX_EDGE = 2048;
const LINK_SECONDS = 3600;

/** Kept the same as can_add_chat_file() on the server. */
const RUNS = /\.(apk|bat|chm|cmd|com|cpl|dll|exe|hta|htm|html|jar|js|jse|lnk|mjs|msi|msix|pif|ps1|reg|scr|sh|svg|vbe|vbs|wsf|xhtml)$/i;

/** The word for why a file cannot go, or '' when it can. */
export function whyNot(file) {
  if (RUNS.test(file.name || '')) return 'chatFileKind';
  if (file.size > MAX_BYTES) return 'chatFileBig';
  if (!file.size) return 'chatFileEmpty';
  return '';
}

/** A name that is safe in a path, with its ending kept. */
export function pathName(n, name) {
  // The ending first: "Договор.pdf" has nothing else a path can hold, and came
  // out as "pdf", a file no phone knew how to open.
  const [, stem, ending] = /^(.*?)(\.[A-Za-z0-9]{1,8})?$/s.exec(String(name || 'file').normalize('NFKD'));
  const tail = ending || '';
  const plain = stem.replace(/[^\w.-]+/g, '_').slice(tail.length - 80).replace(/^[._]+/, '');
  return n + '-' + (plain || 'file') + tail;
}

export function sizeText(bytes) {
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

export function lengthText(ms) {
  const s = Math.round((ms || 0) / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

/** How a file is shown. Only what every browser can draw is drawn. */
export function kindOf(type) {
  if (/^image\/(jpeg|png|gif|webp)$/.test(type || '')) return 'image';
  if (/^video\//.test(type || '')) return 'video';
  if (/^audio\//.test(type || '')) return 'audio';
  return 'file';
}

/**
 * A photo is drawn again at a sensible size before it leaves: a tenth of the
 * data, the right way up, and without the place it was taken, which phones
 * hide inside it. What cannot be drawn goes as it is, as a document.
 */
export async function prepare(file) {
  const asIs = { blob: file, name: file.name || 'file', type: file.type || 'application/octet-stream' };
  if (!/^image\//.test(file.type) || file.type === 'image/gif') return asIs;
  try {
    const pic = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(pic.width, pic.height));
    const w = Math.max(1, Math.round(pic.width * scale)), h = Math.max(1, Math.round(pic.height * scale));
    // A small screenshot stays sharp as it is.
    if (file.type === 'image/png' && scale === 1 && file.size < 1e6) return { ...asIs, w, h };
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const draw = canvas.getContext('2d');
    draw.fillStyle = '#fff'; // JPEG has no see-through
    draw.fillRect(0, 0, w, h);
    draw.drawImage(pic, 0, 0, w, h);
    pic.close?.();
    const blob = await new Promise(done => canvas.toBlob(done, 'image/jpeg', 0.85));
    if (!blob) return asIs;
    return { blob, name: asIs.name.replace(/\.\w+$/, '') + '.jpg', type: 'image/jpeg', w, h };
  } catch { return asIs; }
}

/** Links that open a stored file for an hour, asked for once each. */
export function createLinks(db) {
  const known = new Map(); // path -> { url, until }
  const fresh = path => { const k = known.get(path); return k && k.until > Date.now() ? k.url : null; };
  return {
    get: fresh,
    async fetch(paths) {
      const need = [...new Set(paths)].filter(p => !fresh(p));
      if (!need.length) return;
      const { data } = await db.storage.from(BUCKET).createSignedUrls(need, LINK_SECONDS);
      for (const d of data || []) {
        if (d.signedUrl) known.set(d.path, { url: d.signedUrl, until: Date.now() + (LINK_SECONDS - 600) * 1000 });
      }
    },
    clear: () => known.clear(),
  };
}

/** The link that saves the file under its own name instead of opening it. */
export const saveLink = (url, name) => url + (url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(name);

/** Records the microphone. stop() gives the file, or null when nothing was caught. */
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = ['audio/mp4', 'audio/webm', 'audio/ogg'].find(t => MediaRecorder.isTypeSupported(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : {});
  const parts = [], began = Date.now();
  rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); };
  rec.start();
  return {
    began,
    stop: () => new Promise(done => {
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const plain = (rec.mimeType || type || 'audio/webm').split(';')[0];
        const blob = new Blob(parts, { type: plain });
        const ext = plain.endsWith('mp4') ? 'm4a' : plain.endsWith('ogg') ? 'ogg' : 'webm';
        done(blob.size ? { blob, name: 'voice.' + ext, type: plain, ms: Date.now() - began } : null);
      };
      if (rec.state === 'inactive') rec.onstop(); else rec.stop();
    }),
  };
}
