// a305 -- THE IMPORTER READS SPANISH AND FRENCH COLUMN HEADINGS.
//
//   node --test tests/a305-importer-reads-spanish-and-french-headings.test.mjs
//
// WHY THIS EXISTS. Pass 59 translated the "Import their data" overlay, but
// mapImportColumns still matched English headings only. A Spanish office's
// spreadsheet headed "Nombre, Teléfono, Correo electrónico, Dirección" found no
// heading at all, fell back to the headerless shape, and imported the heading
// row itself as a customer named "Nombre" with the e-mail column read as the
// phone. A French price list headed "Article, Prix" wasn't read as a price
// list, and every Spanish or French status ("Aprobado", "Terminé") imported
// as a draft.
//
// THE FIX (pass 60). Headings are compared lower case with accents dropped,
// and each slot's word list carries the Spanish and French headings after the
// English ones. The bare "Nombre" / "Nom" means the first / last name only
// beside the other half. The name is looked for after the address and never
// in a column that is clearly something else ("Adresse du client", "Statut du
// client"). French "dû" (owed) is "du" without its accent, which is also
// "of the", so it counts as owed only at the end of a heading. A "Total paid"
// heading can't take the contract total. impStatus knows the es/fr words.
// The paste box's sample is now in the office's language (impSamplePh), and
// this test imports each one.
//
// The English behaviour is pinned by import-mapping, import-housecall and
// import-money-columns, which run the same functions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, resolve } from "node:path";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(resolve(ROOT, "website/dashboard.html"), "utf8").split("\r\n").join("\n");

const fn = (head) => {
  const i = html.indexOf(head);
  assert.ok(i >= 0, `missing: ${head}`);
  const j = html.indexOf("\n}\n", i);
  assert.ok(j > i, `missing end of: ${head}`);
  return html.slice(i, j) + "\n}";
};

const SRC = ["function parseCsv(", "function impMoney(v){", "function impStatus(v){",
             "function impDetectKind(head){", "function mapImportColumns(rows){"]
  .map(fn).join("\n\n");
// The accent-stripping must be written in ASCII (\p{M}), not with invisible
// combining characters pasted into a character class.
test("the importer's matching code has no invisible combining characters", () => {
  const marks = new RegExp("[" + String.fromCharCode(0x300) + "-" + String.fromCharCode(0x36f) + "]");
  assert.doesNotMatch(SRC, marks);
  assert.match(SRC, /normalize\('NFD'\)\.replace\(\/\\p\{M\}\/gu,''\)/);
});
const M = new Function(SRC + "\nreturn {parseCsv, impStatus, mapImportColumns};")();
const read = (csv) => M.mapImportColumns(M.parseCsv(csv));
const one = (csv) => read(csv).records[0];

const lang = {};
for (const c of ["en", "es", "fr"]) {
  lang[c] = (await import(pathToFileURL(resolve(ROOT, `website/js/i18n/${c}.mjs`)).href)).default;
}

test("a Spanish customer list: split name, accents, address, mobile first", () => {
  const r = read([
    "Nombre,Apellidos,Correo electrónico,Teléfono,Celular,Dirección,Ciudad,Provincia,Código postal,Notas",
    "Rosa,Delgado,rosa@example.com,813-555-0100,813-555-7788,90 Oak Bend,Apollo Beach,FL,33572,Quiere cedro",
  ].join("\n"));
  assert.equal(r.kind, "customers");
  assert.equal(r.records.length, 1, "the heading row is not imported as a customer");
  const p = r.records[0];
  assert.equal(p.name, "Rosa Delgado");
  assert.equal(p.email, "rosa@example.com");
  assert.equal(p.phone, "813-555-7788");
  assert.equal(p.address, "90 Oak Bend, Apollo Beach, FL 33572");
  assert.equal(p.notes, "Quiere cedro");
});

