import 'package:flutter/services.dart';

/// Bridge to the native lock:
///  * Android: lock task mode (screen pinning). Calls can still come through.
///  * iOS: Guided Access. A normal app cannot start it by itself, so the user
///    triple-clicks the side button; we only read whether it is on.
class LockChannel {
  static const _ch = MethodChannel('codezis/lock');

  /// Tries to lock. Returns true if the platform locked (Android shows a
  /// "pin this app?" prompt the first time). On iOS this asks for a Guided Access
  /// session, which only works on supervised devices; otherwise returns false and
  /// the UI tells the user to triple-click.
  static Future<bool> start() async => (await _ch.invokeMethod<bool>('start')) ?? false;

  static Future<void> stop() => _ch.invokeMethod('stop');

  /// Is the phone locked right now? Checked before every heartbeat.
  static Future<bool> isLocked() async => (await _ch.invokeMethod<bool>('isLocked')) ?? false;
}
