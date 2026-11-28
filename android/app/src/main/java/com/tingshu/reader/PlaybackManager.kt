package com.tingshu.reader

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.MediaPlayer
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Log
import android.webkit.WebView
import android.support.v4.media.session.MediaSessionCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.min

/**
 * 原生播放核心:
 * - 用 EdgeTtsClient 预取 MP3(免费的微软神经网络语音)
 * - ExoPlayer 顺序播放,锁屏/后台由前台服务维持
 * - MediaSession 负责锁屏、耳机键和通知栏控制
 */
object PlaybackManager {
    private const val CHANNEL_ID = "tingshu_playback"
    const val NOTIFICATION_ID = 0x51
    private const val PREFS = "tingshu_native"
    private const val TAG = "TingYe"

    private var initialized = false
    private lateinit var appContext: Context
    private lateinit var tts: EdgeTtsClient
    private lateinit var player: ExoPlayer
    private var mediaSession: MediaSession? = null
    private var webView: WebView? = null
    private val main = Handler(Looper.getMainLooper())

    private var chunks: List<String> = emptyList()
    private var chapters: List<Pair<Int, String>> = emptyList()
    @Volatile private var bookId = ""
    @Volatile private var currentChunk = 0
    @Volatile private var playing = false
    @Volatile private var playWhenReady = false
    private var title = ""

    private var voice = EdgeTtsClient.DEFAULT_VOICE
    private var rate = -8
    private var pitch = -2

    private var generation = 0
    private var executor: ExecutorService = Executors.newSingleThreadExecutor()
    private val scheduled = HashSet<Int>()
    private val playlistChunks = ArrayList<Int>()
    private var endedNotified = false
    private var serviceRunning = false
    private var sleepRunnable: Runnable? = null
    private var stopAtChunk = -1
    private var artwork: Bitmap? = null
    private var previewPlayer: MediaPlayer? = null

