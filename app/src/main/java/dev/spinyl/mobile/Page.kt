package dev.spinyl.mobile

import android.annotation.SuppressLint
import android.content.Context
import android.content.MutableContextWrapper
import android.graphics.Color
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.HapticFeedbackConstants
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.net.toUri
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * The page with the record. There is one for the whole app, and it moves between the app and the lock screen, so the record that is
 * already there never has to be loaded twice.
 */
object Page {
    const val HOST = "appassets.androidplatform.net" // reserved by Google for pages inside an app, so it is never asked for on the internet
    private const val ADDRESS = "https://$HOST/web/index.html"
    private const val PROXY = "cors-proxy.spicetify.app"
    private val PHOTOS = listOf("discogs.com", "archive.org", "coverartarchive.org")

    private val main = Handler(Looper.getMainLooper())
    @SuppressLint("StaticFieldLeak") // it only holds an activity while that is open, see detach
    private var web: WebView? = null
    private var ready = false
    val there get() = web != null
    private var host: HostActivity? = null

    fun covers(context: Context) = File(context.cacheDir, "covers").apply { mkdirs() }

    /** Loads the page if it isn't there yet */
    fun start(context: Context): WebView = web ?: create(context.applicationContext).also { web = it; Phone.followNetwork(context.applicationContext); it.loadUrl(ADDRESS) }

