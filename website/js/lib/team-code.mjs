/**
 * The team code, in the office. The phone's twin is ui/account/TeamCode.kt; the
 * server's half is supabase_r18_join_door.sql (crew_join_code, rotate_join_code).
 *
 * Since r18 the company's id opens nothing: the code is its own, only the server
 * knows it, and the owner can replace it. Before this panel the office showed it
 * nowhere, and "let back in" told the owner the person joins with it. So it is
 * asked for every time and never guessed: a code that no longer works, sent to a
 * new hire, is worse than none.
 *
 * Who sees it is the server's rule, mirrored: SHARE_INVITE_CODE (the owner; a
 * manager only when granted by name). Only the owner may replace it.
 *
 * Everything the page owns is handed in, so the tests run this against a fake page.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The code as the join box reads it (a uuid), or null: what it would refuse is not shown. */
export const teamCodeIn = v => {
  const s = String(v ?? '').trim();
  return UUID.test(s) ? s.toLowerCase() : null;
};

/** The functions are not on this database yet: not available here, not an error. */
const missingFunction = e => /could not find the function|in the schema cache|PGRST20[0-9]/i
  .test(`${e?.message || ''} ${e?.code || ''}`);

export function createTeamCode({ db, $, tr, ask, msg, plainError, clipboard, mayShow, isOwner }) {
  let code = null;
  // Counts the questions: an answer that is no longer the latest one's is dropped.
  let asked = 0;
  // One call at a time: a read beside a replacement still on its way can answer
  // with the code that is about to stop working.
  let line = Promise.resolve();
  const inLine = job => { const run = line.then(job); line = run.catch(() => {}); return run; };

  async function call(name) {
    return inLine(async () => {
      try {
        const { data, error } = await db.rpc(name);
        // supabase-js answers a dead network as an error ("TypeError: Failed to
        // fetch"), it does not throw: plain words for that too. A function that
        // is not there goes back as it came: load() hides the panel for it, and
        // plainError would file it as a fault of the office's.
        if (error) return missingFunction(error) ? { error } : { error: { message: plainError(String(error.message || '')) } };
        const got = teamCodeIn(data);
        return got ? { code: got } : { error: { message: tr('tcUnreadable') } };
      } catch (e) {
        return { error: { message: plainError(e instanceof Error ? e.message : String(e ?? '')) || tr('errNetwork') } };
      }
    });
  }

  function paint({ shown = null, asking = false, failed = false }) {
    code = shown;
    $('tcCode').textContent = asking ? tr('tcAsking') : (shown || '');
    $('tcCode').style.display = asking || shown ? '' : 'none';
    $('tcCopyBtn').style.display = shown ? '' : 'none';
    $('tcRetryBtn').style.display = failed ? '' : 'none';
    $('tcOwnerRow').style.display = shown && isOwner() ? '' : 'none';
    $('tcReplaceBtn').disabled = asking;
  }

  async function load() {
    const panel = $('teamCodePanel');
    const mine = ++asked;
    if (!mayShow()) { panel.style.display = 'none'; code = null; return; }
    paint({ asking: true });
    const got = await call('crew_join_code');
    if (mine !== asked) return;
    if (got.error && missingFunction(got.error)) { panel.style.display = 'none'; code = null; return; }
    panel.style.display = '';
    if (got.error) { paint({ failed: true }); msg('tcMsg', got.error.message || tr('tcLoadFailed'), 'err'); return; }
    paint({ shown: got.code });
    $('tcMsg').className = 'msg';
    $('tcMsg').textContent = '';
  }

  /**
   * A new code; every earlier one stops working. When the answer never came the
   * server may have replaced it all the same, so the code is read again rather
   * than the old one left on screen.
   */
  async function replace() {
    if (!isOwner() || !code) return;
    const sure = await ask({ title: tr('tcReplaceQ'), body: tr('tcReplaceBody'), confirmLabel: tr('tcReplaceBtn'), danger: true });
    if (!sure) return;
    const mine = ++asked;
    paint({ asking: true });
    const done = await call('rotate_join_code');
    if (done.code) {
      if (mine !== asked) return;
      paint({ shown: done.code });
      return msg('tcMsg', tr('tcReplacedOk'), 'ok');
    }
    const now = await call('crew_join_code');
    if (mine !== asked) return;
    if (now.code) {
      paint({ shown: now.code });
      return msg('tcMsg', tr('tcNotReplaced', done.error?.message || tr('errNetwork')), 'err');
    }
    paint({ failed: true });
    msg('tcMsg', now.error?.message || tr('tcLoadFailed'), 'err');
  }

  async function copy() {
    if (!code) return false;
    try {
      if (!clipboard() || !clipboard().writeText) throw new Error('no clipboard');
      await clipboard().writeText(code);
      msg('tcMsg', tr('tcCopied'), 'ok');
      return true;
    } catch (e) {
      msg('tcMsg', tr('tcCopyFailed'), 'err');
      return false;
    }
  }

  // No forget(): signing out reloads the office page, which drops the code with it.
  return { load, replace, copy, shown: () => code };
}
