package com.tingshu.reader

import android.Manifest
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebChromeClient.FileChooserParams
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null

    private val filePicker = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val cb = fileCallback
        fileCallback = null
        if (cb == null) return@registerForActivityResult
        if (result.resultCode != RESULT_OK) {
            cb.onReceiveValue(null)
            return@registerForActivityResult
        }
        val data = result.data
        val uris = ArrayList<Uri>()
        val clip = data?.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) clip.getItemAt(i)?.uri?.let { uris.add(it) }
        }
        data?.data?.let { if (uris.isEmpty()) uris.add(it) }
        cb.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        PlaybackManager.init(applicationContext)

        val dark = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }
        webView = WebView(this).apply {
            layoutParams = ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
            setBackgroundColor(if (dark) 0xFF131315.toInt() else 0xFFF3EEE4.toInt())
        }
        setContentView(webView)

        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.allowFileAccess = false
        settings.allowContentAccess = true
        settings.mediaPlaybackRequiresUserGesture = false
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.textZoom = 100
        settings.setSupportZoom(false)
        settings.builtInZoomControls = false
        settings.displayZoomControls = false
        if (Build.VERSION.SDK_INT in 29..32) {
            @Suppress("DEPRECATION")
            settings.forceDark = WebSettings.FORCE_DARK_OFF
        }
        if (Build.VERSION.SDK_INT >= 33) {
            settings.isAlgorithmicDarkeningAllowed = false
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", object : WebViewAssetLoader.PathHandler {
                override fun handle(path: String): WebResourceResponse? {
                    return try {
                        val stream = assets.open(path)
                        WebResourceResponse(mimeOf(path), null, stream).apply {
                            setResponseHeaders(
                                mapOf(
                                    "Access-Control-Allow-Origin" to "*",
                                    "Cache-Control" to "no-cache"
                                )
                            )
                        }
                    } catch (_: Exception) {
                        WebResourceResponse(
                            "text/plain", "utf-8",
                            ByteArrayInputStream("Not found".toByteArray())
                        )
                    }
                }
            })
            .build()

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                return request.url.host != "appassets.androidplatform.net"
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(message: android.webkit.ConsoleMessage): Boolean {
                Log.d("TingYeWeb", "${message.message()} @${message.lineNumber()}")
                return true
            }

            override fun onShowFileChooser(
                webView: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                    putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    putExtra(
                        Intent.EXTRA_MIME_TYPES,
                        arrayOf(
                            "application/pdf",
                            "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                            "text/plain",
                            "text/markdown",
                            "application/octet-stream"
                        )
                    )
                }
                return try {
                    filePicker.launch(intent)
                    true
                } catch (_: Exception) {
                    fileCallback = null
                    false
                }
            }
        }

        webView.addJavascriptInterface(Bridge(), "AndroidPlayer")
        PlaybackManager.attachWebView(webView)
        webView.loadUrl("https://appassets.androidplatform.net/assets/www/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript("(window.__androidBack ? window.__androidBack() : false)") { result ->
                    if (result != "true") {
                        PlaybackManager.stop()
                        finish()
                    }
                }
            }
        })

        requestNotificationPermission()
    }

    override fun onResume() {
        super.onResume()
        PlaybackManager.init(applicationContext)
        if (::webView.isInitialized) {
            webView.postDelayed({ PlaybackManager.syncWebView() }, 350)
        }
    }

    override fun onDestroy() {
        if (!isChangingConfigurations) {
            PlaybackManager.detachWebView()
            PlaybackManager.stop()
        }
        if (::webView.isInitialized) {
            webView.destroy()
        }
        super.onDestroy()
    }

    private fun requestNotificationPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 9)
        }
    }

    private fun mimeOf(path: String): String {
        return when (path.substringAfterLast('.', "").lowercase()) {
            "html", "htm" -> "text/html"
            "css" -> "text/css"
            "js", "mjs" -> "text/javascript"
            "json" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "ico" -> "image/x-icon"
            "woff2" -> "font/woff2"
            "mp3" -> "audio/mpeg"
            "wasm" -> "application/wasm"
            else -> "application/octet-stream"
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun isNative(): Boolean = true

        @JavascriptInterface
        fun load(payloadJson: String, startIndex: Int) = PlaybackManager.load(payloadJson, startIndex)

        @JavascriptInterface
        fun play() = PlaybackManager.play()

        @JavascriptInterface
        fun pause() = PlaybackManager.pause()

        @JavascriptInterface
        fun seek(index: Int, autoPlay: Boolean) = PlaybackManager.seek(index, autoPlay)

        @JavascriptInterface
        fun stop() = PlaybackManager.stop()

        @JavascriptInterface
        fun setParams(voice: String, rate: Int, pitch: Int) =
            PlaybackManager.setParams(voice, rate, pitch)

        @JavascriptInterface
        fun setSleepMinutes(minutes: Int) = PlaybackManager.setSleepMinutes(minutes)

        @JavascriptInterface
        fun setStopAt(index: Int) = PlaybackManager.setStopAt(index)

        @JavascriptInterface
        fun clearSleep() = PlaybackManager.clearSleep()

        @JavascriptInterface
        fun preview(text: String, voice: String, rate: Int, pitch: Int) =
            PlaybackManager.preview(text, voice, rate, pitch)

        @JavascriptInterface
        fun getState(): String = PlaybackManager.stateJson()

        @JavascriptInterface
        fun getProgress(bookId: String): Int = PlaybackManager.getProgress(bookId)

        @JavascriptInterface
        fun setThemeMode(dark: Boolean) {
            runOnUiThread {
                val color = if (dark) 0xFF131315.toInt() else 0xFFF3EEE4.toInt()
                window.statusBarColor = color
                window.navigationBarColor = color
                val controller = WindowInsetsControllerCompat(window, window.decorView)
                controller.isAppearanceLightStatusBars = !dark
                controller.isAppearanceLightNavigationBars = !dark
            }
        }
    }
}
