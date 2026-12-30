package dev.spinyl.mobile

import android.annotation.SuppressLint
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.ServiceConnection
import android.graphics.Bitmap
import android.graphics.Color
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.service.media.MediaBrowserService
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
 * Android lets only apps with notification access see what is playing, so this is a notification listener, but it doesn't look at
 * notifications. Android keeps Spinyl running for it, so the lock screen can open. Its name can't change, or the access is lost.
 */
class NowPlaying : NotificationListenerService() {
    override fun onListenerConnected() { connected = true; Diary.note(this, "listener connected"); Player.start(this); Page.tellPhone() }
    override fun onListenerDisconnected() {
        connected = false
        Diary.note(this, "listener gone")
        if (Phone.hasAccess(this)) renewSoon(this) else Player.stop()
    }

    companion object {
        private var connected = false
        private val main = Handler(Looper.getMainLooper())
        private var waiting: Runnable? = null
        private var due = 0L

        /**
         * Without this connection Android puts Spinyl to sleep a moment after it was left, and then its lock screen stays away until the app is
         * opened again. If it doesn't come back by itself, it is ended and asked for again: asking alone does nothing while Android believes it is there.
         */
        fun renewSoon(context: Context, wait: Long = 8000) {
            val app = context.applicationContext
            if (connected) return
            waiting?.let { if (SystemClock.uptimeMillis() + wait >= due) return else main.removeCallbacks(it) }
            due = SystemClock.uptimeMillis() + wait
            waiting = Runnable {
                waiting = null
                if (connected || !Phone.hasAccess(app)) return@Runnable
                val self = ComponentName(app, NowPlaying::class.java)
                Diary.note(app, "asking for the listener again")
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) requestUnbind(self)
                requestRebind(self)
                renewSoon(app, maxOf(120_000, minOf(wait * 2, 3_600_000))) // connecting can take a minute, so not sooner
            }.also { main.postDelayed(it, wait) }
        }
    }
}

/** After an update nothing of Spinyl runs until Android connects the listener again, so this makes sure that it does */
class Updated : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED || !Phone.hasAccess(context)) return
        Player.start(context)
        val until = goAsync() // Spinyl is awake for as long as this lasts, which may be 10 seconds
        Handler(Looper.getMainLooper()).postDelayed({ until.finish() }, 9000)
    }
}

/**
 * Follows what Spotify plays, through Android's media controls, and opens the lock screen when the screen turns off. The access is enough
 * for that. After an update Android can take a while to connect the listener above again, so the app doesn't wait for it.
 */
@SuppressLint("StaticFieldLeak") // only ever the whole app
object Player {
    private lateinit var app: Context
    private var running = false
    private val main = Handler(Looper.getMainLooper())
    private val background = Handler(HandlerThread("covers").apply { start() }.looper)
    private var all = listOf<Followed>() // Spotify's sessions
    private var controller: MediaController? = null // the one of them that plays
    private var pausedAt = 0L

