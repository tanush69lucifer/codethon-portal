# Codezis Lock (phone companion)

Flutter app (Dart) with a small native piece per platform:
Kotlin for Android lock task mode, Swift for iOS Guided Access.

## How it works

1. The contest has **Phone lock = Optional or Required** (Contest settings → Proctoring).
2. In the lobby the candidate sees a QR (`https://<portal>/lock#<token>`, valid 10 min, single use).
3. The app scans it → `POST /api/phone/pair` → gets a long-lived secret.
4. Candidate taps **Lock phone**:
   - **Android**: `startLockTask()` (screen pinning). Android asks once "Pin this app?". Home and Recents are blocked. Incoming calls still come through.
   - **iPhone**: triple-click the side button → Guided Access → Start. (A normal app can't start it by itself; on school-supervised devices `requestGuidedAccessSession` does it automatically.)
5. Every 5 s the app sends `POST /api/phone/beat { locked }`.
   - The web **Start** button unlocks only once the phone reports locked (or "I don't have a phone" in Optional mode).
   - Unpinning or ending Guided Access mid-test = `PHONE_UNLOCKED` strike, and the exam blanks until the phone is locked again.
   - No heartbeat for 20 s = "no signal", shown to the organiser.
6. When the candidate submits, the time runs out, the organiser ends the attempt or taps **Free phone**, the beat answers `release: true` and the app unlocks.

## Run

```bash
cd mobile/codezis_lock
./setup.sh        # flutter create + native code + permissions
flutter run       # on a real phone (screen pinning and Guided Access don't work in emulators properly)
```

Build a release APK for candidates: `flutter build apk --release` (share the APK or publish on Play Store).
iOS needs an Apple developer account to install on phones outside your own.

## Limits (be honest with organisers)

- Android screen pinning can be force-exited by the user (hold Back + Overview). That is detected and recorded; it is not prevented. A fully unbreakable lock needs device-owner (enterprise) mode, which personal phones don't allow.
- A **second** phone is not covered. Colleges enforce that in the room.