test("a French customer list: Prénom + Nom, Adresse courriel is the e-mail", () => {
  const r = read([
    "Prénom,Nom,Adresse courriel,Téléphone,Cellulaire,Adresse,Ville,Province,Code postal,Commentaire",
    "Luc,Tremblay,luc@example.com,514-555-0100,514-555-0199,12 rue des Érables,Laval,QC,H7N 1A1,Veut du cèdre",
  ].join("\n"));
  assert.equal(r.kind, "customers");
  const p = r.records[0];
  assert.equal(p.name, "Luc Tremblay");
  assert.equal(p.email, "luc@example.com");
  assert.equal(p.phone, "514-555-0199");
  assert.equal(p.address, "12 rue des Érables, Laval, QC H7N 1A1");
  assert.equal(p.notes, "Veut du cèdre");
});

test("a bare Nombre / Nom alone is the whole name", () => {
  assert.equal(one("Nombre,Teléfono\nRosa Delgado,813-555-0100").name, "Rosa Delgado");
  assert.equal(one("Nom,Téléphone\nLuc Tremblay,514-555-0100").name, "Luc Tremblay");
  // ...and "nom" inside another word is not a name.
  assert.equal(one("Renommée,Nom du client\n5 étoiles,Luc Tremblay").name, "Luc Tremblay");
});

test("a column named after the customer is not the customer's name", () => {
  const p = one([
    "Adresse du client,Statut du client,Nom du client,Courriel du client",
    "12 rue Principale,Actif,Luc Tremblay,luc@example.com",
  ].join("\n"));
  assert.equal(p.name, "Luc Tremblay");
  assert.equal(p.address, "12 rue Principale");
  assert.equal(p.email, "luc@example.com");
  const q = one([
    "Dirección del cliente,Estado,Cliente",
    "90 Oak Bend,Aprobado,Rosa Delgado",
  ].join("\n"));
  assert.equal(q.name, "Rosa Delgado");
  assert.equal(q.address, "90 Oak Bend", "'Estado' is the status, never part of the address");
  assert.equal(q.statusRaw, "Aprobado");
});

test("a Spanish job list: money columns, status, kind", () => {
  const r = read([
    "Presupuesto #,Cliente,Estado,Total pagado,Total del contrato,Anticipo,Saldo pendiente",
    '1042,Rosa Delgado,Aprobado,"$3,000.00","$12,000.00","$2,000.00","$9,000.00"',
  ].join("\n"));
  assert.equal(r.kind, "jobs");
  const p = r.records[0];
  assert.equal(p.name, "Rosa Delgado");
  assert.equal(p.total, 12000, "Total pagado comes first but is money collected");
  assert.equal(p.paid, 3000);
  assert.equal(p.deposit, 2000);
  assert.equal(p.owed, 9000);
  assert.equal(M.impStatus(p.statusRaw), "ACCEPTED");
});

test("a French job list: 'Montant du contrat' is the total, 'Montant dû' is owed", () => {
  const r = read([
    "Soumission,Nom du client,Statut,Montant payé,Montant du contrat,Acompte,Montant dû",
    '88,Luc Tremblay,Terminé,"8 000","12000","1000","4000"',
  ].join("\n"));
  assert.equal(r.kind, "jobs");
  const p = r.records[0];
  assert.equal(p.name, "Luc Tremblay");
  assert.equal(p.total, 12000);
  assert.equal(p.paid, 8000);
  // A contract's date is not its amount, in either language.
  assert.equal(one("Client,Date du contrat,Montant du contrat\nLuc,2026-05-01,9000").total, 9000);
  assert.equal(one("Customer,Contract Date,Contract\nKen,2026-05-01,9000").total, 9000);
  assert.equal(p.deposit, 1000);
  assert.equal(p.owed, 4000);
  assert.equal(M.impStatus(p.statusRaw), "COMPLETED");
  // "Reste à payer" / "Impayé" are owed, never collected.
  const q = one("Client,Total,Impayé,Reste à payer\nLuc,100,40,60");
  assert.equal(q.paid, 0);
  assert.equal(q.total, 100);
});

