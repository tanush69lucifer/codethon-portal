import 'dart:async';
import 'dart:io';

import 'package:app_links/app_links.dart';
import 'package:device_info_plus/device_info_plus.dart';
import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:wakelock_plus/wakelock_plus.dart';

import 'api.dart';
import 'lock_channel.dart';

void main() => runApp(const CodezisLockApp());

// Genzis spectrum palette
const _bg = Color(0xFF0E0818);
const _card = Color(0xFF1A1128);
const _violet = Color(0xFF9D6BFF);
const _green = Color(0xFF7CF0A8);
const _orange = Color(0xFFFF6A1F);

class CodezisLockApp extends StatelessWidget {
  const CodezisLockApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Codezis Lock',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          brightness: Brightness.dark,
          scaffoldBackgroundColor: _bg,
          colorScheme: const ColorScheme.dark(primary: _violet, secondary: _green, surface: _card),
          useMaterial3: true,
        ),
        home: const Home(),
      );
}

enum Phase { scan, pairing, paired, locked, released }

class Home extends StatefulWidget {
  const Home({super.key});
  @override
  State<Home> createState() => _HomeState();
}

class _HomeState extends State<Home> with WidgetsBindingObserver {
  Phase phase = Phase.scan;
  String? host, secret, contest, candidate, error;
  bool locked = false;
  int beatMs = 5000;
  int failedBeats = 0;
  Timer? _timer;
  StreamSubscription? _links;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _restore();
    _links = AppLinks().uriLinkStream.listen((uri) => _onQr(uri.toString()));
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _timer?.cancel();
    _links?.cancel();
    super.dispose();
  }

  // Beat on every lifecycle change, not just on resume: on iPhone, ending Guided Access and
  // swiping home suspends the app within a second, before the next timed beat. Reporting
  // on inactive/paused gets the "unlocked" out while the app can still send it.
  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (secret != null && s != AppLifecycleState.detached) _beat();
  }

  // ---------- persistence: survive an app restart mid-test ----------
  Future<void> _restore() async {
    final p = await SharedPreferences.getInstance();
    final h = p.getString('host'), s = p.getString('secret');
    if (h == null || s == null) return;
    setState(() {
      host = h;
      secret = s;
      contest = p.getString('contest');
      candidate = p.getString('candidate');
      phase = Phase.paired;
    });
    _startBeats();
  }

  Future<void> _save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString('host', host!);
    await p.setString('secret', secret!);
    await p.setString('contest', contest ?? '');
    await p.setString('candidate', candidate ?? '');
  }

  Future<void> _forget() async {
    final p = await SharedPreferences.getInstance();
    await p.clear();
  }

  // ---------- pairing ----------
  Future<void> _onQr(String raw) async {
    if (phase != Phase.scan) return;
    final qr = QrPayload.parse(raw);
    if (qr == null) {
      setState(() => error = 'That is not a Codezis lobby QR code.');
      return;
    }
    setState(() {
      phase = Phase.pairing;
      error = null;
    });
    try {
      final info = await Api.pair(qr, Platform.isIOS ? 'ios' : 'android', await _model());
      host = info.host;
      secret = info.secret;
      contest = info.contest;
      candidate = info.candidate;
      beatMs = info.beatMs;
      await _save();
      setState(() => phase = Phase.paired);
      _startBeats();
    } catch (e) {
      setState(() {
        phase = Phase.scan;
        error = e.toString();
      });
    }
  }

  Future<String> _model() async {
    final d = DeviceInfoPlugin();
    try {
      if (Platform.isAndroid) {
        final a = await d.androidInfo;
        return '${a.manufacturer} ${a.model}';
      }
      final i = await d.iosInfo;
      return i.utsname.machine;
    } catch (_) {
      return '';
    }
  }

  // ---------- lock ----------
  Future<void> _lock() async {
    setState(() => error = null);
    final ok = await LockChannel.start();
    await WakelockPlus.enable();
    // Android shows "Pin this app?" first; give the user a moment, then check it really locked.
    await Future.delayed(const Duration(milliseconds: 1500));
    final really = await LockChannel.isLocked();
    if (!really && mounted) {
      setState(() => error = Platform.isIOS
          ? 'Triple-click the side button and tap Start to turn on Guided Access.'
          : ok
              ? 'Tap "Got it" / "Pin" on the prompt. If nothing appeared, turn on Settings → Security → App pinning, then tap Lock phone again.'
              : 'Could not lock. Turn on Settings → Security → App pinning, then tap Lock phone again.');
    }
    await _beat();
  }

  // ---------- heartbeat ----------
  void _startBeats() {
    _timer?.cancel();
    _beat();
    _timer = Timer.periodic(Duration(milliseconds: beatMs), (_) => _beat());
  }

  Future<void> _beat() async {
    if (host == null || secret == null) return;
    final isLocked = await LockChannel.isLocked();
    try {
      final r = await Api.beat(host!, secret!, isLocked);
      failedBeats = 0;
      if (r.release) return _release();
      if (!mounted) return;
      setState(() {
        locked = isLocked;
        phase = isLocked ? Phase.locked : Phase.paired;
      });
    } on ApiError catch (e) {
      if (e.status == 401) {
        // Organiser reset this phone, or it was paired again elsewhere.
        await LockChannel.stop();
        await _forget();
        _timer?.cancel();
        if (mounted) {
          setState(() {
            phase = Phase.scan;
            secret = null;
            error = 'This phone was unpaired by the organiser. Scan the QR again if needed.';
          });
        }
      }
    } catch (_) {
      // Offline: keep the lock, keep trying. The portal shows "no signal" to the organiser.
      failedBeats += 1;
      if (mounted) setState(() => locked = isLocked);
    }
  }

  Future<void> _release() async {
    _timer?.cancel();
    await LockChannel.stop();
    await WakelockPlus.disable();
    await _forget();
    if (mounted) setState(() => phase = Phase.released);
  }

  // ---------- UI ----------
  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: phase != Phase.locked,
      child: Scaffold(
        body: SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const _Brand(),
                const SizedBox(height: 18),
                Expanded(child: _body()),
                if (error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 12),
                    child: Text(error!, style: const TextStyle(color: _orange), textAlign: TextAlign.center),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _body() {
    switch (phase) {
      case Phase.scan:
        return Column(children: [
          const Text('Scan the QR code shown in your contest lobby.', textAlign: TextAlign.center),
          const SizedBox(height: 16),
          Expanded(
            child: ClipRRect(
              borderRadius: BorderRadius.circular(18),
              child: MobileScanner(
                onDetect: (cap) {
                  final v = cap.barcodes.isNotEmpty ? cap.barcodes.first.rawValue : null;
                  if (v != null) _onQr(v);
                },
              ),
            ),
          ),
        ]);
      case Phase.pairing:
        return const Center(child: CircularProgressIndicator());
      case Phase.paired:
        return _Panel(
          icon: Icons.lock_open_rounded,
          color: _orange,
          title: 'Paired with ${contest ?? 'Codezis'}',
          lines: [
            if ((candidate ?? '').isNotEmpty) 'Candidate: $candidate',
            'Tap Lock phone. Everything except calls stays locked until your test ends or the organiser ends it.',
            if (Platform.isAndroid) 'Android will ask "Pin this app?". Tap Got it / Start.',
            if (Platform.isIOS) 'On iPhone: triple-click the side button, then tap Start (Guided Access).',
          ],
          action: FilledButton.icon(onPressed: _lock, icon: const Icon(Icons.lock_rounded), label: const Text('Lock phone')),
        );
      case Phase.locked:
        return _Panel(
          icon: Icons.lock_rounded,
          color: _green,
          title: 'Phone locked',
          lines: [
            contest ?? 'Codezis',
            'Keep this screen open and stay online. Incoming calls still work.',
            'Unlocking before the test ends is recorded as a violation.',
            if (failedBeats > 2) 'No connection to the portal. Check your internet.',
          ],
        );
      case Phase.released:
        return _Panel(
          icon: Icons.check_circle_rounded,
          color: _violet,
          title: 'Test over. Phone unlocked.',
          lines: [
            if (Platform.isAndroid) 'You can use your phone normally again.',
            if (Platform.isIOS) 'Triple-click the side button and enter your passcode to end Guided Access.',
          ],
          action: OutlinedButton(onPressed: () => setState(() => phase = Phase.scan), child: const Text('Done')),
        );
    }
  }
}

