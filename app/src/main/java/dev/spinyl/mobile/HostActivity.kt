package dev.spinyl.mobile

import android.os.Bundle
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import org.json.JSONObject

/** A screen that shows the page: the app, or the lock screen. */
abstract class HostActivity : ComponentActivity() {
    abstract val mode: String
    lateinit var frame: FrameLayout
        private set
    protected var fresh = true

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.setDecorFitsSystemWindows(false)
        frame = FrameLayout(this)
        setContentView(frame)
        window.insetsController?.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        onBackPressedDispatcher.addCallback(this) { Page.call("back") { handled -> if (handled != "true") goBack() } }
    }
    override fun onStart() {
        super.onStart()
        Page.attach(this, fresh)
        fresh = false
    }
    override fun onResume() {
        super.onResume()
        Page.attach(this, false) // also after the settings, where something may have been turned on
        Page.tellSong()
    }
    override fun onDestroy() {
        Page.detach(this)
        super.onDestroy()
    }

    /** Back, when the page has nothing to go back to */
    abstract fun goBack()

    /** Runs something that opens another app. On the lock screen the phone is unlocked first. */
    abstract fun leave(then: (HostActivity) -> Unit)

    open fun setScreen(want: JSONObject) {
        val bars = window.insetsController ?: return
        if (want.getBoolean("bars")) bars.show(WindowInsets.Type.statusBars()) else bars.hide(WindowInsets.Type.statusBars())
        val dark = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
        bars.setSystemBarsAppearance(if (want.getBoolean("dark")) dark else 0, dark)
        if (want.getBoolean("awake")) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
}
