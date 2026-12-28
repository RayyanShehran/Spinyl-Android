package dev.spinyl.mobile

import android.content.Context
import android.content.pm.PackageManager
import android.graphics.fonts.SystemFonts
import android.net.Uri
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.zip.ZipFile

/**
 * The fonts that are on the phone, for a clock like the one on its own lock screen. Android doesn't tell which font that clock has, so
 * the page shows them to choose from. They are only read where they are: none is copied or sent anywhere.
 */
object Fonts {
    // The apps that draw Samsung's lock screen and its clocks
    private val CLOCKS = listOf("com.android.systemui", "com.samsung.android.app.aodservice", "com.samsung.android.app.dressroom", "com.samsung.android.app.clockpackage")
    private val FONT = Regex(".*\\.(ttf|otf)", RegexOption.IGNORE_CASE)
    // Fonts of other scripts, symbols, and slanted ones
    private val OTHER = Regex("(noto|.*(cjk|emoji|symbol|icon|italic|oblique|barcode)).*", RegexOption.IGNORE_CASE)
    private val TEXT = listOf("OneUISans", "SamsungOne", "SamsungSans", "SECRoboto", "GoogleSansText", "GoogleSans", "MiSans")
    private const val LARGEST = 6_000_000L

    private fun system() = SystemFonts.getAvailableFonts().mapNotNull { it.file }.filter { FONT.matches(it.name) }.distinctBy { it.path }.sortedBy { it.name }
    private fun source(context: Context, app: String) = try { context.packageManager.getApplicationInfo(app, 0).sourceDir } catch (_: PackageManager.NameNotFoundException) { null }

    fun list(context: Context): JSONArray {
        val all = JSONArray()
        fun add(id: String, name: String) { all.put(JSONObject().put("id", id).put("name", name)) }
        for (app in CLOCKS) try {
            ZipFile(source(context, app) ?: continue).use { zip ->
                zip.entries().asSequence().filter { FONT.matches(it.name) && it.size < LARGEST && !OTHER.matches(it.name.substringAfterLast('/')) }.sortedBy { it.name }
                    .forEach { add("$app!${it.name}", it.name.substringAfterLast('/').substringBeforeLast('.')) }
            }
        } catch (_: IOException) {}
        for (file in system()) if (!OTHER.matches(file.name) && file.length() < LARGEST) add(file.path, file.nameWithoutExtension)
        return all
    }

    /** /font/clock?id= is one of the list, /font/text the font of the phone's own texts */
    fun open(context: Context, url: Uri): InputStream {
        if (url.path == "/font/text") return TEXT.firstNotNullOfOrNull { name -> system().filter { it.name.startsWith(name, true) && !OTHER.matches(it.name) && it.length() < LARGEST }.let { found -> found.firstOrNull { "semibold" in it.name.lowercase() || "600" in it.name } ?: found.firstOrNull() } }?.inputStream() ?: throw IOException()
        val id = url.getQueryParameter("id").orEmpty()
        system().firstOrNull { it.path == id }?.let { return it.inputStream() }
        val (app, name) = id.split("!", limit = 2).takeIf { it.size == 2 && it[0] in CLOCKS && FONT.matches(it[1]) } ?: throw IOException()
        return ZipFile(source(context, app) ?: throw IOException()).use { zip -> zip.getInputStream(zip.getEntry(name) ?: throw IOException()).readBytes().inputStream() }
    }
}
