package dev.spinyl.mobile

import android.app.ActivityManager
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.view.WindowInsets
import org.json.JSONObject

/**
 * The page over the lock screen. NowPlaying opens it when the screen turns off while music plays.
 *
 * Its vinyl icon makes it the app itself, once the phone is unlocked. Opening MainActivity instead would be a change between two
 * apps for Android, with its own animation and an old picture of the app, and no app can turn that off everywhere.
 */
class LockActivity : HostActivity() {
    override var mode = "lock"
        private set
    private var under = false // the app was open in here when the screen went off, so it is there again after the lock screen
    private var after: (() -> Unit)? = null // what to do once the phone is unlocked

    private val unlocked = object : BroadcastReceiver() {
        // With a finger or a face it can be unlocked at any time. Then whatever was open before is there again.
        override fun onReceive(context: Context, intent: Intent) = done()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        if (savedInstanceState?.getBoolean("app") == true) mode = "app"
        super.onCreate(savedInstanceState)
        open = this
        swiped = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) for (way in intArrayOf(OVERRIDE_TRANSITION_OPEN, OVERRIDE_TRANSITION_CLOSE)) overrideActivityTransition(way, 0, 0)
        if (mode == "app") settle() else window.insetsController?.hide(WindowInsets.Type.navigationBars())
        registerReceiver(unlocked, IntentFilter(Intent.ACTION_USER_PRESENT), RECEIVER_NOT_EXPORTED)
    }
    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        outState.putBoolean("app", mode == "app" || under)
    }
    /** The screen went off again */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        after = null
        swiped = false
        if (mode == "app") {
            under = inFront
            mode = "lock"
            frame.removeCallbacks(settling)
            setShowWhenLocked(true)
            requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_FULL_USER
            inRecents(false)
        }
        Page.attach(this, true)
    }
    private var inFront = false
    // Not in onStart: Android calls that before onNewIntent when this was behind another app
    override fun onResume() {
        super.onResume()
        inFront = true
    }
    override fun onStop() {
        // Left for another app, and not only because the screen went off
        if (getSystemService(PowerManager::class.java).isInteractive) inFront = false
        if (mode == "app") settle()
        super.onStop()
    }
    override fun onDestroy() {
        frame.removeCallbacks(settling)
        unregisterReceiver(unlocked)
        if (open === this) open = null
        super.onDestroy()
    }

    private fun done() {
        val then = after
        after = null
        if (mode == "app") return
        then?.invoke()
        if (mode == "lock") close()
    }
    private fun unlock(then: () -> Unit) {
        after = then
        val guard = getSystemService(KeyguardManager::class.java)
        if (!guard.isKeyguardLocked) return done()
        guard.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() { if (after != null) done() }
            override fun onDismissCancelled() { after = null }
            override fun onDismissError() { after = null }
        })
    }

    /** From the icon: asks for the finger or the PIN, and then this is the app */
    fun openApp() { if (mode == "lock") unlock { become() } }
    private fun become() {
        mode = "app"
        under = false
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        window.insetsController?.show(WindowInsets.Type.navigationBars())
        Page.turn(this)
        frame.postDelayed(settling, 1000) // once nothing moves any more
    }
    private val settling = Runnable { settle() }
    /** From now on it is an app like any other: behind the phone's lock screen, and the only one of Spinyl among the recent ones */
    private fun settle() {
        frame.removeCallbacks(settling)
        setShowWhenLocked(false)
        requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
        inRecents(true)
        MainActivity.open?.finishAndRemoveTask()
    }
    private fun inRecents(shown: Boolean) {
        getSystemService(ActivityManager::class.java).appTasks.find { it.taskInfo?.taskId == taskId }?.setExcludeFromRecents(!shown)
    }

    /** The lock screen is over. The app is there again if it was open under it. */
    fun close() {
        if (!under) return finishAndRemoveTask()
        become()
        settle()
    }
    /** The phone's own lock screen is behind this one, and is there at once. After the screen was off, this one is there again. */
    fun goAway() {
        swiped = true
        close()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) @Suppress("DEPRECATION") overridePendingTransition(0, 0)
    }
    // The bar at the bottom is hidden, as Android would take the swipe up for its own gesture. The status bar has the notifications.
    override fun setScreen(want: JSONObject) {
        super.setScreen(want)
        if (mode == "lock") window.insetsController?.hide(WindowInsets.Type.navigationBars())
    }
    override fun leave(then: (HostActivity) -> Unit) = if (mode == "app") then(this) else unlock { then(this) }
    /** Like the swipe up */
    override fun goBack() { if (mode == "app") moveTaskToBack(true) else goAway() }

    companion object {
        @android.annotation.SuppressLint("StaticFieldLeak") // cleared in onDestroy
        var open: LockActivity? = null
            private set
        /** Only while it is the lock screen */
        val shown get() = open?.takeIf { it.mode == "lock" }
        var swiped = false // away, and the phone wasn't unlocked since
    }
}
