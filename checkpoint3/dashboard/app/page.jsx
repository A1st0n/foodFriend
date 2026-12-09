'use client';
import { useEffect, useState } from 'react';
import { OPS } from '../lib/ops';

// One page: pick an operation on the left, fill in its inputs, run it.
// The browser only sends the operation id and the typed values; the server picks the SQL by id.

const STAT_LABELS = [['Restaurant', 'Restaurants'], ['Video', 'Videos'], ['Mentions', 'Mentions'],
                     ['Creator', 'Creators'], ['User', 'Users'], ['SavedRestaurant', 'Saved']];

export default function Dashboard() {
  const [opId, setOpId] = useState(OPS[0].id);
  const [values, setValues] = useState({});
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [stats, setStats] = useState(null);

  const op = OPS.find((o) => o.id === opId);
  const loadStats = () => fetch('/api/op').then((r) => r.json()).then(setStats).catch(() => {});
  useEffect(() => { loadStats(); }, []);

  const pick = (id) => { setOpId(id); setValues({}); setOut(null); };

  async function run(e) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await fetch('/api/op', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ op: opId, values }),
      });
      setOut(await r.json());
      if (!op.kind.startsWith('SELECT')) loadStats();
    } catch {
      setOut({ error: 'Could not reach the server.' });
    }
    setBusy(false);
  }

  const group = (title, list) => (
    <>
      <div className="menu-group">{title}</div>
      {list.map((o) => (
        <button key={o.id} className={o.id === opId ? 'on' : ''} onClick={() => pick(o.id)}>
          <span className="num">{OPS.indexOf(o) + 1}</span>{o.label}
        </button>
      ))}
    </>
  );

  return (
    <div className="wrap">
      <h1>Restaurant dashboard</h1>
      <p className="muted" style={{ margin: '4px 0 0' }}>
        Restaurants recommended in TikTok food videos, pulled from the transcripts.
      </p>

      <div className="stats">
        {STAT_LABELS.map(([key, label]) => (
          <div className="stat" key={key}><b>{stats ? stats[key] : '–'}</b><span className="muted small">{label}</span></div>
        ))}
      </div>

      <div className="layout">
        <div className="menu">
          {group('Look up', OPS.filter((o) => o.kind.startsWith('SELECT')))}
          {group('Change', OPS.filter((o) => !o.kind.startsWith('SELECT')))}
        </div>

        <section className="panel">
          <h2>{op.label}</h2>
          <div className="kind">{op.kind}</div>
          <p className="what">{op.what}</p>

          <form onSubmit={run}>
            <div className="fields">
              {op.inputs.map(([name, label, type, optional, help]) => (
                <label key={name}>
                  {label} {optional && <span className="opt">(optional)</span>}
                  <input
                    value={values[name] ?? ''}
                    inputMode={type === 'text' ? 'text' : 'decimal'}
                    onChange={(e) => setValues({ ...values, [name]: e.target.value })}
                  />
                  <span className="help">{help}</span>
                </label>
              ))}
            </div>
            <button className="btn" disabled={busy}>{busy ? 'Running…' : 'Run'}</button>
          </form>

          {out?.error && <div className="msg err">{out.error}</div>}
          {out?.message && <div className="msg ok">{out.message}</div>}
          {out?.rows && (
            <div className="result">
              {out.rows.length === 0 ? <div className="count">No results.</div> : (
                <>
                  <table>
                    <thead><tr>{out.columns.map((c) => <th key={c}>{c.replaceAll('_', ' ')}</th>)}</tr></thead>
                    <tbody>
                      {out.rows.map((r, i) => (
                        <tr key={i}>{out.columns.map((c) => <td key={c}>{r[c] ?? ''}</td>)}</tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="count">{out.rows.length} row{out.rows.length === 1 ? '' : 's'}</div>
                </>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
