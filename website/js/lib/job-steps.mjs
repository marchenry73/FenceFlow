// The crew's on-site checklists, seen from the office (found open by the
// 23 Dec inventory: the phone syncs job_steps, and nothing in website/ read
// the table, so the office could not tell whether the walkthrough with the
// customer had been done before the crew dug).
//
// Read only. The phone owns the ticks: it pushes new rows insert-only and a
// tick only while it owes one (TickSync.kt), and its pull takes the cloud's
// row. An office tick would be one more writer of the crew's own record of
// what they did on site, so the office shows it and never writes it.
//
// The words follow the phone's rule (CrewJobScreen.kt, JobStep.displayText):
// a row whose step_key names a shipped step is shown in the reader's
// language; any other row (hand-typed, or seeded before the key existed) is
// shown exactly as written.

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** The three lists, in the order the crew works through them. */
export const STEP_KINDS = ['WALKTHROUGH', 'INSTALL', 'FINAL_WALKTHROUGH'];

// The phone's strings_steps.xml, word for word (a730 compares them).
const SHIPPED = {
  en: {
    wt_walk_fence_line: 'Walk the fence line with the customer and agree on where it runs',
    wt_gate_locations: 'Confirm gate locations, widths, and which way they swing',
    wt_height_style_color: 'Confirm fence height, style, and color',
    wt_mark_utilities: 'Point out and mark sprinklers, septic, and utility lines',
    wt_old_fence_debris: 'Agree on where old fence and debris will go',
    wt_access_route: 'Confirm access route for equipment and material drop',
    wt_trees_slopes_obstacles: 'Note any trees, slopes, or obstacles that change the plan',
    wt_debris_clearing_rule: 'Tell the customer: we clear leaves and loose debris only. Anything needing a tool — bushes, planters, sheds, tree limbs, old posts — they clear before we start, or it goes on a change order',
    wt_customer_must_move: 'List anything on the fence line the customer must move themselves',
    in_verify_property_line: 'Verify property line before digging',
    in_confirm_utility_locates: 'Call in / confirm utility locates are clear',
    in_dig_post_holes: 'Dig post holes',
    in_set_posts_concrete: 'Set posts and concrete',
    in_let_concrete_set: 'Let concrete set',
    in_install_rails_panels: 'Install rails and panels',
    in_hang_gates_hardware: 'Hang gates and hardware',
    in_clean_up_haul_debris: 'Clean up property and haul debris',
    in_take_after_photos: 'Take after photos',
    fw_walk_finished_fence: 'Walk the finished fence line with the customer',
    fw_check_gates: 'Check every gate opens, closes and latches',
    fw_height_style_color: 'Confirm height, style and colour match what was agreed',
    fw_posts_plumb: 'Check posts are plumb and the line is straight',
    fw_site_clean: 'Confirm the site is clean and all debris is gone',
    fw_point_out_corrections: 'Point out anything the customer wants corrected',
    fw_ask_for_review: 'Ask the customer for a review',
  },
  es: {
    wt_walk_fence_line: 'Camine la línea de la cerca con el cliente y acuerden por dónde va',
    wt_gate_locations: 'Confirme la ubicación de los portones, el ancho y hacia qué lado abren',
    wt_height_style_color: 'Confirme la altura, el estilo y el color de la cerca',
    wt_mark_utilities: 'Señale y marque los aspersores, el séptico y las líneas de servicios',
    wt_old_fence_debris: 'Acuerden dónde va la cerca vieja y los escombros',
    wt_access_route: 'Confirme la ruta de acceso para el equipo y la entrega de material',
    wt_trees_slopes_obstacles: 'Anote árboles, pendientes u obstáculos que cambien el plan',
    wt_debris_clearing_rule: 'Dígale al cliente: solo recogemos hojas y basura suelta. Cualquier cosa que necesite una herramienta — arbustos, jardineras, cobertizos, ramas, postes viejos — la quitan ellos antes de empezar, o va en una orden de cambio',
    wt_customer_must_move: 'Anote todo lo que el cliente debe mover él mismo en la línea de la cerca',
    in_verify_property_line: 'Verifique el límite de la propiedad antes de excavar',
    in_confirm_utility_locates: 'Llame / confirme que las líneas de servicios ya fueron marcadas',
    in_dig_post_holes: 'Excave los hoyos para los postes',
    in_set_posts_concrete: 'Coloque los postes y el concreto',
    in_let_concrete_set: 'Deje que el concreto fragüe',
    in_install_rails_panels: 'Instale los rieles y los paneles',
    in_hang_gates_hardware: 'Cuelgue los portones y los herrajes',
    in_clean_up_haul_debris: 'Limpie la propiedad y saque los escombros',
    in_take_after_photos: 'Tome las fotos de después',
    fw_walk_finished_fence: 'Camine la cerca terminada con el cliente',
    fw_check_gates: 'Verifique que cada portón abra, cierre y trabe bien',
    fw_height_style_color: 'Confirme que la altura, el estilo y el color coincidan con lo acordado',
    fw_posts_plumb: 'Verifique que los postes estén a plomo y la línea recta',
    fw_site_clean: 'Confirme que el sitio esté limpio y sin escombros',
    fw_point_out_corrections: 'Señale cualquier cosa que el cliente quiera corregir',
    fw_ask_for_review: 'Pídale al cliente una reseña',
  },
  fr: {
    wt_walk_fence_line: 'Parcourez la ligne de clôture avec le client et mettez-vous d’accord sur son tracé',
    wt_gate_locations: 'Confirmez l’emplacement des portails, leur largeur et le sens d’ouverture',
    wt_height_style_color: 'Confirmez la hauteur, le style et la couleur de la clôture',
    wt_mark_utilities: 'Repérez et marquez les arroseurs, la fosse septique et les lignes de services publics',
    wt_old_fence_debris: 'Mettez-vous d’accord sur l’endroit où iront l’ancienne clôture et les débris',
    wt_access_route: 'Confirmez l’itinéraire d’accès pour l’équipement et la livraison de matériaux',
    wt_trees_slopes_obstacles: 'Notez les arbres, pentes ou obstacles qui changent le plan',
    wt_debris_clearing_rule: 'Dites au client : nous ramassons seulement les feuilles et les débris légers. Tout ce qui demande un outil — arbustes, bacs à fleurs, remises, branches, vieux poteaux — ils doivent s’en occuper avant qu’on commence, sinon ça va sur un ordre de modification',
    wt_customer_must_move: 'Notez tout ce que le client doit déplacer lui-même sur la ligne de clôture',
    in_verify_property_line: 'Vérifiez la ligne de propriété avant de creuser',
    in_confirm_utility_locates: 'Appelez / confirmez que le repérage des services publics est terminé',
    in_dig_post_holes: 'Creusez les trous de poteaux',
    in_set_posts_concrete: 'Posez les poteaux et le béton',
    in_let_concrete_set: 'Laissez le béton durcir',
    in_install_rails_panels: 'Installez les rails et les panneaux',
    in_hang_gates_hardware: 'Posez les portails et la quincaillerie',
    in_clean_up_haul_debris: 'Nettoyez le terrain et évacuez les débris',
    in_take_after_photos: 'Prenez les photos après travaux',
    fw_walk_finished_fence: 'Parcourez la clôture terminée avec le client',
    fw_check_gates: 'Vérifiez que chaque portail s’ouvre, se ferme et se verrouille bien',
    fw_height_style_color: 'Confirmez que la hauteur, le style et la couleur correspondent à ce qui a été convenu',
    fw_posts_plumb: 'Vérifiez que les poteaux sont d’aplomb et que la ligne est droite',
    fw_site_clean: 'Confirmez que le site est propre et que tous les débris sont partis',
    fw_point_out_corrections: 'Signalez tout ce que le client veut faire corriger',
    fw_ask_for_review: 'Demandez un avis au client',
  },
};

