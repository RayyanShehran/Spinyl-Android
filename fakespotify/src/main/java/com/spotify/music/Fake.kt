package com.spotify.music

import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Bundle
import android.os.SystemClock
import android.widget.TextView

class Main : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(TextView(this).apply { text = "Fake Spotify"; textSize = 30f; setPadding(60, 200, 60, 60) })
        startForegroundService(Intent(this, Player::class.java))
    }
}

class Player : Service() {
    private class Song(val title: String, val artist: String, val album: String, val length: Long, val colors: List<Int>)
    private val songs = listOf(
        Song("The Adults Are Talking", "The Strokes", "The New Abnormal", 309_000, listOf(0xFFE0A53A.toInt(), 0xFF17808C.toInt(), 0xFFB43A2A.toInt())),
        Song("Selfless", "The Strokes", "The New Abnormal", 222_000, listOf(0xFFE0A53A.toInt(), 0xFF17808C.toInt(), 0xFFB43A2A.toInt())),
        Song("Love Takes Miles", "Cameron Winter", "Heavy Metal", 206_000, listOf(0xFF4A6FA5.toInt(), 0xFF2A2F45.toInt(), 0xFFC0564A.toInt())),
    )
    private lateinit var session: MediaSession
    private var at = 0

    override fun onBind(intent: Intent?) = null
    override fun onCreate() {
        super.onCreate()
        session = MediaSession(this, "fake").apply {
            setCallback(object : MediaSession.Callback() {
                override fun onPlay() = play(true, now())
                override fun onPause() = play(false, now())
                override fun onSeekTo(pos: Long) = play(playing, pos)
                override fun onSkipToNext() = show(at + 1)
                override fun onSkipToPrevious() = show(at - 1)
            })
            isActive = true
        }
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("play", "Playing", NotificationManager.IMPORTANCE_LOW))
        val note = Notification.Builder(this, "play").setSmallIcon(android.R.drawable.ic_media_play).setContentTitle("Fake Spotify").setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken)).build()
        startForeground(1, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        show(0)
    }

    private var playing = true
    private var position = 0L
    private var since = 0L
    private fun now() = position + if (playing) SystemClock.elapsedRealtime() - since else 0
    private fun play(on: Boolean, from: Long) {
        playing = on; position = from; since = SystemClock.elapsedRealtime()
        session.setPlaybackState(PlaybackState.Builder().setState(if (on) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, from, 1f)
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_SEEK_TO or PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS).build())
    }
    private fun show(n: Int) {
        at = Math.floorMod(n, songs.size)
        val s = songs[at]
        fun data() = MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_MEDIA_ID, "spotify:track:fake$at").putString(MediaMetadata.METADATA_KEY_TITLE, s.title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, s.artist).putString(MediaMetadata.METADATA_KEY_ALBUM, s.album).putLong(MediaMetadata.METADATA_KEY_DURATION, s.length)
        session.setMetadata(data().build()) // the cover comes a moment later, as from the real one
        play(true, 60_000)
        session.controller.let { android.os.Handler(mainLooper).postDelayed({ if (songs[at] === s) session.setMetadata(data().putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover(s)).build()) }, 300) }
    }
    private fun cover(s: Song): Bitmap = Bitmap.createBitmap(640, 640, Bitmap.Config.ARGB_8888).also { b ->
        val c = Canvas(b); val p = Paint(Paint.ANTI_ALIAS_FLAG)
        c.drawColor(s.colors[0]); p.color = s.colors[1]; c.drawCircle(200f, 420f, 260f, p); p.color = s.colors[2]; c.drawCircle(480f, 180f, 130f, p)
        p.color = Color.WHITE; p.textSize = 56f; c.drawText(s.album, 40f, 90f, p)
    }
}
