package dev.spinyl.mobile

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.Color
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.HandlerThread
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import android.service.notification.NotificationListenerService
import android.view.KeyEvent
import org.json.JSONObject
import java.io.File
import java.util.zip.CRC32
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

const val SPOTIFY = "com.spotify.music"

/**
 * Follows what Spotify plays, through Android's media controls. Android lets only apps with notification access do that, so this is
 * a notification listener, but it doesn't look at notifications. It also opens the lock screen when the screen turns off.
 */
class NowPlaying : NotificationListenerService() {
    private val main = Handler(Looper.getMainLooper())
    private val worker = HandlerThread("covers").apply { start() }
    private val background = Handler(worker.looper)
    private var controller: MediaController? = null
    private var pausedAt = 0L

    private val changes = object : MediaController.Callback() {
        override fun onMetadataChanged(metadata: MediaMetadata?) = changed()
        override fun onPlaybackStateChanged(state: PlaybackState?) = changed()
        override fun onSessionDestroyed() = follow(null)
    }
    private val sessions = MediaSessionManager.OnActiveSessionsChangedListener { follow(it) }
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> screenOff()
                Intent.ACTION_USER_PRESENT -> LockActivity.swiped = false
            }
        }
    }

    override fun onListenerConnected() {
        running = this
        val manager = getSystemService(MediaSessionManager::class.java)
        val self = ComponentName(this, NowPlaying::class.java)
        manager.removeOnActiveSessionsChangedListener(sessions)
        manager.addOnActiveSessionsChangedListener(sessions, self, main)
        follow(manager.getActiveSessions(self))
        registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_USER_PRESENT) }, RECEIVER_NOT_EXPORTED)
        Page.tellPhone()
    }

    override fun onListenerDisconnected() = stop()
    override fun onDestroy() { stop(); worker.quitSafely(); super.onDestroy() }
    private fun stop() {
        if (running !== this) return
        running = null
        getSystemService(MediaSessionManager::class.java).removeOnActiveSessionsChangedListener(sessions)
        unregisterReceiver(screen)
        follow(null)
    }

    private fun follow(all: List<MediaController>?) {
        val next = all?.firstOrNull { it.packageName == SPOTIFY }
        if (next?.sessionToken == controller?.sessionToken && next != null) return
        controller?.unregisterCallback(changes)
        controller = next
        next?.registerCallback(changes, main)
        changed()
    }

    private val playing get() = controller?.playbackState?.let { it.state in ON } == true

    /** Reads the song on the worker, as its cover has to be saved as a file for the page. */
    private var shownTitle: String? = null
    private var shownArt = ""
    private fun changed() {
        pausedAt = if (playing) 0 else if (pausedAt == 0L) SystemClock.elapsedRealtime() else pausedAt
        // The record is looked for while the screen is still off, so it is there when it turns on
        if (playing && Phone.lock(this)) Page.start(this)
        val now = controller
        background.removeCallbacksAndMessages(null)
        val metadata = now?.metadata
        // The cover comes a moment after a new song's name. Until then there is none, or Spotify's icon for a missing one. The page waits for it.
        background.post { tell(now, metadata) }
    }

    private fun tell(from: MediaController?, metadata: MediaMetadata?) {
        val state = from?.playbackState
        val title = metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)
        val id = metadata?.getString(MediaMetadata.METADATA_KEY_MEDIA_ID).orEmpty()
        val art = cover(metadata)?.let { "https://${Page.HOST}/cover/${keep(it)}" } ?: metadata?.getString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI)?.takeIf { it.startsWith("https://") }
        // A cover that was there already stays, also if Spotify takes it back for a moment
        shownArt = art ?: if (title == shownTitle) shownArt else ""
        shownTitle = title
        val song = if (state == null || title.isNullOrEmpty() || id.startsWith("spotify:ad:")) null else JSONObject().apply {
            put("title", title)
            put("artist", metadata.getString(MediaMetadata.METADATA_KEY_ARTIST).orEmpty())
            put("albumArtist", metadata.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST).orEmpty())
            put("album", metadata.getString(MediaMetadata.METADATA_KEY_ALBUM).orEmpty())
            put("id", id)
            put("duration", metadata.getLong(MediaMetadata.METADATA_KEY_DURATION))
            put("art", shownArt)
        }
        main.post {
            // Spotify may go to sleep after a long pause. On the lock screen its last song stays, so it can be played again there.
            if (from === controller) { if (from != null || LockActivity.open == null) song0 = song; Page.tellSong() }
        }
    }
    private var song0: JSONObject? = null

    /** The song as it is right now, for the page */
    private fun state(): JSONObject? {
        val song = song0 ?: return null
        val state = controller?.playbackState ?: return song.put("playing", false)
        val on = state.state == PlaybackState.STATE_PLAYING
        val gone = if (on) ((SystemClock.elapsedRealtime() - state.lastPositionUpdateTime) * state.playbackSpeed).toLong() else 0
        return song.put("position", (state.position + gone).coerceAtLeast(0)).put("speed", if (state.playbackSpeed > 0) state.playbackSpeed.toDouble() else 1.0).put("playing", playing)
            .put("age", SystemClock.elapsedRealtime() - state.lastPositionUpdateTime)
    }

    private fun cover(m: MediaMetadata?): Bitmap? = (m?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: m?.getBitmap(MediaMetadata.METADATA_KEY_ART))?.takeUnless { isPlaceholder(it) }

    /**
     * While a cover loads, Spotify shows a gray icon of a record in its place: two rings around the middle. It is told by the gray at
     * five distances from the middle, which are in turn as bright as the corners and different from them. web/build.py has the same.
     */
    @Synchronized private fun isPlaceholder(cover: Bitmap): Boolean {
        if (cover === asked) return answer
        val plain = if (cover.config == Bitmap.Config.HARDWARE) cover.copy(Bitmap.Config.ARGB_8888, false) else cover
        val small = Bitmap.createScaledBitmap(plain, 48, 48, true)
        val ground = mutableListOf<Int>()
        val icon = mutableListOf<Int>()
        var gray = true
        for ((far, on) in listOf(0.08 to ground, 0.25 to icon, 0.54 to ground, 0.835 to icon, 1.2 to ground)) for (n in 0 until 8) {
            val turn = Math.PI * (if (far > 1) 0.25 + n % 4 * 0.5 else n * 0.25)
            val p = small.getPixel((24 + 24 * far * cos(turn)).toInt().coerceIn(0, 47), (24 + 24 * far * sin(turn)).toInt().coerceIn(0, 47))
            val rgb = listOf(Color.red(p), Color.green(p), Color.blue(p))
            if (rgb.max() - rgb.min() > 14) gray = false
            on += rgb.sum() / 3
        }
        asked = cover
        answer = gray && ground.max() - ground.min() < 40 && icon.max() - icon.min() < 40 && abs(icon.average() - ground.average()) > 30
        return answer
    }
    private var asked: Bitmap? = null
    private var answer = false

    /** Saves a cover under a name made from its own pixels, so the same one is kept once. Returns that name. */
    private fun keep(cover: Bitmap): String {
        val plain = if (cover.config == Bitmap.Config.HARDWARE) cover.copy(Bitmap.Config.ARGB_8888, false) else cover
        val small = Bitmap.createScaledBitmap(plain, 24, 24, true)
        val crc = CRC32()
        for (y in 0 until 24) for (x in 0 until 24) { val p = small.getPixel(x, y); for (s in 0..16 step 8) crc.update(p shr s and 255) }
        val name = "%08x%d.jpg".format(crc.value, cover.width)
        val folder = Page.covers(this)
        val file = File(folder, name)
        if (!file.exists()) {
            val part = File(folder, "$name.part")
            part.outputStream().use { plain.compress(Bitmap.CompressFormat.JPEG, 95, it) }
            part.renameTo(file)
            folder.listFiles()?.sortedByDescending { it.lastModified() }?.drop(200)?.forEach { it.delete() }
        }
        return name
    }

    private fun screenOff() {
        val longPaused = pausedAt > 0 && SystemClock.elapsedRealtime() - pausedAt > 10 * 60_000
        if (LockActivity.open != null && (longPaused || controller == null)) return LockActivity.open!!.finishAndRemoveTask()
        val again = LockActivity.swiped && !longPaused && controller != null // it was there a moment ago, so also while paused
        if ((!playing && !again && LockActivity.open == null) || !Phone.lock(this) || !Settings.canDrawOverlays(this)) return
        startActivity(Intent(this, LockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
    }

    companion object {
        private var running: NowPlaying? = null
        /** On its way to another song, Spotify is still playing */
        private val ON = setOf(PlaybackState.STATE_PLAYING, PlaybackState.STATE_BUFFERING, PlaybackState.STATE_CONNECTING, PlaybackState.STATE_SKIPPING_TO_NEXT, PlaybackState.STATE_SKIPPING_TO_PREVIOUS, PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM)
        val isRunning get() = running != null
        val state get() = running?.state()

        fun command(what: String, value: Long) {
            val here = running ?: return
            val to = here.controller?.transportControls
            if (to == null) {
                // Spotify has gone to sleep. Android passes the play button on to the app that played last and wakes it.
                if (what == "play") for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP))
                    here.getSystemService(AudioManager::class.java).dispatchMediaKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_MEDIA_PLAY))
                return
            }
            when (what) {
                "play" -> to.play()
                "pause" -> to.pause()
                "next" -> to.skipToNext()
                "back" -> to.skipToPrevious()
                "seek" -> to.seekTo(value)
            }
        }
    }
}
