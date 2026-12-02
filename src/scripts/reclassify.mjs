// Re-classify stored mails with the current classifier prompt / model and
// (with --apply) write the new important / category / summary / deadline /
// reason back to Mongo. Nothing is sent to Telegram.
// Use after a classifier change, or to fill `deadline` on mails stored before
// the field existed.
//
//   node src/scripts/reclassify.mjs --since 2026-10-01 [--out diff.json] [--apply]
//
// Without --apply it only prints what would change. Back up first:
//   mongoexport --db ziron --collection emails --out emails-backup.json
import fs from 'node:fs';
import mongoose from 'mongoose';
import { loadConfig } from '../config/index.js';
import { classifyEmail } from '../tools/providers/email/classifier.js';

const args = process.argv.slice(2);
const arg = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const since = arg('--since');
const outPath = arg('--out');
const apply = args.includes('--apply');
if (!since || Number.isNaN(new Date(since).getTime())) {
  console.error('Usage: node src/scripts/reclassify.mjs --since YYYY-MM-DD [--out f.json] [--apply]');
  process.exit(1);
}

const FIELDS = ['important', 'category', 'summary', 'deadline', 'reason'];

const config = loadConfig();
await mongoose.connect(config.database.mongoUri);
const col = mongoose.connection.db.collection('emails');
const mails = await col.find({ mailbox: 'INBOX', date: { $gte: new Date(since) } }).sort({ uid: 1 }).toArray();

const results = [];
for (let i = 0; i < mails.length; i += 6) {
  const batch = mails.slice(i, i + 6);
  const rs = await Promise.all(batch.map(m => classifyEmail(m).catch(e => ({ error: e.message }))));
  batch.forEach((m, j) => results.push({ mail: m, result: rs[j] }));
  process.stderr.write(`\r${results.length}/${mails.length}`);
}
process.stderr.write('\n');

const changes = [];
let errors = 0;
for (const { mail, result } of results) {
  if (result.error || result.reason === 'Classifier response could not be parsed') { errors++; continue; }
  const old = Object.fromEntries(FIELDS.map(f => [f, mail[f] ?? null]));
  changes.push({ uid: mail.uid, subject: mail.subject, old, new: result });
}

const flips = changes.filter(c => c.old.important !== c.new.important);
const deadlines = changes.filter(c => c.new.deadline && c.new.deadline !== c.old.deadline);
console.log(`Mails: ${mails.length}, classified: ${changes.length}, errors: ${errors}`);
console.log(`important flips: ${flips.length}`);
for (const c of flips) console.log(`  ${c.uid} ${c.old.important} -> ${c.new.important} | ${c.subject.slice(0, 90)}`);
console.log(`new/changed deadlines: ${deadlines.length}`);
for (const c of deadlines) console.log(`  ${c.uid} ${c.old.deadline ?? '-'} -> ${c.new.deadline} | ${c.subject.slice(0, 80)}`);

if (outPath) fs.writeFileSync(outPath, JSON.stringify(changes, null, 2));

if (apply) {
  for (const c of changes) {
    await col.updateOne({ mailbox: 'INBOX', uid: c.uid }, { $set: { ...c.new, updatedAt: new Date() } });
  }
  console.log(`Applied ${changes.length} update(s).`);
}
await mongoose.disconnect();
