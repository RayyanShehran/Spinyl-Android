package dev.spinyl.mobile

import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.Bundle
import android.view.WindowInsets
import org.json.JSONObject

/** The page over the lock screen. NowPlaying opens it when the screen turns off while music plays. */
class LockActivity : HostActivity() {
    override val mode = "lock"
    private var after: (() -> Unit)? = null // what to do once the phone is unlocked

    private val unlocked = object : BroadcastReceiver() {
        // With a finger or a face it can be unlocked at any time. Then whatever was open before is there again.
        override fun onReceive(context: Context, intent: Intent) = done()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        open = this
        swiped = false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) for (way in intArrayOf(OVERRIDE_TRANSITION_OPEN, OVERRIDE_TRANSITION_CLOSE)) overrideActivityTransition(way, 0, 0)
        window.insetsController?.hide(WindowInsets.Type.navigationBars())
        registerReceiver(unlocked, IntentFilter(Intent.ACTION_USER_PRESENT), RECEIVER_NOT_EXPORTED)
    }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        after = null
        Page.attach(this, true)
    }
    override fun onDestroy() {
        unregisterReceiver(unlocked)
        if (open === this) open = null
        super.onDestroy()
    }

    private fun done() {
        val then = after
        after = null
        then?.invoke()
        finishAndRemoveTask()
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

    /** The phone's own lock screen is behind this one, and is there at once. After the screen was off, this one is there again. */
    fun goAway() {
        swiped = true
        finishAndRemoveTask()
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) @Suppress("DEPRECATION") overridePendingTransition(0, 0)
    }
    // The bar at the bottom is hidden, as Android would take the swipe up for its own gesture. The status bar has the notifications.
    override fun setScreen(want: JSONObject) {
        super.setScreen(want)
        window.insetsController?.hide(WindowInsets.Type.navigationBars())
    }
    override fun leave(then: (HostActivity) -> Unit) = unlock { then(this) }
    /** To the home screen, after Android has unlocked the phone. If it isn't unlocked, this screen stays. */
    override fun goBack() = leave { it.startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }

    companion object {
        @android.annotation.SuppressLint("StaticFieldLeak") // cleared in onDestroy
        var open: LockActivity? = null
            private set
        var swiped = false // away, and the phone wasn't unlocked since
    }
}
