package dev.spinyl.mobile

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.database.ContentObserver
import android.net.Uri
import android.os.BatteryManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Surface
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
        registerReceiver(battery, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.let(::readBattery) // Android keeps the last one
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
        unregisterReceiver(battery)
        turn(false)
        super.onStop()
    }
    override fun onDestroy() {
        Page.detach(this)
        super.onDestroy()
    }

    private val battery = object : BroadcastReceiver() { override fun onReceive(context: Context, intent: Intent) = readBattery(intent) }
    private fun readBattery(now: Intent) {
        val level = now.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) * 100 / now.getIntExtra(BatteryManager.EXTRA_SCALE, 100).coerceAtLeast(1)
        val status = now.getIntExtra(BatteryManager.EXTRA_STATUS, 0)
        Page.battery = level to (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL)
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

    /**
     * The lyrics turn inside the page, but only as the phone itself would: with auto-rotate off they stay as the phone is locked.
     * The page is told 0 for upright, 1 and -1 for its sides.
     */
    private var tilt: Int? = null
    private var turning = false
    private fun tellTilt(now: Int) { if (now != tilt) { tilt = now; Page.call("tilt", "$now") } }
    private val sensor by lazy {
        object : OrientationEventListener(this) {
            override fun onOrientationChanged(angle: Int) {
                tellTilt(when (angle) { in 0..30, in 330..359 -> 0; in 240..300 -> 1; in 60..120 -> -1; else -> return }) // lying flat it has no angle
            }
        }
    }
    private val rotation = object : ContentObserver(Handler(Looper.getMainLooper())) { override fun onChange(self: Boolean) = followRotation() }
    private fun followRotation() {
        if (!turning) return
        if (Settings.System.getInt(contentResolver, Settings.System.ACCELEROMETER_ROTATION, 0) == 1) return sensor.enable()
        sensor.disable()
        tellTilt(when (Settings.System.getInt(contentResolver, Settings.System.USER_ROTATION, Surface.ROTATION_0)) { Surface.ROTATION_90 -> 1; Surface.ROTATION_270 -> -1; else -> 0 })
    }
    private fun turn(on: Boolean) {
        contentResolver.unregisterContentObserver(rotation)
        turning = on
        tilt = null
        if (!on) return sensor.disable()
        for (name in listOf(Settings.System.ACCELEROMETER_ROTATION, Settings.System.USER_ROTATION)) contentResolver.registerContentObserver(Settings.System.getUriFor(name), false, rotation)
        followRotation()
    }

    /** Back, when the page has nothing to go back to */
    abstract fun goBack()

    /** Runs something that opens another app. On the lock screen the phone is unlocked first. */
    abstract fun leave(then: (HostActivity) -> Unit)

    open fun setScreen(want: JSONObject) {
        val bars = window.insetsController ?: return
        if (want.getBoolean("bars")) bars.show(WindowInsets.Type.statusBars()) else bars.hide(WindowInsets.Type.statusBars())
        turn(want.getBoolean("turned"))
        if (want.getBoolean("awake")) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
}
