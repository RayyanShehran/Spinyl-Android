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
import android.os.SystemClock
import android.view.WindowInsets
import android.view.animation.AccelerateInterpolator
import org.json.JSONObject

/**
 * The page over the lock screen. Player opens it when the screen turns off while music plays.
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
        override fun onReceive(context: Context, intent: Intent) { if (intent.action == Intent.ACTION_SCREEN_ON) woken() else done() }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        if (savedInstanceState?.getBoolean("app") == true) mode = "app"
        super.onCreate(savedInstanceState)
        open = this
        swiped = false
        Diary.note(this, "lock screen made")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) for (way in intArrayOf(OVERRIDE_TRANSITION_OPEN, OVERRIDE_TRANSITION_CLOSE)) overrideActivityTransition(way, 0, 0)
        if (mode == "app") settle() else window.insetsController?.hide(WindowInsets.Type.systemBars())
        registerReceiver(unlocked, IntentFilter(Intent.ACTION_USER_PRESENT).apply { addAction(Intent.ACTION_SCREEN_ON) }, RECEIVER_NOT_EXPORTED)
        if (mode == "lock") screenOff()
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
        screenOff()
        Page.attach(this, true)
    }
    private var inFront = false
    override fun onStart() {
        super.onStart()
        if (mode == "lock" && awake) woken() // Android tells of the screen later than this
    }
    // Not in onStart: Android calls that before onNewIntent when this was behind another app
    override fun onResume() {
        super.onResume()
        inFront = true
    }
    override fun onStop() {
        // Left for another app, and not only because the screen went off
        if (awake) inFront = false
        if (mode == "app") settle() else if (!awake) darken()
        super.onStop()
    }
    override fun onDestroy() {
        frame.removeCallbacks(settling)
        for (it in arrayOf(watching, settlingPage, lighting)) frame.removeCallbacks(it)
        unregisterReceiver(unlocked)
        Diary.note(this, "lock screen gone")
        if (open === this) open = null
        super.onDestroy()
    }

    /**
     * A finger or a face goes straight through to what was open before, as on the phone's own lock screen. Not every phone says so
     * with ACTION_USER_PRESENT while an app is over its lock screen: some only count as unlocked. So it is looked at as well, all the
     * time while the screen is on, and a few times after it went off, as phones may lock a little later.
     */
    private var locked = false // it was, since the screen went off. A phone that stays unlocked near a watch keeps this lock screen.
    private val watching = Runnable { watch() }
    private val awake get() = getSystemService(PowerManager::class.java).isInteractive
    private var wokenAt = 0L
    private var offAt = 0L
    private fun screenOff() {
        locked = false
        wokenAt = 0
        offAt = SystemClock.uptimeMillis()
        if (!awake) darken()
        frame.removeCallbacks(watching)
        for (wait in longArrayOf(100, 1500, 6000, 31000)) frame.postDelayed(watching, wait)
    }
    /**
     * The screen turns on from black, and this one comes out of the dark in a moment. With a finger the phone is unlocked by then, and this one
     * is gone before it was seen, so it is as without Spinyl.
     */
    private fun darken() {
        wokenAt = 0
        frame.animate().cancel()
        frame.alpha = 0f
        for (it in arrayOf(settlingPage, lighting)) frame.removeCallbacks(it)
        Page.call("setDark", "true")
    }
    /**
     * Spotify may only tell now what was skipped to on another device meanwhile. Until the page has the song that plays in its place, it stays
     * dark: the last vinyl and its arm would be seen for a moment otherwise. It is never dark for much longer than the phone takes anyway.
     */
    private val settlingPage = Runnable { settlePage() }
    private val lighting = Runnable { light() }
    private fun settlePage() {
        val woke = wokenAt
        if (mode != "lock" || isFinishing || woke == 0L) return
        Page.call("settle") { there ->
            if (wokenAt != woke) return@call
            if (there == "true" && SystemClock.uptimeMillis() - woke >= Player.doubt()) Page.whenDrawn { if (wokenAt == woke) light() }
            else frame.postDelayed(settlingPage, 30)
        }
    }
    private fun light() {
        for (it in arrayOf(settlingPage, lighting)) frame.removeCallbacks(it)
        if (mode != "lock" || isFinishing || wokenAt == 0L) return
        Page.call("setDark", "false")
        frame.animate().alpha(1f).setDuration(260).setInterpolator(AccelerateInterpolator(1.5f)).start()
    }
    private fun woken() {
        if (mode != "lock" || isFinishing) return
        if (wokenAt == 0L) {
            // Still there from a song that is gone or was paused long ago, mostly in the night. The phone's own lock screen is there instead.
            if (Player.longPaused()) return close()
            wokenAt = SystemClock.uptimeMillis()
            // Unlocked already, so the phone goes on by itself, in its own way
            if (locked && !getSystemService(KeyguardManager::class.java).isDeviceLocked) return done()
            frame.postDelayed(lighting, DARKEST)
            settlePage()
        }
        watch()
    }
    private fun watch() {
        if (mode != "lock" || isFinishing) return
        val guard = getSystemService(KeyguardManager::class.java)
        if (guard.isDeviceLocked) locked = true
        // Turned on again at once, Android may not have stopped this one, and tells of the screen late
        if (!awake) { if (SystemClock.uptimeMillis() - offAt < 3000) frame.postDelayed(watching, 50); return }
        if (wokenAt == 0L) return woken()
        frame.removeCallbacks(watching)
        // This one can be here a moment before the phone's own lock screen
        if (guard.isDeviceSecure && !guard.isKeyguardLocked && (locked || SystemClock.uptimeMillis() - offAt > 1000)) return done()
        if (locked && !guard.isDeviceLocked && after == null) {
            locked = false
            unlock(again = { locked = true }) { } // the phone's own lock screen is still there, and goes without asking again
        }
        frame.postDelayed(watching, if (SystemClock.uptimeMillis() - wokenAt < 2000) 30 else 150)
    }

    private fun done() {
        val then = after
        after = null
        if (mode == "app") return
        then?.invoke()
        over()
    }
    /** It goes softly if it was seen */
    fun over() {
        if (mode != "lock") return
        val fades = !under && frame.alpha == 1f // seen by now, so it doesn't go at once
        if (fades && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, android.R.anim.fade_out)
        close()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) @Suppress("DEPRECATION") overridePendingTransition(0, if (fades) android.R.anim.fade_out else 0)
    }
    private fun unlock(again: () -> Unit = {}, then: () -> Unit) {
        after = then
        val guard = getSystemService(KeyguardManager::class.java)
        if (!guard.isKeyguardLocked) return done()
        guard.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
            override fun onDismissSucceeded() { if (after != null) done() }
            override fun onDismissCancelled() { after = null }
            override fun onDismissError() { after = null; again() }
        })
    }

    /** From the icon: asks for the finger or the PIN, and then this is the app */
    fun openApp() { if (mode == "lock") unlock { become() } }
    private fun become() {
        for (it in arrayOf(settlingPage, lighting)) frame.removeCallbacks(it)
        Page.call("setDark", "false")
        frame.animate().cancel()
        frame.alpha = 1f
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
    // Only the background is behind the clock. The phone brings its status bar back for a moment when it is swiped down. The bar at the
    // bottom is hidden too, as Android would take the swipe up for its own gesture.
    override fun setScreen(want: JSONObject) {
        super.setScreen(want)
        if (mode == "lock") window.insetsController?.hide(WindowInsets.Type.systemBars())
    }
    override fun leave(then: (HostActivity) -> Unit) = if (mode == "app") then(this) else unlock { then(this) }
    /** Like the swipe up */
    override fun goBack() { if (mode == "app") moveTaskToBack(true) else goAway() }

    companion object {
        private const val DARKEST = 650L
        @android.annotation.SuppressLint("StaticFieldLeak") // cleared in onDestroy
        var open: LockActivity? = null
            private set
        /** Only while it is the lock screen */
        val shown get() = open?.takeIf { it.mode == "lock" && !it.isFinishing }
        /**
         * Before it is opened. When it is the app, it is behind the phone's lock screen, and Android tells it to be the lock screen only once
         * it can be seen, so it never would. In front it may be seen again, and behind another app a new one comes in its place.
         */
        fun makeWay() {
            val old = open?.takeIf { it.mode == "app" && !it.isFinishing } ?: return
            if (old.inFront) old.setShowWhenLocked(true) else old.finishAndRemoveTask()
        }
        var swiped = false // away, and the phone wasn't unlocked since
    }
}
