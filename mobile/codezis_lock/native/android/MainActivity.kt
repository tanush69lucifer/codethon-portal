package com.genzis.codezis_lock

import android.app.ActivityManager
import android.content.Context
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

// Lock = Android lock task mode. On a normal (not device-owner) phone this is
// "screen pinning": Android asks the user once to pin the app, then Home/Recents
// are blocked until the app calls stopLockTask(). The user can still force-unpin
// (hold Back + Overview); the app sees that as isLocked=false and the portal
// records a violation. Incoming calls still ring through the pinned app.
class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "codezis/lock").setMethodCallHandler { call, result ->
            when (call.method) {
                "start" -> {
                    try {
                        startLockTask()
                        result.success(true)
                    } catch (e: Exception) {
                        result.success(false)
                    }
                }
                "stop" -> {
                    try { stopLockTask() } catch (_: Exception) {}
                    result.success(null)
                }
                "isLocked" -> result.success(isInLockTask())
                else -> result.notImplemented()
            }
        }
    }

    private fun isInLockTask(): Boolean {
        val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
        } else {
            @Suppress("DEPRECATION")
            am.isInLockTaskMode
        }
    }
}
