import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { api } from '../lib/api';
import { isTouchDevice } from '../proctor/splitScreen';
import { IconCheckCircle, IconLock, IconReset } from './icons';

// Lobby step: lock your phone with the Codezis Lock app before starting.
// Calls onReady(true) once the phone rule for this contest is satisfied.

const OK_STATES = { OPTIONAL: ['LOCKED', 'SKIPPED', 'RELEASED'], REQUIRED: ['LOCKED', 'RELEASED'] };

export const phoneReady = (mode, state) => !mode || mode === 'OFF' || (OK_STATES[mode] || []).includes(state);

export default function PhoneLockCard({ contestId, mode, onReady }) {
  const [phone, setPhone] = useState(null);
  const [qr, setQr] = useState(null); // { img, expiresAt }
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;

  const refresh = useCallback(async () => {
    try {
      const p = await api('GET', `/c/contests/${contestId}/phone`);
      setPhone(p);
      onReadyRef.current?.(p.ok ?? phoneReady(mode, p.state));
      return p;
    } catch (e) {
      setErr(e.message);
      return null;
    }
  }, [contestId, mode]);

  const newQr = useCallback(async (repair = false) => {
    setBusy(true);
    setErr('');
    try {
      const r = await api('POST', `/c/contests/${contestId}/phone/qr`, { repair });
      const img = await QRCode.toDataURL(r.qr, { margin: 1, width: 220, color: { dark: '#0e0818', light: '#ffffff' } });
      setQr({ img, expiresAt: new Date(r.expiresAt).getTime() });
      await refresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }, [contestId, refresh]);

  // First load: show a QR straight away if nothing is paired yet.
  useEffect(() => {
    refresh().then((p) => {
      if (p && ['NONE', 'WAITING'].includes(p.state)) newQr(false);
    });
  }, [refresh, newQr]);

  // Poll fast while waiting for the scan, slower afterwards. Renew an expired QR.
  useEffect(() => {
    const fast = !phone || ['NONE', 'WAITING'].includes(phone.state);
    const t = setInterval(async () => {
      const p = await refresh();
      if (p?.state === 'NONE' && qr && Date.now() > qr.expiresAt) newQr(false);
    }, fast ? 2000 : 5000);
    return () => clearInterval(t);
  }, [phone, qr, refresh, newQr]);

  const skip = async () => {
    setBusy(true);
    try {
      await api('POST', `/c/contests/${contestId}/phone/skip`);
      await refresh();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  const state = phone?.state;
  const paired = ['LOCKED', 'UNLOCKED', 'SILENT', 'RELEASED'].includes(state);
  // Taking the test on a phone: you can't scan a QR that is on the same screen.
  const onPhone = isTouchDevice() && Math.min(window.screen?.width || 0, window.screen?.height || 0) < 600;

  return (
    <div className="card stack cz-phone" style={{ gap: 12 }}>
      <h3 className="cz-section-title" style={{ margin: 0 }}>
        <IconLock size={16} /> Lock your phone {mode === 'OPTIONAL' && <span className="muted small">(if you have one here)</span>}
      </h3>

      {state === 'LOCKED' && (
        <div className="cz-phone-ok">
          <IconCheckCircle size={18} /> Phone locked{phone.model ? ` · ${phone.model}` : ''}. Calls still come through.
        </div>
      )}
      {state === 'SKIPPED' && <div className="cz-phone-ok muted">No phone. You can start the test.</div>}
      {state === 'UNLOCKED' && (
        <div className="warn-box">Your phone is paired but not locked. Open the Codezis Lock app and tap <b>Lock phone</b>.</div>
      )}
      {state === 'SILENT' && (
        <div className="warn-box">No signal from your phone. Keep the Codezis Lock app open and the phone on the internet.</div>
      )}

      {onPhone && !paired && state !== 'SKIPPED' && mode === 'REQUIRED' && (
        <div className="warn-box small">
          You are on a phone. This contest needs a <b>laptop or computer</b> for the test, plus your phone locked with Codezis Lock.
          Open this page on a computer and scan the code there.
        </div>
      )}
      {onPhone && !paired && state !== 'SKIPPED' && mode === 'OPTIONAL' && (
        <div className="info-box small">
          Taking the test on this phone? Tap <b>I don&apos;t have a phone here</b> below. The QR is for a second device.
        </div>
      )}
      {!paired && state !== 'SKIPPED' && (
        <>
          <ol className="cz-phone-steps small">
            <li>Install <b>Codezis Lock</b> on your phone (Android or iPhone).</li>
            <li>Open it and scan this code.</li>
            <li>Tap <b>Lock phone</b>. Everything except calls is locked until your test ends.</li>
          </ol>
          <div className="cz-phone-qr">
            {qr ? <img src={qr.img} alt="QR code to pair your phone" width={180} height={180} /> : <div className="cz-phone-qr-ph">{busy ? 'Making code…' : ''}</div>}
          </div>
          <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
            <button className="btn sm" disabled={busy} onClick={() => newQr(false)}><IconReset size={13} /> New code</button>
            {mode === 'OPTIONAL' && (
              <button className="btn sm" disabled={busy} onClick={skip}>I don&apos;t have a phone here</button>
            )}
          </div>
          <span className="muted small" style={{ textAlign: 'center' }}>
            {state === 'WAITING' ? 'Waiting for your phone…' : 'Code expired. Tap New code.'}
          </span>
        </>
      )}

      {paired && state !== 'LOCKED' && (
        <button className="btn sm" disabled={busy} onClick={() => newQr(true)}>Pair a different phone</button>
      )}
      {err && <div className="error-box small">{err}</div>}
    </div>
  );
}
