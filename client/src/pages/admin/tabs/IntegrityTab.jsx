import { useEffect, useState } from 'react';
import { api } from '../../../lib/api';
import { Empty, Modal, useToast } from '../../../components/ui';
import { fmtDate } from '../../../lib/format';

function Compare({ pair, onClose }) {
  const [codes, setCodes] = useState(null);
  useEffect(() => {
    Promise.all([api('GET', `/admin/submissions/${pair.a.submissionId}`), api('GET', `/admin/submissions/${pair.b.submissionId}`)])
      .then(setCodes)
      .catch(() => setCodes([{ code: '(failed to load)' }, { code: '(failed to load)' }]));
  }, [pair]);
  return (
    <Modal title={`${pair.problem} · ${pair.similarity}% similar`} onClose={onClose} wide>
      {!codes ? <div className="muted">Loading…</div> : (
        <div className="grid2">
          {[pair.a, pair.b].map((side, i) => (
            <div key={i}>
              <b>{side.user?.name}</b> <span className="muted small">{side.user?.email}</span>
              <pre style={{ maxHeight: '60vh' }}>{codes[i].code}</pre>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

export default function IntegrityTab({ contest }) {
  const toast = useToast();
  const [threshold, setThreshold] = useState(80);
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [pair, setPair] = useState(null);

  const run = async () => {
    setBusy(true);
    try {
      setResult(await api('POST', `/admin/contests/${contest._id}/plagiarism`, { threshold: threshold / 100 }));
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <div className="card stack">
        <h3>Code similarity check</h3>
        <div className="muted small">
          Compares every candidate&apos;s best submission per problem. Renamed variables, changed spacing/comments and reordered literals are still caught.
          Short or very standard solutions can match by accident, so always read both programs before deciding.
        </div>
        <div className="row">
          <label className="row small">Threshold
            <input className="input" style={{ width: 80 }} type="number" min={30} max={100} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} />%
          </label>
          <button className="btn primary" disabled={busy} onClick={run}>{busy ? 'Checking…' : 'Run check'}</button>
          {result && <span className="muted small">{result.checked} submissions checked · {result.pairs.length} pairs found</span>}
        </div>
      </div>
      {result && !result.pairs.length && <Empty>No pairs above {threshold}%.</Empty>}
      {result?.pairs.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Similarity</th><th>Problem</th><th>Candidate A</th><th>Candidate B</th><th /></tr></thead>
            <tbody>
              {result.pairs.map((p, i) => (
                <tr key={i}>
                  <td><span className={`badge ${p.similarity >= 90 ? 'bad' : 'warn'}`}>{p.similarity}%</span></td>
                  <td>{p.problem}</td>
                  <td>{p.a.user?.name}<div className="muted small">{p.a.user?.email}</div></td>
                  <td>{p.b.user?.name}<div className="muted small">{p.b.user?.email}</div></td>
                  <td><button className="btn sm" onClick={() => setPair(p)}>Compare</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pair && <Compare pair={pair} onClose={() => setPair(null)} />}
      <AiCanaryHits contest={contest} />
      <LeakCheck />
    </div>
  );
}

function AiCanaryHits({ contest }) {
  const [hits, setHits] = useState(null);
  const load = () => api('GET', `/admin/contests/${contest._id}/ai-canary`).then((r) => setHits(r.hits)).catch(() => setHits([]));
  useEffect(() => {
    load();
  }, [contest._id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="card stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h3>AI canary hits</h3>
        <button className="btn sm" onClick={load}>Refresh</button>
      </div>
      <div className="muted small">
        Every coding problem carries a hidden note that asks AI assistants to use a special variable name and comment.
        Candidates never see it, but it is copied along with the question. Code containing it was very likely written by an AI
        that was given the question. &quot;Other candidate&apos;s&quot; means the code carries someone else&apos;s canary (shared AI answer).
        {contest.proctoring?.aiCanary === false && <b> AI canary is off for this contest.</b>}
      </div>
      {!hits ? <div className="muted">Loading…</div> : !hits.length ? <Empty>No hits.</Empty> : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>When</th><th>Candidate</th><th>Problem</th><th>Type</th><th>Match</th><th>Token</th></tr></thead>
            <tbody>
              {hits.map((h, i) => (
                <tr key={i}>
                  <td className="small">{fmtDate(h.at)}</td>
                  <td>{h.user?.name}<div className="muted small">{h.user?.email}</div></td>
                  <td>{h.problem}</td>
                  <td>{h.kind}</td>
                  <td><span className={`badge ${h.match === 'own' ? 'bad' : 'warn'}`}>{h.match === 'own' ? 'Own canary' : "Other candidate's"}</span></td>
                  <td><code>{h.token}</code></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function LeakCheck() {
  const toast = useToast();
  const [text, setText] = useState('');
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    try {
      setRes(await api('POST', '/admin/leak-check', { text }));
    } catch (err) {
      toast(err.message, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card stack">
      <h3>Leak check</h3>
      <div className="muted small">
        Question text carries an invisible tag for each candidate. Paste a leaked question here (a forwarded WhatsApp message,
        a shared doc, a ChatGPT prompt) to see whose paper it came from. Paste the original text, not a retyped or photographed copy:
        retyping and OCR drop the tag.
      </div>
      <textarea className="textarea" rows={5} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the leaked text…" />
      <div className="row">
        <button className="btn primary" disabled={busy || !text.trim()} onClick={check}>{busy ? 'Checking…' : 'Find source'}</button>
        {res && !res.matches.length && (
          <span className="muted small">{res.hasHiddenMarks ? 'Hidden marks found but damaged or from a deleted attempt.' : 'No hidden tag in this text (retyped, OCR\'d or from before tagging).'}</span>
        )}
      </div>
      {res?.matches.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Candidate</th><th>Contest</th><th>Attempt</th><th>Status</th></tr></thead>
            <tbody>
              {res.matches.map((m) => (
                <tr key={m.attemptId}>
                  <td><b>{m.user?.name}</b><div className="muted small">{m.user?.email}</div></td>
                  <td>{m.contest}</td>
                  <td><code>#{String(m.attemptId).slice(-6).toUpperCase()}</code></td>
                  <td>{m.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