/** The words of a shipped step in `lang` (en / es / fr, else en), or null. */
export function shippedStepText(key, lang) {
  if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(SHIPPED.en, key)) return null;
  return (SHIPPED[lang] ?? SHIPPED.en)[key];
}

/** What a row says: its shipped words in `lang`, else the crew's own text. */
export function stepText(row, lang) {
  return shippedStepText(row?.step_key, lang)
    ?? Array.from(String(row?.description ?? '').replace(INVISIBLE, ' ').replace(/\s+/g, ' ').trim()).slice(0, 500).join('');
}

const when = (raw) => {
  const t = Date.parse(String(raw ?? ''));
  return Number.isFinite(t) ? new Date(t) : null;
};

/**
 * The lists to show, in the crew's order: [{ kind, steps, done, total }],
 * a kind with no rows left out. Each step is { text, done, at: Date|null,
 * withCustomer }. An unknown kind counts as INSTALL (the phone's own rule).
 *
 * Phones before 1.5 made their own random ids, so two phones that opened the
 * same job both sent the whole list and some jobs hold each shipped step
 * twice. One row per shipped step per list is shown; it counts as done when
 * the crew ticked any copy (the earliest tick is its day), and as checked
 * with the customer when any copy was. Hand-typed rows are all shown.
 */
export function jobStepGroups(rows, lang) {
  const byKind = new Map(STEP_KINDS.map((k) => [k, []]));
  const seen = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row || typeof row !== 'object') continue;
    const kind = STEP_KINDS.includes(row.kind) ? row.kind : 'INSTALL';
    const done = row.checked === true;
    const step = {
      text: stepText(row, lang),
      done,
      at: done ? when(row.completed_at) : null,
      withCustomer: row.verified_with_customer === true,
      order: Number.isFinite(Number(row.sort_order)) ? Number(row.sort_order) : 0,
    };
    const shipped = shippedStepText(row.step_key, 'en') != null;
    const twin = shipped ? seen.get(kind + '/' + row.step_key) : null;
    if (twin) {
      if (step.done && (!twin.done || (step.at && (!twin.at || step.at < twin.at)))) {
        twin.done = true; twin.at = step.at;
      }
      twin.withCustomer = twin.withCustomer || step.withCustomer;
      twin.order = Math.min(twin.order, step.order);
      continue;
    }
    if (!step.text) continue;
    if (shipped) seen.set(kind + '/' + row.step_key, step);
    byKind.get(kind).push(step);
  }
  const out = [];
  for (const kind of STEP_KINDS) {
    const list = byKind.get(kind);
    if (!list.length) continue;
    // Stable: equal places keep the order the server sent.
    const steps = list.map((s, i) => [s, i]).sort((a, b) => a[0].order - b[0].order || a[1] - b[1])
      .map(([s]) => ({ text: s.text, done: s.done, at: s.at, withCustomer: s.withCustomer }));
    out.push({ kind, steps, done: steps.filter((s) => s.done).length, total: steps.length });
  }
  return out;
}

export const JOB_STEP_COLUMNS = 'sync_id, kind, description, checked, verified_with_customer, sort_order, completed_at, step_key';

/** The live steps of one job, by its sync id. Throws when the read fails. */
export async function readJobSteps(db, jobSyncId) {
  const { data, error } = await db.from('job_steps').select(JOB_STEP_COLUMNS)
    .eq('job_sync_id', jobSyncId).is('deleted_at', null).order('sort_order', { ascending: true });
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}