test("Spanish and French price lists are read as price lists", () => {
  const es = read("Artículo,Descripción,Precio unitario,Unidad\nPoste de esquina,Aluminio,24.50,c/u");
  assert.equal(es.kind, "pricelist");
  assert.equal(es.records[0].name, "Poste de esquina");
  assert.equal(es.records[0].price, 24.5);
  assert.equal(es.records[0].unitRaw, "c/u");
  assert.equal(es.records[0].notes, "Aluminio");
  const fr = read("Article,Prix,Unité\nPoteau de coin,24.50,ch.");
  assert.equal(fr.kind, "pricelist");
  assert.equal(fr.records[0].name, "Poteau de coin");
  assert.equal(fr.records[0].price, 24.5);
  assert.equal(fr.records[0].unitRaw, "ch.");
  // QuickBooks' item list names its rows "Product/Service".
  const qb = read("Product/Service,Type,Price\nGate Hinge Set,Non-inventory,32.00");
  assert.equal(qb.kind, "pricelist");
  assert.equal(qb.records[0].name, "Gate Hinge Set");
  // In a job list, a "Product" column is not the customer.
  const jobs = read("Product,Customer,Total\nCedar privacy,Ken Boyd,8000");
  assert.equal(jobs.records[0].name, "Ken Boyd");
});

test("Spanish and French status words map to our stages", () => {
  const cases = {
    Borrador: "DRAFT", Brouillon: "DRAFT",
    Enviado: "SENT", Pendiente: "SENT", "En attente": "SENT", Envoyé: "SENT", Cotización: "SENT",
    Aprobado: "ACCEPTED", Aceptado: "ACCEPTED", Programado: "ACCEPTED", "En curso": "ACCEPTED",
    Accepté: "ACCEPTED", Signé: "ACCEPTED", Planifié: "ACCEPTED", "En cours": "ACCEPTED",
    Completado: "COMPLETED", Pagado: "COMPLETED", Terminado: "COMPLETED",
    Terminé: "COMPLETED", Payé: "COMPLETED", Complété: "COMPLETED",
    Perdido: "DECLINED", Rechazado: "DECLINED", Cancelado: "DECLINED",
    Perdu: "DECLINED", Refusé: "DECLINED", Annulé: "DECLINED",
  };
  for (const [word, want] of Object.entries(cases)) {
    assert.equal(M.impStatus(word), want, word);
  }
  // "Impayé" (unpaid) is not a finished job.
  assert.notEqual(M.impStatus("Impayé"), "COMPLETED");
  // English is unchanged.
  assert.equal(M.impStatus("Paid & Closed"), "COMPLETED");
  assert.equal(M.impStatus("Awaiting Response"), "SENT");
});

test("a Spanish or French file with no heading row is still read by position", () => {
  for (const row of [
    "Luc Tremblay,514-555-0100,luc@example.com,12 rue des Érables,Veut du cèdre",
    "Rosa Delgado,813-555-0100,rosa@example.com,Calle 8 #120,Llamó el martes",
    "Ken Boyd,813-555-2211,ken@example.com,700 Cypress Way,portable toilet on site; boy scout troop",
  ]) {
    const r = read(row);
    assert.equal(r.records.length, 1, `first row kept as a customer: ${row}`);
    assert.equal(r.records[0].name, row.split(",")[0]);
    assert.equal(r.records[0].phone, row.split(",")[1]);
  }
});

test("English: 'Total Paid' before 'Total' no longer takes the contract total", () => {
  const p = one('Customer,Total Paid,Total\nKen Boyd,"$2,000.00","$8,000.00"');
  assert.equal(p.total, 8000);
  assert.equal(p.paid, 2000);
});

test("each language's paste-box sample imports as the customer it shows", () => {
  const ta = html.match(/<textarea id="impText"[^>]*>/);
  assert.ok(ta, "the paste box exists");
  assert.match(ta[0], /data-t="impSamplePh"/, "the sample follows the office's language");
  for (const c of ["en", "es", "fr"]) {
    const sample = lang[c].impSamplePh;
    assert.ok(sample && sample.includes("\n"), `${c}: impSamplePh is a heading row and a data row`);
    const r = read(sample);
    assert.equal(r.records.length, 1, `${c}: the heading row is read as headings`);
    const p = r.records[0];
    assert.deepEqual(
      { name: p.name, phone: p.phone, email: p.email, address: p.address },
      { name: "Jane Halloran", phone: "561-555-0142", email: "jane@example.com", address: "812 Palm Ridge Dr" },
      c,
    );
  }
  // Control: an unrecognised heading row really does fall back (so the check above means something).
  assert.equal(read("Xyz, Qqq\nJane, 1").records.length, 2);
});