    @Synchronized
    fun init(context: Context) {
        if (initialized) return
        initialized = true
        appContext = context.applicationContext
        tts = EdgeTtsClient(File(appContext.cacheDir, "tts"))
        createChannel()
        artwork = BitmapFactory.decodeResource(appContext.resources, R.drawable.ic_launcher)
        player = ExoPlayer.Builder(appContext).build().apply {
            val attrs = AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_SPEECH)
                .build()
            setAudioAttributes(attrs, true)
            setHandleAudioBecomingNoisy(true)
            setWakeMode(C.WAKE_MODE_LOCAL)
            addListener(playerListener)
        }
        val session = MediaSession(appContext, "TingYe")
        session.setFlags(
            MediaSession.FLAG_HANDLES_MEDIA_BUTTONS or
                MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS
        )
        session.setCallback(object : MediaSession.Callback() {
            override fun onPlay() = play()
            override fun onPause() = pause()
            override fun onSkipToNext() = next()
            override fun onSkipToPrevious() = prev()
            override fun onStop() = stop()
        })
        session.isActive = false
        mediaSession = session
    }

    fun attachWebView(view: WebView?) {
        webView = view
    }

    fun detachWebView() {
        webView = null
    }

    fun syncWebView() {
        webView?.let { wv ->
            wv.post { wv.evaluateJavascript("window.__nativeSync && window.__nativeSync()", null) }
        }
    }

    fun load(payloadJson: String, startIndex: Int) {
        onMain {
            try {
                val o = JSONObject(payloadJson)
                val arr = o.optJSONArray("chunks") ?: JSONArray()
                val list = ArrayList<String>(arr.length())
                for (i in 0 until arr.length()) {
                    val t = arr.optString(i)
                    if (t.isNotBlank()) list.add(t)
                }
                if (list.isEmpty()) return@onMain
                resetQueue()
                chunks = list
                Log.d(TAG, "load chunks=${list.size} start=$startIndex")
                title = o.optString("title", "未命名")
                bookId = o.optString("bookId", "")
                voice = o.optString("voice", EdgeTtsClient.DEFAULT_VOICE)
                    .takeIf { EdgeTtsClient.VOICES.contains(it) } ?: EdgeTtsClient.DEFAULT_VOICE
                rate = o.optInt("rate", -8).coerceIn(-45, 45)
                pitch = o.optInt("pitch", -2).coerceIn(-15, 15)
                chapters = parseChapters(o.optJSONArray("chapters"))
                currentChunk = startIndex.coerceIn(0, chunks.size - 1)
                endedNotified = false
                cancelSleep()
                saveProgress()
                updateSession()
                notifyJs("chunk", JSONObject().put("index", currentChunk).toString())
                ensureBuffered(currentChunk)
                updateNotification()
            } catch (t: Throwable) {
                notifyError("载入朗读队列失败:${t.message}")
            }
        }
    }

    fun play() {
        onMain {
            if (chunks.isEmpty()) return@onMain
            playWhenReady = true
            playing = true
            ensureService()
            if (player.mediaItemCount > 0) {
                player.play()
            } else {
                ensureBuffered(currentChunk)
            }
            updateSession()
            updateNotification()
            notifyState()
        }
    }

    fun pause() {
        onMain {
            playWhenReady = false
            playing = false
            player.pause()
            updateSession()
            updateNotification()
            notifyState()
        }
    }

    fun toggleFromNotification() {
        onMain {
            if (player.isPlaying || playWhenReady) pause() else play()
        }
    }

    fun seek(index: Int, autoPlay: Boolean) {
        onMain {
            if (chunks.isEmpty()) return@onMain
            val target = index.coerceIn(0, chunks.size - 1)
            resetPlaylist()
            currentChunk = target
            endedNotified = false
            playWhenReady = autoPlay
            playing = autoPlay
            saveProgress()
            notifyJs("chunk", JSONObject().put("index", currentChunk).toString())
            updateSession()
            notifyState()
            ensureBuffered(target)
            if (autoPlay) {
                ensureService()
                if (player.mediaItemCount > 0) player.play()
            }
            updateNotification()
        }
    }

    fun setParams(newVoice: String, newRate: Int, newPitch: Int) {
        onMain {
            if (EdgeTtsClient.VOICES.contains(newVoice)) voice = newVoice
            rate = newRate.coerceIn(-45, 45)
            pitch = newPitch.coerceIn(-15, 15)
        }
    }

    fun next() {
        onMain {
            if (currentChunk < chunks.size - 1) {
                seek(currentChunk + 1, playWhenReady || player.isPlaying)
            }
        }
    }

    fun prev() {
        onMain {
            if (currentChunk > 0) {
                seek(currentChunk - 1, playWhenReady || player.isPlaying)
            }
        }
    }

    fun stop() {
        onMain {
            playWhenReady = false
            playing = false
            previewPlayer?.release()
            previewPlayer = null
            generation++
            executor.shutdownNow()
            executor = Executors.newSingleThreadExecutor()
            scheduled.clear()
            playlistChunks.clear()
            player.stop()
            player.clearMediaItems()
            chunks = emptyList()
            chapters = emptyList()
            bookId = ""
            title = ""
            currentChunk = 0
            cancelSleep()
            notifyState()
            stopServiceInternal()
            mediaSession?.setPlaybackState(
                PlaybackState.Builder()
                    .setActions(actions())
                    .setState(PlaybackState.STATE_STOPPED, 0, 1f)
                    .build()
            )
            mediaSession?.isActive = false
        }
    }

    fun setSleepMinutes(minutes: Int) {
        onMain {
            cancelSleep()
            if (minutes <= 0) return@onMain
            val r = Runnable {
                sleepRunnable = null
                pause()
                notifyJs("sleepEnd", "{}")
            }
            sleepRunnable = r
            main.postDelayed(r, minutes * 60_000L)
        }
    }

    fun setStopAt(index: Int) {
        onMain {
            stopAtChunk = index
            checkStopAt()
        }
    }

    fun clearSleep() {
        onMain { cancelSleep() }
    }

    fun preview(text: String, voice: String, rate: Int, pitch: Int) {
        onMain {
            previewPlayer?.release()
            previewPlayer = null
            if (playing || playWhenReady) pause()
            val v = if (EdgeTtsClient.VOICES.contains(voice)) voice else EdgeTtsClient.DEFAULT_VOICE
            val r = rate.coerceIn(-45, 45)
            val p = pitch.coerceIn(-15, 15)
            Thread {
                try {
                    val file = tts.synthesize(text, v, r, p)
                    main.post {
                        try {
                            val mp = MediaPlayer()
                            mp.setAudioAttributes(
                                android.media.AudioAttributes.Builder()
                                    .setUsage(android.media.AudioAttributes.USAGE_MEDIA)
                                    .setContentType(android.media.AudioAttributes.CONTENT_TYPE_SPEECH)
                                    .build()
                            )
                            mp.setDataSource(file.absolutePath)
                            mp.prepare()
                            previewPlayer?.release()
                            previewPlayer = mp
                            mp.setOnCompletionListener {
                                it.release()
                                if (previewPlayer === it) previewPlayer = null
                            }
                            mp.start()
                        } catch (e: Exception) {
                            notifyJs("error", JSONObject().put("message", "试听失败:${e.message}").toString())
                        }
                    }
                } catch (e: Exception) {
                    main.post {
                        notifyJs("error", JSONObject().put("message", "试听失败:${e.message}").toString())
                    }
                }
            }.start()
        }
    }

    fun stateJson(): String {
        return try {
            JSONObject()
                .put("bookId", bookId)
                .put("index", currentChunk)
                .put("playing", playing || playWhenReady)
                .toString()
        } catch (_: Exception) {
            "{}"
        }
    }

    fun getProgress(id: String): Int {
        if (id.isBlank()) return -1
        return appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getInt("p_$id", -1)
    }

    fun buildNotification(): Notification {
        check(initialized) { "PlaybackManager not initialized" }
        val chapter = chapterTitle().ifBlank { "听页" }
        val builder = NotificationCompat.Builder(appContext, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat)
            .setLargeIcon(artwork)
            .setContentTitle(title.ifBlank { "听页" })
            .setContentText(chapter)
            .setContentIntent(contentIntent())
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOnlyAlertOnce(true)
            .setOngoing(true)
            .setShowWhen(false)
            .addAction(R.drawable.ic_prev, "上一句", serviceAction(PlaybackService.ACTION_PREV, 11))
            .addAction(
                if (playing || playWhenReady) R.drawable.ic_pause else R.drawable.ic_play,
                if (playing || playWhenReady) "暂停" else "播放",
                serviceAction(PlaybackService.ACTION_TOGGLE, 12)
            )
            .addAction(R.drawable.ic_next, "下一句", serviceAction(PlaybackService.ACTION_NEXT, 13))
            .addAction(R.drawable.ic_stop, "停止", serviceAction(PlaybackService.ACTION_STOP, 14))
            .setStyle(
                MediaStyle()
                    .setMediaSession(
                        mediaSession?.let { MediaSessionCompat.Token.fromToken(it.sessionToken) }
                    )
                    .setShowActionsInCompactView(0, 1, 2)
            )
        return builder.build()
    }

    fun onServiceStarted() {
        serviceRunning = true
    }

    fun onServiceDestroyed() {
        serviceRunning = false
        if (playing || playWhenReady) pause()
    }

    // ---------------- internal ----------------

    private fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) block() else main.post(block)
    }

    private fun parseChapters(arr: JSONArray?): List<Pair<Int, String>> {
        if (arr == null) return emptyList()
        val out = ArrayList<Pair<Int, String>>()
        for (i in 0 until arr.length()) {
            val o = arr.optJSONObject(i) ?: continue
            val chunk = o.optInt("chunk", -1)
            val t = o.optString("title", "")
            if (chunk >= 0 && t.isNotBlank()) out.add(chunk to t)
        }
        return out.sortedBy { it.first }
    }

    private fun resetQueue() {
        previewPlayer?.release()
        previewPlayer = null
        generation++
        executor.shutdownNow()
        executor = Executors.newSingleThreadExecutor()
        scheduled.clear()
        playlistChunks.clear()
        player.stop()
        player.clearMediaItems()
        playWhenReady = false
        playing = false
        endedNotified = false
    }

    private fun resetPlaylist() {
        generation++
        executor.shutdownNow()
        executor = Executors.newSingleThreadExecutor()
        scheduled.clear()
        playlistChunks.clear()
        player.stop()
        player.clearMediaItems()
        endedNotified = false
    }

    private fun ensureBuffered(from: Int) {
        if (chunks.isEmpty()) return
        val end = min(chunks.size, from + 3)
        for (i in from until end) {
            if (i < 0 || i >= chunks.size) continue
            if (!scheduled.add(i)) continue
            val gen = generation
            val text = chunks[i]
            val v = voice
            val r = rate
            val p = pitch
            val exec = executor
            try {
                exec.execute {
                    try {
                        val file = tts.synthesize(text, v, r, p)
                        main.post {
                            if (gen == generation) addItem(i, file)
                        }
                    } catch (t: Throwable) {
                        main.post {
                            if (gen == generation) notifyError("在线语音连接失败:${t.message ?: "请检查网络"}")
                        }
                    }
                }
            } catch (_: Exception) {
                scheduled.remove(i)
            }
        }
    }

    private fun addItem(index: Int, file: File) {
        if (index < 0 || index >= chunks.size) return
        if (playlistChunks.contains(index)) return
        player.addMediaItem(MediaItem.fromUri(Uri.fromFile(file)))
        playlistChunks.add(index)
        if (player.mediaItemCount == 1 || player.playbackState == Player.STATE_ENDED || player.playbackState == Player.STATE_IDLE) {
            player.prepare()
        }
        if (playWhenReady) player.play()
    }

    private val playerListener = object : Player.Listener {
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            val itemIndex = player.currentMediaItemIndex
            if (itemIndex !in playlistChunks.indices) return
            currentChunk = playlistChunks[itemIndex]
            endedNotified = false
            saveProgress()
            updateSession()
            updateNotification()
            notifyJs("chunk", JSONObject().put("index", currentChunk).toString())
            ensureBuffered(currentChunk)
            checkStopAt()
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            playing = isPlaying
            updateSession()
            updateNotification()
            notifyState()
        }

        override fun onPlaybackStateChanged(playbackState: Int) {
            if (playbackState == Player.STATE_ENDED && playlistChunks.isEmpty()) return
            if (playbackState == Player.STATE_ENDED) {
                if (currentChunk < chunks.size - 1) {
                    ensureBuffered(currentChunk + 1)
                    if (playWhenReady) player.play()
                } else if (!endedNotified) {
                    endedNotified = true
                    playWhenReady = false
                    playing = false
                    notifyJs("ended", "{}")
                    updateSession()
                    updateNotification()
                }
            }
            if (playbackState == Player.STATE_READY && playWhenReady && !player.isPlaying) {
                player.play()
            }
        }

        override fun onPlayerError(error: PlaybackException) {
            notifyError("播放失败:${error.message}")
        }
    }

    private fun notifyError(message: String) {
        Log.e(TAG, message)
        playWhenReady = false
        playing = false
        generation++
        scheduled.clear()
        executor.shutdownNow()
        executor = Executors.newSingleThreadExecutor()
        player.pause()
        updateSession()
        updateNotification()
        notifyState()
        notifyJs("error", JSONObject().put("message", message).toString())
    }

    private fun checkStopAt() {
        if (stopAtChunk >= 0 && currentChunk >= stopAtChunk) {
            stopAtChunk = -1
            pause()
            notifyJs("stopAt", "{}")
        }
    }

    private fun cancelSleep() {
        sleepRunnable?.let { main.removeCallbacks(it) }
        sleepRunnable = null
        stopAtChunk = -1
    }

    private fun saveProgress() {
        if (bookId.isBlank()) return
        appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit().putInt("p_$bookId", currentChunk).apply()
    }

    private fun chapterTitle(): String {
        if (chapters.isEmpty()) return ""
        var result = ""
        for ((chunk, t) in chapters) {
            if (chunk <= currentChunk) result = t else break
        }
        return result
    }

    private fun createChannel() {
        val nm = appContext.getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            CHANNEL_ID,
            "听页播放",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "朗读进度和锁屏控制"
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(channel)
    }

    private fun updateNotification() {
        if (!serviceRunning) return
        try {
            val nm = appContext.getSystemService(NotificationManager::class.java)
            nm.notify(NOTIFICATION_ID, buildNotification())
        } catch (_: Exception) {
        }
    }

    private fun updateSession() {
        val session = mediaSession ?: return
        val chapter = chapterTitle()
        val md = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title.ifBlank { "听页" })
            .putString(MediaMetadata.METADATA_KEY_ARTIST, chapter.ifBlank { "听页" })
            .putString(MediaMetadata.METADATA_KEY_ALBUM, "听页")
            .build()
        session.setMetadata(md)
        val state = when {
            playing || playWhenReady -> PlaybackState.STATE_PLAYING
            else -> PlaybackState.STATE_PAUSED
        }
        val pos = if (::player.isInitialized) player.currentPosition else 0L
        session.setPlaybackState(
            PlaybackState.Builder()
                .setActions(actions())
                .setState(state, pos, 1f)
                .build()
        )
        session.isActive = true
    }

    private fun actions(): Long =
        PlaybackState.ACTION_PLAY or
            PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or
            PlaybackState.ACTION_SKIP_TO_PREVIOUS or
            PlaybackState.ACTION_STOP

    private fun notifyState() {
        notifyJs(
            "state",
            JSONObject().put("playing", playing || playWhenReady).toString()
        )
    }

    private fun notifyJs(event: String, json: String) {
        val wv = webView ?: return
        main.post {
            try {
                wv.evaluateJavascript(
                    "window.__nativeOn && window.__nativeOn('$event', $json)",
                    null
                )
            } catch (_: Exception) {
            }
        }
    }

    private fun ensureService() {
        if (serviceRunning) return
        try {
            val intent = Intent(appContext, PlaybackService::class.java)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                appContext.startForegroundService(intent)
            } else {
                appContext.startService(intent)
            }
            serviceRunning = true
        } catch (_: Exception) {
        }
    }

    private fun stopServiceInternal() {
        try {
            appContext.stopService(Intent(appContext, PlaybackService::class.java))
        } catch (_: Exception) {
        }
        try {
            appContext.getSystemService(NotificationManager::class.java)
                .cancel(NOTIFICATION_ID)
        } catch (_: Exception) {
        }
        serviceRunning = false
    }

    private fun contentIntent(): PendingIntent {
        val intent = Intent(appContext, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            appContext, 1, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    private fun serviceAction(action: String, requestCode: Int): PendingIntent {
        val intent = Intent(appContext, PlaybackService::class.java).setAction(action)
        return PendingIntent.getService(
            appContext, requestCode, intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }
}
