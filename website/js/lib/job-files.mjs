/**
 * Photos and documents added to a job from the office.
 *
 * A photo is two things: the file in the job-files bucket, and a row in
 * job_photos. The phones find a picture by its row, so a file without one is
 * seen in the office only. The file goes first: a row that points at nothing
 * would be a broken picture on every phone.
 *
 * A document is the file alone, in a folder of its own. It gets no row, because
 * a phone shows every row as a picture.
 */
import { pathName, prepare, whyNot } from './chat-files.mjs';

export const JOB_BUCKET = 'job-files';
/** The phone's PhotoKind, the plain one first. */
export const PHOTO_KINDS = ['JOBSITE', 'BEFORE', 'AFTER'];

/** What was picked, each with the name it keeps however often it is tried. */
export const asItems = (files, kind) => [...files].map(file => ({
  file, kind: PHOTO_KINDS.includes(kind) ? kind : 'JOBSITE', id: crypto.randomUUID(),
  name: file.name || 'file', state: 'waiting', why: '' }));

/** The name a document had when it was picked, as far as a path can hold it. */
export const documentName = path => String(path).split('/').pop().replace(/^[0-9a-f]{32}-/, '');

/** When the picture was taken: the file's own date, unless that cannot be so. */
function takenAt(file, now) {
  const t = Number(file.lastModified) || 0;
  return new Date(t > Date.UTC(2000, 0, 1) && t <= now ? t : now).toISOString();
}

/** The id in the path is ours alone, so "already there" is our own earlier try
    whose answer got lost. */
const alreadyThere = e => String(e.statusCode || e.status || '') === '409' || /already exists|duplicate/i.test(e.message || '');

/**
 * Sends one. Never throws. Afterwards item.state is
 *   'done'     it is there; item.row is the photo's row, or null for a document
 *   'refused'  it can never go; item.why is the word for it
 *   'failed'   worth trying again; item.why is the server's reason
 * A second try goes on where the first one stopped.
 */
export async function sendItem(db, { companyId, sid }, item, { draw = prepare, now = Date.now } = {}) {
  const refuse = why => Object.assign(item, { state: 'refused', why });
  const fail = e => Object.assign(item, { state: 'failed', why: String((e && e.message) || e) });
  try {
    if (!item.path) {
      const image = /^image\//.test(item.file.type || '');
      // A big photo may still become small enough; nothing else does.
      const early = whyNot(image && item.file.size ? { name: item.file.name, size: 1 } : item.file);
      if (early) return refuse(early);
      const out = await draw(item.file);
      if (whyNot({ name: out.name, size: out.blob.size })) return refuse('chatFileBig');
      // Only what was really drawn is a photo. A picture this browser cannot
      // read would be an empty square on every phone, so it is kept as a file.
      item.photo = !!out.w && /^image\/(jpeg|png)$/.test(out.type);
      item.blob = out.blob;
      item.type = out.type;
      const root = `${companyId}/${sid}/`;
      item.path = item.photo
        ? `${root}photo/${item.id}.${out.type === 'image/png' ? 'png' : 'jpg'}`
        : `${root}document/${pathName(item.id.replace(/-/g, ''), item.name)}`;
    }
    if (!item.stored) {
      const { error } = await db.storage.from(JOB_BUCKET)
        .upload(item.path, item.blob, { contentType: item.type, upsert: false });
      if (error && !alreadyThere(error)) return fail(error);
      item.stored = true;
    }
    item.row = null;
    if (item.photo) {
      const row = { company_id: companyId, job_sync_id: sid, sync_id: item.id, kind: item.kind,
        storage_path: item.path, taken_at: takenAt(item.file, now()) };
      const { error } = await db.from('job_photos')
        .upsert(row, { onConflict: 'company_id,sync_id', ignoreDuplicates: true });
      if (error) return fail(error);
      item.row = { ...row, deleted_at: null, deleted_by: '' };
    }
    return Object.assign(item, { state: 'done', why: '', blob: null });
  } catch (e) { return fail(e); }
}
