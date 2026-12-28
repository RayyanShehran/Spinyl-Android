package dev.spinyl.mobile

import android.os.Bundle

/** The app, opened from its icon. From the lock screen, LockActivity becomes the app itself. */
class MainActivity : HostActivity() {
    override val mode = "app"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        open = this
    }
    override fun onStart() {
        super.onStart()
        LockActivity.open?.takeIf { it.mode == "app" }?.finishAndRemoveTask() // one app is enough
    }
    override fun onDestroy() {
        if (open === this) open = null
        super.onDestroy()
    }
    override fun goBack() { moveTaskToBack(true) }
    override fun leave(then: (HostActivity) -> Unit) = then(this)

    companion object {
        @android.annotation.SuppressLint("StaticFieldLeak") // cleared in onDestroy
        var open: MainActivity? = null
            private set
    }
}
