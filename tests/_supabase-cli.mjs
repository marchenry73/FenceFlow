/**
 * THE PINNED SUPABASE CLI, FOR A TEST THAT IS ABOUT TO QUERY PRODUCTION.
 *
 * This is the helper live tests import:
 *
 *     import { CLI_CMD, CLI_PREFIX } from './_supabase-cli.mjs';
 *     spawnSync(CLI_CMD, [...CLI_PREFIX, 'db', 'query', '--linked', ...], opts);
 *
 * It is `_supabase-cli-core.mjs` (where the code, the pin and the history
 * live) behind the live-test guard. Without FENCE_LIVE_TESTS=1 (or the repo's
 * sandbox) the guard stops the test before its first query, so a bare
 * `node --test tests/` cannot reach production. See _live-only.mjs.
 *
 * A test that gates every live call behind its own `*_LIVE=1` switch, and has
 * offline checks worth running in a bare pass, may import the core directly;
 * see the note at the top of that file.
 */

// FIRST: the guard is evaluated before the core can build any command.
import './_live-only.mjs';

export { PIN, cliPath, cli, CLI_CMD, CLI_PREFIX } from './_supabase-cli-core.mjs';