    @SuppressLint("SetJavaScriptEnabled")
    private fun create(app: Context) = WebView(MutableContextWrapper(app)).apply {
        ready = false
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        setBackgroundColor(Color.TRANSPARENT)
        overScrollMode = View.OVER_SCROLL_NEVER
        isVerticalScrollBarEnabled = false
        isHapticFeedbackEnabled = false
        setOnLongClickListener { true }
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            textZoom = 100
            userAgentString = "Spinyl/${BuildConfig.VERSION_NAME}" // Discogs wants every request to say which app it is from
            setSupportZoom(false)
        }
        addJavascriptInterface(Bridge(), "Android")
        webViewClient = Client(app)
        webChromeClient = Chrome()
    }

    fun attach(to: HostActivity, fresh: Boolean) {
        val page = start(to)
        if (page.parent !== to.frame) {
            (page.parent as? ViewGroup)?.removeView(page)
            (page.context as MutableContextWrapper).baseContext = to
            to.frame.addView(page, ViewGroup.LayoutParams(-1, -1))
        }
        val moved = host !== to
        host = to
        tellPhone()
        if (moved || fresh) call("setMode", "\"${to.mode}\",$fresh")
    }

    /** The lock screen has become the app, or the other way round, in the same window */
    fun turn(from: HostActivity) { if (host === from) call("setMode", "\"${from.mode}\",false,true") }

    /** The activity is gone for good, so the page lets go of it */
    fun detach(from: HostActivity) {
        val page = web ?: return
        if (page.parent === from.frame) {
            from.frame.removeView(page)
            (page.context as MutableContextWrapper).baseContext = from.applicationContext
        }
        if (host === from) host = null
    }

    fun call(function: String, arguments: String = "", then: ((String) -> Unit)? = null) {
        if (ready) web?.evaluateJavascript("Phone.$function?.($arguments)") { then?.invoke(it) } else then?.invoke("null")
    }
    /** Runs once the page can be drawn as it is now */
    fun whenDrawn(then: () -> Unit) {
        val page = web ?: return then()
        page.postVisualStateCallback(0, object : WebView.VisualStateCallback() { override fun onComplete(id: Long) = then() })
    }
    fun tellSong() = call("setState", Player.state()?.toString() ?: "null")
    /** How far the camera comes down from the top of the screen, as the page counts */
    var room = 0f
        set(value) { if (value != field) { field = value; tellRoom() } }
    private fun tellRoom() = call("setRoom", "$room")
    /** In percent, and if the phone is charging */
    var battery = 0 to false
        set(value) { if (value != field) { field = value; tellBattery() } }
    private fun tellBattery() { if (battery.first > 0) call("setBattery", "${battery.first},${battery.second}") }
    fun tellPhone() { val page = web ?: return; call("setPhone", Phone.describe(page.context).toString()) }

    /** What the page asks for */
    private class Bridge {
        @JavascriptInterface
        fun send(text: String) {
            val message = JSONObject(text)
            main.post { heard(message.getString("what"), message) }
        }
    }
    private fun heard(what: String, message: JSONObject) {
        val here = host
        when (what) {
            "play", "pause", "next", "back", "seek" -> Player.command(what, message.optLong("value"))
            "ready" -> {
                ready = true
                tellPhone()
                tellRoom()
                tellBattery()
                here?.let { call("setMode", "\"${it.mode}\",true") }
                tellSong()
            }
            "screen" -> here?.setScreen(message.getJSONObject("value"))
            "away" -> (here as? LockActivity)?.goAway()
            "vinyl" -> Player.hasVinyl(message.getString("value"))
            // The arm has come to where letting go of it changes the song
            "tick" -> web?.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY)
            "open" -> here?.leave { Phone.link(it, message.getString("value")) }
            "spotify" -> here?.leave { Phone.spotify(it) }
            "spinyl" -> (here as? LockActivity)?.openApp()
            "listener" -> here?.let { Phone.turnOnAccess(it) }
            "appInfo" -> here?.let { Phone.appInfo(it) }
            "xiaomi" -> here?.let { Phone.xiaomi(it) }
            "fonts" -> web?.context?.applicationContext?.let { context -> Thread { val all = Fonts.list(context); main.post { call("setFonts", all.toString()) } }.start() }
            "lock" -> here?.let { Phone.turnLock(it, message.getBoolean("value")); tellPhone() }
        }
    }

    private class Client(private val app: Context) : WebViewClient() {
        // Nothing but the app's own page is ever opened in here
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = request.url.host != HOST

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            val url = request.url
            return when (url.host) {
                HOST -> own(url)
                // Its photos can't be read by a page, so the app loads them. The desktop's engine would ask Spicetify's server to pass
                // them on, and on the phone those are loaded straight from where they are too.
                "i.discogs.com" -> photo(url, request)
                PROXY -> photo(url.toString().substringAfter("$PROXY/").toUri(), request)
                else -> null
            }
        }

        private fun own(url: Uri): WebResourceResponse {
            val path = url.path.orEmpty()
            val type = when (path.substringAfterLast('.')) { "html" -> "text/html"; "js" -> "text/javascript"; "css" -> "text/css"; "woff2" -> "font/woff2"; "jpg" -> "image/jpeg"; else -> "application/octet-stream" }
            return try {
                val file = when {
                    path.startsWith("/web/") -> app.assets.open(path.drop(1))
                    path.startsWith("/font/") -> Fonts.open(app, url)
                    path.startsWith("/cover/") -> File(covers(app), File(path).name).inputStream()
                    else -> return nothing(404)
                }
                WebResourceResponse(type, if (type.startsWith("text")) "utf-8" else null, 200, "OK", mapOf("Cache-Control" to if (path.startsWith("/cover/")) "max-age=31536000" else "no-cache"), file)
            } catch (e: java.io.IOException) { nothing(404) }
        }

        private fun photo(url: Uri, request: WebResourceRequest): WebResourceResponse {
            val name = url.host.orEmpty()
            if (request.method != "GET" || url.scheme != "https" || PHOTOS.none { name == it || name.endsWith(".$it") }) return nothing(403)
            return try {
                val c = URL(url.toString()).openConnection() as HttpURLConnection
                c.connectTimeout = 9000
                c.readTimeout = 9000
                request.requestHeaders["User-Agent"]?.let { c.setRequestProperty("User-Agent", it) }
                c.setRequestProperty("Accept", "image/*")
                val code = c.responseCode
                if (code != 200) { c.disconnect(); return nothing(if (code in 400..599) code else 502) }
                WebResourceResponse(c.contentType?.substringBefore(';') ?: "image/jpeg", null, 200, "OK", mapOf("Access-Control-Allow-Origin" to "*"), c.inputStream)
            } catch (e: java.io.IOException) { nothing(504) }
        }

        private fun nothing(code: Int) = WebResourceResponse("text/plain", "utf-8", code, "No", mapOf("Access-Control-Allow-Origin" to "*"), ByteArrayInputStream(ByteArray(0)))

        // Android may end the page to get memory back. It starts again where it is shown.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
            if (web === view) { web = null; ready = false; host?.let { attach(it, true) } }
            return true
        }
    }

    private class Chrome : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, chosen: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            val here = host ?: return false
            here.choosePhoto(chosen)
            return true
        }
        override fun onConsoleMessage(message: ConsoleMessage): Boolean {
            if (BuildConfig.DEBUG) android.util.Log.d("SpinylPage", "${message.messageLevel()} ${message.message()} (${message.sourceId().substringAfterLast('/')}:${message.lineNumber()})")
            return true
        }
    }
}
