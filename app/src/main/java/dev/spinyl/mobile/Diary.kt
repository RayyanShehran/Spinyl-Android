package dev.spinyl.mobile

import android.app.Activity
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.Process
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * What happened to the lock screen lately, to find out why it stayed away. It stays on the phone unless somebody shares it, and has no songs
 * in it. A gap where the screen went off means that Android had stopped Spinyl, and why it did is at the end.
 */
object Diary {
    private const val LINES = 400
    private val writer = Handler(HandlerThread("diary").apply { start() }.looper)
    private var begun = false
    private fun file(context: Context) = File(context.filesDir, "diary.txt")
    private fun time(at: Long) = SimpleDateFormat("MM-dd HH:mm:ss", Locale.ROOT).format(Date(at))

    fun note(context: Context, what: String) {
        val app = context.applicationContext
        val line = "${time(System.currentTimeMillis())} $what\n"
        writer.post {
            try {
                val file = file(app)
                if (!begun) { begun = true; file.appendText("${time(System.currentTimeMillis())} --- Spinyl ${BuildConfig.VERSION_NAME} started, process ${Process.myPid()}\n") }
                file.appendText(line)
                if (file.length() > 80_000) file.writeText(file.readLines().takeLast(LINES).joinToString("\n", postfix = "\n"))
            } catch (_: java.io.IOException) {} // no room on the phone
        }
    }

    fun report(context: Context): String {
        val ends = context.getSystemService(ActivityManager::class.java).getHistoricalProcessExitReasons(context.packageName, 0, 12).joinToString("\n") {
            "${time(it.timestamp)} ${name(it.reason)}, ${it.description}, importance ${it.importance}, ${it.pss / 1024} MB, ${it.processName.substringAfter(context.packageName)}"
        }
        val lines = try { file(context).readLines().takeLast(LINES).joinToString("\n") } catch (_: java.io.IOException) { "nothing yet" }
        return "Spinyl ${BuildConfig.VERSION_NAME}, Android ${Build.VERSION.RELEASE}, ${Build.MODEL}\nlistener allowed ${Phone.hasAccess(context)}, ${Player.describe()}\n\nWhy Android ended it:\n$ends\n\nWhat happened:\n$lines"
    }
    private fun name(reason: Int) = when (reason) {
        ApplicationExitInfo.REASON_LOW_MEMORY -> "low memory"
        ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE -> "crash"
        ApplicationExitInfo.REASON_ANR -> "didn't answer"
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "used too much"
        ApplicationExitInfo.REASON_FREEZER -> "freezer"
        ApplicationExitInfo.REASON_USER_REQUESTED -> "closed by the user"
        else -> "reason $reason"
    }
}

/** Hold Spinyl's icon > Share report */
class ReportActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, Diary.report(this)), null))
        finish()
    }
}