    private class Followed(val controller: MediaController) : MediaController.Callback() {
        /** As Spotify told it. When Android is asked, it moves the place on and says that it was told just now, so a song would never be long over. */
        var told = controller.playbackState
        override fun onMetadataChanged(metadata: MediaMetadata?) = choose()
        override fun onPlaybackStateChanged(state: PlaybackState?) { told = state; choose() }
        override fun onAudioInfoChanged(info: MediaController.PlaybackInfo) = keepAwake() // the music goes to another device, or comes back
        override fun onSessionDestroyed() { look() }
    }
    private val sessions = MediaSessionManager.OnActiveSessionsChangedListener { follow(it) }
    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> {
                    val old = seen // Android's word for what was dealt with already. The phone may even be on again by now.
                    seen = false
                    if (!old || LockActivity.shown == null && !app.getSystemService(PowerManager::class.java).isInteractive) wentOff("told")
                }
                Intent.ACTION_SCREEN_ON -> {
                    wasOff = false
                    askSpotify()
                    look()
                    Diary.note(app, "screen on, ${describe()}")
                    openLate()
                    glance()
                }
                Intent.ACTION_USER_PRESENT -> LockActivity.swiped = false
            }
        }
    }

    /**
     * Android tells of the screen only once it is all the way off, and after a quick off and on only when it is on again. Then the phone's
     * own lock screen or the last app was seen before this one. So while music plays with the screen on, this looks by itself.
     */
    private val glancing = Runnable { glance() }
    private fun glance() {
        main.removeCallbacks(glancing)
        if (!running || !Phone.lock(app) || controller == null || longPaused()) return
        if (app.getSystemService(PowerManager::class.java).isInteractive) { wasOff = false; main.postDelayed(glancing, 100) }
        else if (!wasOff) { seen = true; wentOff("seen") }
    }
    private var seen = false
    private var wasOff = false // and that has been dealt with
    private fun wentOff(how: String) {
        wasOff = true
        askSpotify()
        look()
        Diary.note(app, "screen off, $how, ${describe()}")
        screenOff()
    }

    /** It should have opened when the screen went off, but Spotify's song wasn't known then, or it only tells now that it goes on */
    private fun openLate() {
        if ((playing || endedAt() > 0 && !longPaused()) && LockActivity.shown == null && !LockActivity.swiped && SystemClock.elapsedRealtime() < lateUntil && app.getSystemService(KeyguardManager::class.java).isDeviceLocked) open()
    }
    /** If Spotify went quiet long ago, keepAwake() wakes it for this long, and it can tell what plays by now */
    private fun askSpotify() {
        lateUntil = SystemClock.elapsedRealtime() + ASKING
        main.postDelayed({ keepAwake() }, ASKING + 100)
    }
    private var lateUntil = 0L
    private const val ASKING = 6000L

    /** Also when it runs already: then it only looks again what is playing */
    fun start(context: Context) {
        app = context.applicationContext
        NowPlaying.renewSoon(app)
        val manager = app.getSystemService(MediaSessionManager::class.java)
        val self = ComponentName(app, NowPlaying::class.java)
        try {
            val all = manager.getActiveSessions(self)
            manager.removeOnActiveSessionsChangedListener(sessions) // Android may have dropped it while the access was off
            manager.addOnActiveSessionsChangedListener(sessions, self, main)
            if (!running) {
                app.registerReceiver(screen, IntentFilter(Intent.ACTION_SCREEN_OFF).apply { addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_USER_PRESENT) }, Context.RECEIVER_NOT_EXPORTED)
                running = true
            }
            follow(all)
        } catch (_: SecurityException) { stop() } // the access has just been turned off
    }
    fun stop() {
        if (!running) return
        running = false
        app.getSystemService(MediaSessionManager::class.java).removeOnActiveSessionsChangedListener(sessions)
        app.unregisterReceiver(screen)
        follow(null)
        keepAwake()
        if (staying.isHeld) staying.release()
    }

    private fun follow(now: List<MediaController>?) {
        val spotify = now.orEmpty().filter { it.packageName == SPOTIFY }
        // Spotify's session can stop counting as active while the phone's own player still shows it, so one that plays stays until it is really gone
        val (stay, gone) = all.partition { had -> now != null && had.controller.playbackState?.state in ON || spotify.any { it.sessionToken == had.controller.sessionToken } }
        for (it in gone) it.controller.unregisterCallback(it)
        val more = spotify.filter { new -> stay.none { it.controller.sessionToken == new.sessionToken } }.map { new -> Followed(new).also { new.registerCallback(it, main) } }
        all = stay + more
        choose()
    }
    /** Android doesn't tell when another one of Spotify's sessions goes on, and may have dropped the listener, so this asks */
    private fun look() {
        if (!running) return
        try { follow(app.getSystemService(MediaSessionManager::class.java).getActiveSessions(ComponentName(app, NowPlaying::class.java))) } catch (_: SecurityException) { stop() }
    }
    /** Spotify can have an old session next to the one that plays, mostly after the music went to another device */
    private fun choose() {
        controller = all.maxWithOrNull(compareBy({ it.told?.state in ON }, { it.told?.lastPositionUpdateTime ?: 0 }))?.controller
        changed()
    }

    private val told get() = all.find { it.controller === controller }?.told
    private val playing get() = controller?.playbackState?.let { it.state in ON } == true && endedAt() == 0L

    /** How long to wait for word of another song after the screen came on, in ms: Spotify tells late of what another device plays */
    fun doubt(): Long = when {
        !running -> 0
        endedAt() > 0 -> 600
        controller?.playbackInfo?.playbackType == MediaController.PlaybackInfo.PLAYBACK_TYPE_REMOTE -> 250
        else -> 0
    }

    /**
     * When the song was over, if that was a while ago and Spotify told nothing since. While another device plays, Android can put Spotify to
     * sleep on this phone, and then its last song would play forever.
     */
    private fun endedAt(): Long {
        val state = told ?: return 0
        val end = endOf(state)
        return if (state.state in ON && end > 0 && SystemClock.elapsedRealtime() > end + LATE) end else 0
    }
    private fun endOf(state: PlaybackState): Long {
        val long = controller?.metadata?.getLong(MediaMetadata.METADATA_KEY_DURATION) ?: 0
        if (long <= 0) return 0
        val speed = if (state.playbackSpeed > 0) state.playbackSpeed else 1f
        // The place can still be the last song's: it was told long before this one began
        if (songAt > state.lastPositionUpdateTime + 1500) return songAt + (long / speed).toLong()
        return maxOf(songAt, state.lastPositionUpdateTime + ((long - state.position) / speed).toLong())
    }
    private const val LATE = 5000L
    private var songAt = 0L // since when this song is known, if its start was seen
    private var songNow: String? = null
    private val over = Runnable { if (endedAt() > 0) look() }

    /** Spinyl can be seen, in the app or on the lock screen */
    private val seenIn = mutableSetOf<HostActivity>()
    fun seen(by: HostActivity, on: Boolean) {
        if (on) seenIn += by else seenIn -= by
        if (on) look() else keepAwake()
    }

    /**
     * With its screen off the phone falls asleep between two songs, also in the middle of a search, and then the vinyl would only be
     * looked for once the screen is on. So a new song keeps the phone awake until its vinyl is there, for a minute at most.
     */
    private const val LONGEST = 60_000L
    private val staying by lazy { app.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Spinyl:vinyl").apply { setReferenceCounted(false) } }
    private var stayed = false // for this song
    private var vinylThere = false // the page has this song's vinyl
    private fun stayAwake() {
        if (stayed || vinylThere || songNow == null || !playing || !Page.there || app.getSystemService(PowerManager::class.java).isInteractive) return
        stayed = true
        staying.acquire(LONGEST)
    }
    /** From the page, which may still speak of the last song */
    fun hasVinyl(title: String) {
        if (!running || title != controller?.metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)) return
        vinylThere = true
        if (staying.isHeld) staying.release()
    }

    /**
     * While another device plays, Spinyl stays connected to Spotify's own service for other apps, so Android lets Spotify go on and it can tell
     * of the next song. Otherwise its last song is over after a while, and the lock screen stays away although the music goes on. If Spotify
     * went quiet all the same, it is woken for LONG_QUIET, and again for a moment when the screen turns on or off (askSpotify). Nothing is asked of that
     * service itself. If Spotify doesn't let it, all is as without.
     */
    private var holding = false
    private val hold = object : ServiceConnection {
        override fun onServiceConnected(name: ComponentName, service: IBinder) {}
        override fun onServiceDisconnected(name: ComponentName) {}
    }
    private fun keepAwake() {
        val far = controller?.playbackInfo?.playbackType == MediaController.PlaybackInfo.PLAYBACK_TYPE_REMOTE
        val needed = seenIn.isNotEmpty() || running && Phone.lock(app)
        val asking = SystemClock.elapsedRealtime() < lateUntil
        val quiet = endedAt() > 0 && (seenIn.isNotEmpty() || !longPaused() || asking)
        val want = running && needed && controller != null && (far && (playing || asking) || quiet)
        if (want == holding) return
        holding = want
        if (!want) return try { app.unbindService(hold) } catch (_: IllegalArgumentException) {} // it was refused
        try {
            val service = Intent(MediaBrowserService.SERVICE_INTERFACE).setPackage(SPOTIFY)
            if (!app.bindService(service, hold, Context.BIND_AUTO_CREATE)) android.util.Log.i("Spinyl", "Spotify has no service to connect to")
        } catch (e: SecurityException) { android.util.Log.i("Spinyl", "Spotify's service is closed", e) }
    }

    /** Reads the song on the worker, as its cover has to be saved as a file for the page. */
    private var shownTitle: String? = null
    private var shownArt = ""
    private fun changed() {
        val about = controller?.metadata?.let { it.getString(MediaMetadata.METADATA_KEY_MEDIA_ID) + it.getString(MediaMetadata.METADATA_KEY_TITLE) }
        if (about != songNow) { songAt = if (songNow == null) 0 else SystemClock.elapsedRealtime(); songNow = about; stayed = false; vinylThere = false }
        main.removeCallbacks(over)
        val state = told
        if (state != null && state.state in ON) (endOf(state) + LATE + 100 - SystemClock.elapsedRealtime()).let { if (it > 0) main.postDelayed(over, it) }
        keepAwake()
        main.removeCallbacks(songGone)
        songlessAt = if (titleOf(controller?.metadata) != null) 0 else if (songlessAt == 0L) SystemClock.elapsedRealtime() else songlessAt
        if (songlessAt > 0) main.postDelayed(songGone, SONGLESS + 100)
        pausedAt = if (playing) 0 else if (pausedAt == 0L) SystemClock.elapsedRealtime() else pausedAt
        // The record is looked for while the screen is still off, so it is there when it turns on
        if (playing && Phone.lock(app)) Page.start(app)
        stayAwake()
        // Another device can start to play long after this phone's screen went off
        if (playing && LockActivity.shown == null && !app.getSystemService(PowerManager::class.java).isInteractive) open() else openLate()
        if (!wasOff) glance()
        val now = controller
        background.removeCallbacksAndMessages(null)
        val metadata = now?.metadata
        // The cover comes a moment after a new song's name. Until then there is none, or Spotify's icon for a missing one. The page waits for it.
        background.post { tell(now, metadata) }
    }

    private fun tell(from: MediaController?, metadata: MediaMetadata?) {
        val state = from?.playbackState
        val title = titleOf(metadata)
        val id = metadata?.getString(MediaMetadata.METADATA_KEY_MEDIA_ID).orEmpty()
        val art = cover(metadata)?.let { "https://${Page.HOST}/cover/${keep(it)}" } ?: metadata?.getString(MediaMetadata.METADATA_KEY_ALBUM_ART_URI)?.takeIf { it.startsWith("https://") }
        // A cover that was there already stays, also if Spotify takes it back for a moment
        shownArt = art ?: if (title == shownTitle) shownArt else ""
        shownTitle = title
        val song = if (state == null || metadata == null || title == null || id.startsWith("spotify:ad:")) null else JSONObject().apply {
            put("title", title)
            put("artist", metadata.getString(MediaMetadata.METADATA_KEY_ARTIST).orEmpty())
            put("albumArtist", metadata.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST).orEmpty())
            put("album", metadata.getString(MediaMetadata.METADATA_KEY_ALBUM).orEmpty())
            put("id", id)
            put("duration", metadata.getLong(MediaMetadata.METADATA_KEY_DURATION))
            put("art", shownArt)
        }
        main.post {
            // Spotify can be without a song for a moment, and on the lock screen the last one stays until noSong()
            if (from === controller) { if (title != null || LockActivity.shown == null) song0 = song; Page.tellSong() }
        }
    }
    private var song0: JSONObject? = null
    private fun titleOf(metadata: MediaMetadata?) = metadata?.getString(MediaMetadata.METADATA_KEY_TITLE)?.takeIf { it.isNotEmpty() }

    /** The song as it is right now, for the page */
    fun state(): JSONObject? {
        val song = song0.takeIf { running } ?: return null
        val state = controller?.takeIf { titleOf(it.metadata) != null }?.playbackState ?: return song.put("playing", false)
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
        val folder = Page.covers(app)
        val file = File(folder, name)
        if (!file.exists()) {
            val part = File(folder, "$name.part")
            part.outputStream().use { plain.compress(Bitmap.CompressFormat.JPEG, 95, it) }
            part.renameTo(file)
            folder.listFiles()?.sortedByDescending { it.lastModified() }?.drop(200)?.forEach { it.delete() }
        }
        return name
    }

    /**
     * Spotify has no song any more, so the phone's own player shows none either. A song that is only paused is still there. It can be
     * without one for a moment, between two songs or when the music goes to another device.
     */
    private fun noSong() = songlessAt > 0 && SystemClock.elapsedRealtime() - songlessAt > SONGLESS
    private var songlessAt = 0L
    private const val SONGLESS = 5000L
    private val songGone = Runnable { if (noSong()) LockActivity.shown?.over() }

    /** There is no song any more, or the music has been over for so long that no lock screen is wanted for it */
    fun longPaused(): Boolean {
        if (noSong()) return true
        val end = endedAt()
        val since = if (end > 0) end else pausedAt
        return since > 0 && SystemClock.elapsedRealtime() - since > if (end > 0) LONG_QUIET else LONG
    }
    private const val LONG = 10 * 60_000L
    private const val LONG_QUIET = 3 * 60 * 60_000L // Spotify still says that it plays, so on another device it probably does

    /** For the diary: how Spotify's sessions are, without any song */
    fun describe() = "running $running, sessions ${all.map { "${it.told?.state}${if (it.controller.playbackInfo?.playbackType == MediaController.PlaybackInfo.PLAYBACK_TYPE_REMOTE) " far" else ""}, told ${it.told?.let { s -> (SystemClock.elapsedRealtime() - s.lastPositionUpdateTime) / 1000 }} s ago" }}" +
        ", song ${song0 != null}, playing ${this::app.isInitialized && playing}, over ${endedAt() > 0}, no song ${noSong()}, too long ${longPaused()}, holding $holding, lock ${LockActivity.open?.mode}"

    private fun screenOff() {
        val longPaused = longPaused()
        if (LockActivity.shown != null && (longPaused || controller == null)) return LockActivity.shown!!.close()
        val again = LockActivity.swiped && !longPaused && controller != null // it was there a moment ago, so also while paused
        LockActivity.swiped = false // that was for the time until now
        // Spotify went quiet while another device plays. It can tell of the next song as soon as this lock screen is seen.
        val quiet = endedAt() > 0 && !longPaused
        if (playing || again || quiet || LockActivity.shown != null) open()
    }
    private var openedAt = 0L
    private fun open() {
        if (noSong()) return
        if (!Phone.lock(app) || !Settings.canDrawOverlays(app)) return Diary.note(app, "not allowed to open: lock ${Phone.lock(app)}, overlay ${Settings.canDrawOverlays(app)}")
        if (LockActivity.shown == null && SystemClock.elapsedRealtime() - openedAt < 1000) return // it is on its way
        openedAt = SystemClock.elapsedRealtime()
        Diary.note(app, "opening the lock screen")
        LockActivity.makeWay()
        app.startActivity(Intent(app, LockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
    }

    /** On its way to another song, Spotify is still playing */
    private val ON = setOf(PlaybackState.STATE_PLAYING, PlaybackState.STATE_BUFFERING, PlaybackState.STATE_CONNECTING, PlaybackState.STATE_SKIPPING_TO_NEXT, PlaybackState.STATE_SKIPPING_TO_PREVIOUS, PlaybackState.STATE_SKIPPING_TO_QUEUE_ITEM)

    fun command(what: String, value: Long) {
        if (!running) return
        val to = controller?.transportControls
        val empty = titleOf(controller?.metadata) == null
        if (to == null || empty && what == "play") {
            // Spotify has gone to sleep, or has no song to go on with. Android passes the play button on to the app that played last and wakes it.
            if (what == "play") for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP))
                app.getSystemService(AudioManager::class.java).dispatchMediaKeyEvent(KeyEvent(action, KeyEvent.KEYCODE_MEDIA_PLAY))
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
