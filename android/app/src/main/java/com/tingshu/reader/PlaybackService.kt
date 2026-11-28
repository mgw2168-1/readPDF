package com.tingshu.reader

import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

class PlaybackService : Service() {
    override fun onCreate() {
        super.onCreate()
        PlaybackManager.init(applicationContext)
        PlaybackManager.onServiceStarted()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        PlaybackManager.init(applicationContext)
        val notification = PlaybackManager.buildNotification()
        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(
                PlaybackManager.NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            )
        } else {
            startForeground(PlaybackManager.NOTIFICATION_ID, notification)
        }
        PlaybackManager.onServiceStarted()

        when (intent?.action) {
            ACTION_TOGGLE -> PlaybackManager.toggleFromNotification()
            ACTION_NEXT -> PlaybackManager.next()
            ACTION_PREV -> PlaybackManager.prev()
            ACTION_STOP -> {
                PlaybackManager.stop()
                stopSelf()
            }
        }
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        PlaybackManager.onServiceDestroyed()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        const val ACTION_TOGGLE = "com.tingshu.reader.TOGGLE"
        const val ACTION_NEXT = "com.tingshu.reader.NEXT"
        const val ACTION_PREV = "com.tingshu.reader.PREV"
        const val ACTION_STOP = "com.tingshu.reader.STOP"
    }
}
