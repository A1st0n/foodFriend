import path from 'node:path';
import { OPS, parse } from '../../../lib/ops';

// node:sqlite ships with Node 22.5+. getBuiltinModule keeps Next's bundler from
// trying to resolve it.
const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
// FOODFRIEND_DB lets you point it at a copy, e.g. for testing.
const DB_PATH = process.env.FOODFRIEND_DB || path.join(process.cwd(), '..', 'Checkpoint3-dbase.sqlite3');

export const dynamic = 'force-dynamic';

function open() {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON');
  return db;
}

// Run fn inside one transaction: all of it commits or none of it does.
function tx(db, fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

function submitVideo(db, v) {
  return tx(db, () => {
    const user = db.prepare('SELECT user_id FROM User WHERE username = ?').get(v.username);
    if (!user) throw new Error('No such user.');
    db.prepare('INSERT OR IGNORE INTO Creator(handle) VALUES (?)').run(v.handle);
    const { creator_id } = db.prepare('SELECT creator_id FROM Creator WHERE handle = ?').get(v.handle);
    const vid = db.prepare('INSERT INTO Video(tiktok_url, creator_id, submitted_by) VALUES (?, ?, ?)')
      .run(v.url, creator_id, user.user_id).lastInsertRowid;
    const tid = db.prepare('INSERT INTO Transcript(video_id, text) VALUES (?, ?)').run(vid, v.text).lastInsertRowid;
    return `Added video ${vid} with transcript ${tid}. ${v.username} now follows ${v.handle}.`;
  });
}

const DONE = { mention: 'Mention saved.', save: 'Saved.', update: 'Updated.', unsave: 'Removed.',
               delete: 'Deleted the video, its transcript and its mentions.' };
const NONE = { save: 'No such user.', update: 'No restaurant with that id.',
               unsave: 'That restaurant was not on the list.', delete: 'No video with that id.' };

export async function POST(req) {
  const { op: id, values } = await req.json();
  const op = OPS.find((o) => o.id === id);
  if (!op) return Response.json({ error: 'Unknown operation.' }, { status: 400 });
  let db;
  try {
    const v = parse(op, values || {});
    db = open();
    if (id === 'submit') return Response.json({ message: submitVideo(db, v) });
    const stmt = db.prepare(op.sql);
    if (op.kind.startsWith('SELECT')) {
      const rows = stmt.all(...op.args(v));
      return Response.json({ columns: stmt.columns().map((c) => c.name), rows });
    }
    const { changes } = tx(db, () => stmt.run(...op.args(v)));
    return Response.json({ message: changes ? DONE[id] : NONE[id] });
  } catch (e) {
    // UNIQUE / FOREIGN KEY / CHECK failures land here, already rolled back.
    return Response.json({ error: e.message }, { status: 400 });
  } finally {
    db?.close();
  }
}

// Row counts for the strip at the top of the page.
export async function GET() {
  const db = open();
  try {
    const counts = {};
    for (const t of ['Restaurant', 'Video', 'Mentions', 'Creator', 'User', 'SavedRestaurant'])
      counts[t] = db.prepare(`SELECT count(*) AS n FROM ${t}`).get().n; // table names are fixed, not user input
    return Response.json(counts);
  } finally {
    db.close();
  }
}
