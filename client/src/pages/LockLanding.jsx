import { useEffect, useState } from 'react';

// Opened when someone scans the lobby QR with the normal camera instead of the app.
// The pairing token is in the URL fragment, so it never reaches the server here.
// In the preview demo (npm run preview:demo) it also offers "Pair (demo)" so the
// scan -> pair -> locked flow can be tried without the app. The real server has no
// demo route, so the button never shows in production.
export default function LockLanding() {
  const token = window.location.hash.slice(1);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const appLink = `codezislock://pair?host=${encodeURIComponent(window.location.origin)}#${token}`;
  const [demo, setDemo] = useState(false);
  const [done, setDone] = useState(null); // { contest } | { error }
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch('/api/public/phone-demo')
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setDemo(Boolean(j?.data?.demo)))
      .catch(() => {});
  }, []);

  const pairDemo = async () => {
    setBusy(true);
    try {
      const model = ios ? 'iPhone' : (navigator.userAgent.match(/Android [\d.]+; ([^;)]+)/)?.[1] || 'Android phone');
      const r = await fetch('/api/phone/pair', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, platform: ios ? 'ios' : 'android', model }),
      });
      const d = (await r.json()).data || {};
      setDone(d.error ? { error: d.error } : { contest: d.contest });
    } catch {
      setDone({ error: 'Could not reach the laptop. Is the phone on the same Wi-Fi?' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cz cz-spectrum">
      <main className="page stack" style={{ maxWidth: 460, margin: '0 auto', gap: 16, paddingTop: 40 }}>
        <h1 style={{ margin: 0 }}>Codezis Lock</h1>

        {demo && (
          <div className="card stack" style={{ gap: 10 }}>
            <b>Demo mode</b>
            {!done && (
              <>
                <span className="muted small">No app needed in the demo. Tap below and watch the laptop lobby flip to “Phone locked”.</span>
                <button className="btn primary lg" disabled={busy || !token} onClick={pairDemo}>{busy ? 'Pairing…' : 'Pair (demo)'}</button>
              </>
            )}
            {done?.contest && <div className="cz-phone-ok">✓ Paired with {done.contest}. Check the laptop.</div>}
            {done?.error && <div className="error-box small">{done.error}</div>}
            <span className="muted small">This tests scanning and pairing only. The real lock needs the Codezis Lock app.</span>
          </div>
        )}

        <div className="card stack" style={{ gap: 10 }}>
          <b>Scan this code from inside the Codezis Lock app.</b>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            <li>Install <b>Codezis Lock</b> {ios ? 'on your iPhone' : 'on your Android phone'} (link from your organiser).</li>
            <li>Open the app and tap <b>Scan QR</b>, or tap the button below if the app is installed.</li>
            <li>Tap <b>Lock phone</b>. Calls still work; everything else stays locked until your test ends.</li>
          </ol>
          {token && <a className="btn lg" href={appLink}>Open in Codezis Lock</a>}
        </div>
        <span className="muted small">This page does not lock anything by itself. A web page cannot lock a phone; only the app can.</span>
      </main>
    </div>
  );
}
