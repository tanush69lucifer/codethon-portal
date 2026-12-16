// Opened when someone scans the lobby QR with the normal camera instead of the app.
// The pairing token is in the URL fragment, so it never reaches the server here.
export default function LockLanding() {
  const token = window.location.hash.slice(1);
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const appLink = `codezislock://pair?host=${encodeURIComponent(window.location.origin)}#${token}`;
  return (
    <div className="cz cz-spectrum">
      <main className="page stack" style={{ maxWidth: 460, margin: '0 auto', gap: 16, paddingTop: 40 }}>
        <h1 style={{ margin: 0 }}>Codezis Lock</h1>
        <div className="card stack" style={{ gap: 10 }}>
          <b>Scan this code from inside the Codezis Lock app.</b>
          <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
            <li>Install <b>Codezis Lock</b> {ios ? 'on your iPhone' : 'on your Android phone'} (link from your organiser).</li>
            <li>Open the app and tap <b>Scan QR</b>, or tap the button below if the app is installed.</li>
            <li>Tap <b>Lock phone</b>. Calls still work; everything else stays locked until your test ends.</li>
          </ol>
          {token && <a className="btn primary lg" href={appLink}>Open in Codezis Lock</a>}
        </div>
        <span className="muted small">This page does not lock anything by itself. A web page cannot lock a phone; only the app can.</span>
      </main>
    </div>
  );
}