class _Brand extends StatelessWidget {
  const _Brand();
  @override
  Widget build(BuildContext context) => Row(children: [
        Container(
          width: 34,
          height: 34,
          decoration: const BoxDecoration(
            shape: BoxShape.circle,
            gradient: SweepGradient(colors: [_violet, _green, _orange, _violet]),
          ),
        ),
        const SizedBox(width: 10),
        const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Codezis Lock', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800)),
          Text('by Genzis', style: TextStyle(fontSize: 12, color: Colors.white60)),
        ]),
      ]);
}

class _Panel extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String title;
  final List<String> lines;
  final Widget? action;
  const _Panel({required this.icon, required this.color, required this.title, required this.lines, this.action});

  @override
  Widget build(BuildContext context) => Center(
        child: Container(
          padding: const EdgeInsets.all(22),
          decoration: BoxDecoration(
            color: _card,
            borderRadius: BorderRadius.circular(22),
            border: Border.all(color: color.withValues(alpha: 0.5)),
          ),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Icon(icon, size: 64, color: color),
            const SizedBox(height: 12),
            Text(title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w700)),
            const SizedBox(height: 10),
            for (final l in lines)
              Padding(
                padding: const EdgeInsets.only(top: 6),
                child: Text(l, textAlign: TextAlign.center, style: const TextStyle(color: Colors.white70)),
              ),
            if (action != null) ...[const SizedBox(height: 18), action!],
          ]),
        ),
      );
}
