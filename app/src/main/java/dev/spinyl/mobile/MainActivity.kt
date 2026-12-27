package dev.spinyl.mobile

import android.net.Uri
import android.view.OrientationEventListener
import android.webkit.ValueCallback
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import org.json.JSONObject

class MainActivity : HostActivity() {
    override val mode = "app"
    override fun goBack() { moveTaskToBack(true) }
    override fun leave(then: (HostActivity) -> Unit) = then(this)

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
    override fun setScreen(want: JSONObject) {
        super.setScreen(want)
        flipped = false
        if (want.getBoolean("turned")) sensor.enable() else sensor.disable()
    }
    override fun onStop() {
        sensor.disable()
        super.onStop()
    }
}
