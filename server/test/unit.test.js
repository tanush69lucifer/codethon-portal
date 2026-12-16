// Unit tests that need no database or Java: `npm test`
process.env.MONGO_URI = process.env.MONGO_URI || 'mongodb://unused';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'unit-test';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { check } = require('../src/services/compare');
const { findSimilar } = require('../src/services/plagiarism');
const { parseParticipants, toCsv } = require('../src/services/participants');
const { mcqScore, codingScoreFromTests } = require('../src/services/scoring');
const { detectClass } = require('../src/judge/sandbox');
const { sha256 } = require('../src/middleware/seb');

test('checkers', () => {
  assert.ok(check('tokens', '1 2\n3\n', '1  2 3'));
  assert.ok(!check('tokens', '1 2 3', '1 2'));
  assert.ok(check('tokens', '42', 'Enter number: 42'));
  assert.ok(check('tokens', '10 20', 'Please enter two numbers:\nResult is: 10 20'));
  assert.ok(check('exact', 'a\nb\n', 'a  \nb'));
  assert.ok(!check('exact', 'a b', 'a  b'));
  assert.ok(check('float', '0.3333333', '0.33333331'));
  assert.ok(!check('float', '0.33', '0.34'));
  assert.ok(check('float', '3.14159', 'Value of pi: 3.14159'));
});

test('plagiarism catches renamed copy, ignores different solution', () => {
  const a = `import java.util.*; public class Main { public static void main(String[] args) { Scanner sc = new Scanner(System.in);
    int n = sc.nextInt(); long sum = 0; for (int i = 0; i < n; i++) { long x = sc.nextLong(); if (x % 2 == 0) sum += x; } System.out.println(sum); } }`;
  const b = `import java.util.*; public class Main { // my code
    public static void main(String[] q) { Scanner in = new Scanner(System.in);
    int cnt = in.nextInt(); long total = 0; for (int j = 0; j < cnt; j++) { long v = in.nextLong(); if (v % 2 == 0) total += v; } System.out.println(total); } }`;
  const c = `import java.io.*; public class Main { public static void main(String[] a) throws IOException { BufferedReader br = new BufferedReader(new InputStreamReader(System.in));
    br.readLine(); String[] p = br.readLine().trim().split(" "); long s = 0; for (String t : p) { long v = Long.parseLong(t); s += (v & 1) == 0 ? v : 0; } System.out.println(s); } }`;
  const pairs = findSimilar([
    { id: 1, userId: 'u1', problemId: 'p', code: a },
    { id: 2, userId: 'u2', problemId: 'p', code: b },
    { id: 3, userId: 'u3', problemId: 'p', code: c },
  ], 0.8);
  assert.strictEqual(pairs.length, 1);
  assert.deepStrictEqual([pairs[0].a.submissionId, pairs[0].b.submissionId].sort(), [1, 2]);
});

test('razorpay csv: paid only, dedupe, name from notes, category filter', () => {
  const buf = fs.readFileSync(path.resolve(__dirname, '../../samples/participants-razorpay-sample.csv'));
  const all = parseParticipants(buf, {});
  assert.strictEqual(all.rows.length, 3);
  assert.strictEqual(all.skipped.notPaid, 1);
  assert.strictEqual(all.skipped.duplicate, 1);
  assert.strictEqual(all.rows[0].name, 'Aarav Sharma');
  const senior = parseParticipants(buf, { filterColumn: 'category', filterValue: 'Senior' });
  assert.strictEqual(senior.rows.length, 2);
});

test('csv export escapes formulas but keeps phone numbers', () => {
  const csv = toCsv(['a', 'b'], [['=HYPERLINK("x")', '+919800000001']]);
  assert.ok(csv.includes(`'=HYPERLINK`));
  assert.ok(csv.includes(',+919800000001'));
});

test('scoring', () => {
  const contest = { mcq: { marks: 2, negative: 0.5 } };
  const mcqs = [{ _id: 'a', correctIndex: 1 }, { _id: 'b', correctIndex: 0, marks: 4 }, { _id: 'c', correctIndex: 2 }];
  const s = mcqScore({ mcqAnswers: { a: 1, b: 2 } }, mcqs, contest);
  assert.deepStrictEqual(s, { score: 1.5, correct: 1, wrong: 1, attempted: 2 });
  const p = { points: 100, tests: [{ weight: 1 }, { weight: 1 }, { weight: 2 }] };
  assert.strictEqual(codingScoreFromTests(p, [{ verdict: 'AC' }, { verdict: 'WA' }, { verdict: 'AC' }]), 75);
});

