import 'dart:convert';
import 'package:http/http.dart' as http;

class PairInfo {
  final String host, secret, contest, candidate;
  final int beatMs;
  PairInfo(this.host, this.secret, this.contest, this.candidate, this.beatMs);
}

class BeatResult {
  final bool release;
  final String status;
  final int beatMs;
  BeatResult(this.release, this.status, this.beatMs);
}

class ApiError implements Exception {
  final int status;
  final String message;
  ApiError(this.status, this.message);
  @override
  String toString() => message;
}

/// What the lobby QR contains: https://host/lock#TOKEN
/// (or codezislock://pair?host=https%3A%2F%2Fhost#TOKEN from the landing page).
class QrPayload {
  final String host, token;
  QrPayload(this.host, this.token);

  static QrPayload? parse(String raw) {
    final uri = Uri.tryParse(raw.trim());
    if (uri == null || uri.fragment.length < 16) return null;
    if (uri.scheme == 'codezislock') {
      final h = uri.queryParameters['host'];
      final hu = h == null ? null : Uri.tryParse(h);
      if (hu == null || hu.scheme != 'https' && hu.host != 'localhost') return null;
      return QrPayload(hu.origin, uri.fragment);
    }
    if ((uri.scheme == 'https' || uri.scheme == 'http') && uri.path == '/lock') {
      return QrPayload(uri.origin, uri.fragment);
    }
    return null;
  }
}

class Api {
  static const _timeout = Duration(seconds: 8);

  static Map<String, dynamic> _body(http.Response r) {
    Map<String, dynamic> j = {};
    try {
      j = jsonDecode(r.body) as Map<String, dynamic>;
    } catch (_) {}
    if (r.statusCode >= 400) {
      final err = j['error'];
      final msg = err is Map ? (err['message'] ?? 'Error ${r.statusCode}') : (j['message'] ?? 'Error ${r.statusCode}');
      throw ApiError(r.statusCode, msg.toString());
    }
    // The portal answers { ok: true, data: {...} }.
    final d = j['data'];
    return d is Map<String, dynamic> ? d : j;
  }

  static Future<PairInfo> pair(QrPayload qr, String platform, String model) async {
    final r = await http
        .post(Uri.parse('${qr.host}/api/phone/pair'),
            headers: {'content-type': 'application/json'},
            body: jsonEncode({'token': qr.token, 'platform': platform, 'model': model}))
        .timeout(_timeout);
    final j = _body(r);
    return PairInfo(qr.host, j['secret'], j['contest'] ?? 'Codezis', j['candidate'] ?? '', (j['beatMs'] ?? 5000) as int);
  }

  static Future<BeatResult> beat(String host, String secret, bool locked) async {
    final r = await http
        .post(Uri.parse('$host/api/phone/beat'),
            headers: {'content-type': 'application/json', 'authorization': 'Phone $secret'},
            body: jsonEncode({'locked': locked}))
        .timeout(_timeout);
    final j = _body(r);
    return BeatResult(j['release'] == true, (j['status'] ?? '').toString(), (j['beatMs'] ?? 5000) as int);
  }
}
