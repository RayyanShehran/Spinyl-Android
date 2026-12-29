package dev.spinyl.mobile

import android.net.Uri
import android.os.Bundle
import android.view.OrientationEventListener
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ValueCallback
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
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
        frame.setOnApplyWindowInsetsListener { _, insets ->
            Page.room = (insets.displayCutout?.safeInsetTop ?: 0) / resources.displayMetrics.density
            insets
        }
        window.insetsController?.systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        onBackPressedDispatcher.addCallback(this) { Page.call("back") { handled -> if (handled != "true") goBack() } }
    }
    override fun onStart() {
        super.onStart()
        Player.seen(this, true)
        Page.attach(this, fresh)
        fresh = false
    }
    override fun onResume() {
        super.onResume()
        Page.attach(this, false) // also after the settings, where something may have been turned on
        Page.tellSong()
    }
    override fun onStop() {
        Player.seen(this, false)
        sensor.disable()
        super.onStop()
    }
    override fun onDestroy() {
        Page.detach(this)
        super.onDestroy()
    }

    private var chosen: ValueCallback<Array<Uri>>? = null
    private val picker = registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        chosen?.onReceiveValue(uri?.let { arrayOf(it) })
        chosen = null
    }
    fun choosePhoto(to: ValueCallback<Array<Uri>>) {
        chosen?.onReceiveValue(null)
        chosen = to
        picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly))
    }

    /** The lyrics lie on their side inside the page, so auto-rotate doesn't matter. This tells on which side the phone lies. */
    private var flipped = false
    private val sensor by lazy {
        object : OrientationEventListener(this) {
            override fun onOrientationChanged(angle: Int) {
                val now = when (angle) { in 60..120 -> true; in 240..300 -> false; else -> return }
                if (now != flipped) { flipped = now; Page.call("tilt", "$now") }
            }
        }
    }

    /** Back, when the page has nothing to go back to */
    abstract fun goBack()

    /** Runs something that opens another app. On the lock screen the phone is unlocked first. */
    abstract fun leave(then: (HostActivity) -> Unit)

    open fun setScreen(want: JSONObject) {
        val bars = window.insetsController ?: return
        if (want.getBoolean("bars")) bars.show(WindowInsets.Type.statusBars()) else bars.hide(WindowInsets.Type.statusBars())
        flipped = false
        if (want.getBoolean("turned")) sensor.enable() else sensor.disable()
        if (want.getBoolean("awake")) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
}