test('class detection + seb hash', () => {
  assert.strictEqual(detectClass('public final class Solution {'), 'Solution');
  assert.strictEqual(detectClass('class X {}'), 'Main');
  assert.strictEqual(sha256('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('leakmark: invisible tag survives markdown and copy, code blocks untouched', () => {
  const { encodeTag, decodeTags, markText } = require('../src/services/leakmark');
  const id = '65f1a2b3c4d5e6f708192a3b';
  const tag = encodeTag(id);
  assert.equal(tag.length, 54);
  const md = '# Sum of evens\nRead **n** numbers and print the sum.\n\n```java\nint x = 1;\n```\n| a | b |\n- one item here';
  const marked = markText(md, tag);
  assert.ok(marked.includes('```java\nint x = 1;\n```'), 'code fence unchanged');
  assert.ok(marked.includes('| a | b |'), 'table unchanged');
  const visible = marked.replace(/[​‌‍⁠⁢⁣]/g, '');
  assert.equal(visible, md, 'nothing visible changes');
  // Leak = a copied fragment, mixed with other text.
  const leaked = 'bro solve this: ' + marked.split('\n')[1] + ' pls';
  assert.deepEqual(decodeTags(leaked), [id]);
  assert.deepEqual(decodeTags(markText('42', tag)), [id]);
  // Corrupted tag is rejected by the checksum.
  assert.deepEqual(decodeTags(tag.slice(0, 10) + '​' + tag.slice(11)), []);
});

test('leakmark: AI canary is per attempt and detected in code', () => {
  const { canaryFor, findCanary } = require('../src/services/leakmark');
  const a = canaryFor('65f1a2b3c4d5e6f708192a3b');
  const b = canaryFor('65f1a2b3c4d5e6f708192a3c');
  assert.match(a.varName, /^zx[a-z]{4}Total$/);
  assert.notEqual(a.varName, b.varName);
  assert.equal(findCanary('int sum = 0; System.out.println(sum);', a), null);
  assert.deepEqual(findCanary(`// ${a.marker}\nlong ${a.varName} = 0;`, a), { match: 'own', token: a.varName });
  assert.equal(findCanary(`long ${b.varName} = 0;`, a).match, 'other');
});

test('phone lock states and rules', () => {
  const { phoneState, phoneOk, shouldRelease } = require('../src/services/phoneLock');
  const now = Date.now();
  const at = (ms) => new Date(now - ms);
  assert.equal(phoneState({}, 'OFF', now), 'OFF');
  assert.equal(phoneState({}, 'REQUIRED', now), 'NONE');
  assert.equal(phoneState({ phone: { pairHash: 'x', pairExpiresAt: new Date(now + 60_000) } }, 'REQUIRED', now), 'WAITING');
  assert.equal(phoneState({ phone: { pairHash: 'x', pairExpiresAt: at(1) } }, 'REQUIRED', now), 'NONE');
  assert.equal(phoneState({ phone: { pairedAt: at(9000), lastBeatAt: at(3000), locked: true } }, 'REQUIRED', now), 'LOCKED');
  assert.equal(phoneState({ phone: { pairedAt: at(9000), lastBeatAt: at(3000), locked: false } }, 'REQUIRED', now), 'UNLOCKED');
  assert.equal(phoneState({ phone: { pairedAt: at(90000), lastBeatAt: at(60000), locked: true } }, 'REQUIRED', now), 'SILENT');
  assert.equal(phoneState({ phone: { skipped: true } }, 'OPTIONAL', now), 'SKIPPED');

  assert.ok(phoneOk('OFF', 'OFF'));
  assert.ok(phoneOk('SKIPPED', 'OPTIONAL'));
  assert.ok(!phoneOk('SKIPPED', 'REQUIRED'));
  assert.ok(!phoneOk('NONE', 'OPTIONAL'));
  assert.ok(!phoneOk('UNLOCKED', 'OPTIONAL'));
  assert.ok(phoneOk('LOCKED', 'REQUIRED'));
  const { attemptPhoneOk } = require('../src/services/phoneLock');
  // Phone lock switched on mid-contest: people already writing are not frozen.
  assert.ok(attemptPhoneOk({ status: 'IN_PROGRESS' }, 'NONE', 'REQUIRED'));
  assert.ok(!attemptPhoneOk({ status: 'NOT_STARTED' }, 'NONE', 'REQUIRED'));
  assert.ok(!attemptPhoneOk({ status: 'IN_PROGRESS' }, 'UNLOCKED', 'REQUIRED'));
  assert.ok(!attemptPhoneOk({ status: 'IN_PROGRESS' }, 'SILENT', 'OPTIONAL'));

  assert.ok(!shouldRelease({ status: 'NOT_STARTED', phone: {} }, 'REQUIRED', now));
  assert.ok(!shouldRelease({ status: 'IN_PROGRESS', deadlineAt: new Date(now + 60_000), phone: {} }, 'REQUIRED', now));
  assert.ok(shouldRelease({ status: 'IN_PROGRESS', deadlineAt: at(1000), phone: {} }, 'REQUIRED', now));
  assert.ok(shouldRelease({ status: 'SUBMITTED', phone: {} }, 'REQUIRED', now));
  // Auto-locked attempt keeps the phone locked (admin may unlock the attempt).
  assert.ok(!shouldRelease({ status: 'LOCKED', phone: {} }, 'REQUIRED', now));
  // Paired but never started: released once the contest window is over.
  assert.ok(!shouldRelease({ status: 'NOT_STARTED', phone: {} }, 'REQUIRED', now, 0, new Date(now + 60_000)));
  assert.ok(shouldRelease({ status: 'NOT_STARTED', phone: {} }, 'REQUIRED', now, 0, at(1000)));
  assert.ok(shouldRelease({ status: 'IN_PROGRESS', phone: { releasedAt: at(1) } }, 'REQUIRED', now));
});
