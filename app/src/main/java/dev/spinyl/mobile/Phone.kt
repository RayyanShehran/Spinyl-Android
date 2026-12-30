package dev.spinyl.mobile

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.text.format.DateFormat
import android.widget.Toast
import androidx.core.net.toUri
import org.json.JSONObject

/** What the phone allows and how it is set. */
object Phone {
    private fun saved(context: Context) = context.getSharedPreferences("spinyl", Context.MODE_PRIVATE)
    fun lock(context: Context) = saved(context).getBoolean("lock", false)
    private fun setLock(context: Context, on: Boolean) = saved(context).edit().putBoolean("lock", on).apply()

    /** Wi-Fi or a cable, but not the hotspot of another phone, as far as Android can tell. The page looks for new vinyls only then. */
    private var wifi = false
    private fun free(network: NetworkCapabilities?) = network != null && network.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) &&
        (network.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || network.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))

    /** Whether the connection really gets to the internet, as Android has checked: Wi-Fi without it, or one that asks to sign in first, doesn't */
    private var online = false
    private fun works(network: NetworkCapabilities?) = network != null && network.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)

    private var following = false

    /** For as long as the app runs */
    fun followNetwork(app: Context) {
        if (following) return
        following = true
        val manager = app.getSystemService(ConnectivityManager::class.java)
        manager.getNetworkCapabilities(manager.activeNetwork).let { wifi = free(it); online = works(it) }
        manager.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = now(free(capabilities), works(capabilities))
            override fun onLost(network: Network) = now(false, false)
            private fun now(free: Boolean, works: Boolean) { if (free != wifi || works != online) { wifi = free; online = works; Page.tellPhone() } }
        }, Handler(Looper.getMainLooper()))
    }

    private fun self(context: Context) = ComponentName(context, NowPlaying::class.java)
    fun hasAccess(context: Context) = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
        .split(":").any { ComponentName.unflattenFromString(it) == self(context) }

    fun describe(context: Context): JSONObject {
        val access = hasAccess(context)
        if (access) Player.start(context) else Player.stop()
        return JSONObject()
            .put("listener", access)
            .put("overlay", Settings.canDrawOverlays(context))
            .put("lock", lock(context))
            .put("wifi", wifi)
            .put("online", online)
            .put("brand", "${Build.MANUFACTURER} ${Build.BRAND}")
            .put("h24", DateFormat.is24HourFormat(context))
    }

    fun turnOnAccess(from: Context) = open(from, Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, self(from).flattenToString()))

    fun appInfo(from: Context) {
        Toast.makeText(from, "Open the menu at the top right and choose \"Allow restricted settings\"", Toast.LENGTH_LONG).show()
        open(from, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${from.packageName}".toUri()))
    }

    /** Xiaomi's own page for what else an app may do. Its switches can't be read, and it has moved between versions. */
    fun xiaomi(from: Context) {
        val page = Intent("miui.intent.action.APP_PERM_EDITOR").putExtra("extra_pkgname", from.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        val details = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${from.packageName}".toUri())
        try { from.startActivity(page) } catch (_: android.content.ActivityNotFoundException) { open(from, details) } catch (_: SecurityException) { open(from, details) }
    }

    fun turnLock(from: Context, on: Boolean) {
        setLock(from, on)
        if (on && !Settings.canDrawOverlays(from)) open(from, Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, "package:${from.packageName}".toUri()))
    }

    fun spotify(from: Context) {
        val app = from.packageManager.getLaunchIntentForPackage(SPOTIFY)
        if (app != null) open(from, app) else Toast.makeText(from, "Spotify isn't installed on this phone", Toast.LENGTH_LONG).show()
    }

    fun link(from: Context, address: String) {
        val uri: Uri = address.toUri()
        if (uri.scheme == "https") open(from, Intent(Intent.ACTION_VIEW, uri))
    }

    private fun open(from: Context, intent: Intent) {
        try { from.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        catch (e: android.content.ActivityNotFoundException) { Toast.makeText(from, "No app on this phone can open that", Toast.LENGTH_LONG).show() }
    }
}
