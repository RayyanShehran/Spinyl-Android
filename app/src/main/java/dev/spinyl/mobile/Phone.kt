package dev.spinyl.mobile

import android.app.WallpaperColors
import android.app.WallpaperManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.service.notification.NotificationListenerService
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

    private var following = false

    /** For as long as the app runs */
    fun followNetwork(app: Context) {
        if (following) return
        following = true
        val manager = app.getSystemService(ConnectivityManager::class.java)
        wifi = free(manager.getNetworkCapabilities(manager.activeNetwork))
        manager.registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = now(free(capabilities))
            override fun onLost(network: Network) = now(false)
            private fun now(on: Boolean) { if (on != wifi) { wifi = on; Page.tellPhone() } }
        }, Handler(Looper.getMainLooper()))
    }

    private fun self(context: Context) = ComponentName(context, NowPlaying::class.java)
    private fun hasAccess(context: Context) = Settings.Secure.getString(context.contentResolver, "enabled_notification_listeners").orEmpty()
        .split(":").any { ComponentName.unflattenFromString(it) == self(context) }

    fun describe(context: Context): JSONObject {
        val access = hasAccess(context)
        if (access && !NowPlaying.isRunning) NotificationListenerService.requestRebind(self(context))
        val wallpaper = WallpaperManager.getInstance(context)
        val colors = wallpaper.getWallpaperColors(WallpaperManager.FLAG_LOCK) ?: wallpaper.getWallpaperColors(WallpaperManager.FLAG_SYSTEM)
        return JSONObject()
            .put("listener", access)
            .put("overlay", Settings.canDrawOverlays(context))
            .put("lock", lock(context))
            .put("dark", colors != null && colors.colorHints and WallpaperColors.HINT_SUPPORTS_DARK_TEXT != 0)
            .put("wifi", wifi)
            .put("h24", DateFormat.is24HourFormat(context))
    }

    fun turnOnAccess(from: Context) = open(from, Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
        .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, self(from).flattenToString()))

    fun appInfo(from: Context) {
        Toast.makeText(from, "Open the menu at the top right and choose \"Allow restricted settings\"", Toast.LENGTH_LONG).show()
        open(from, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "package:${from.packageName}".toUri()))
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
