package com.tingshu.reader

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * 直接连接微软 Edge 神经网络语音(免费),合成一句 MP3。
 * 只依赖 JVM/OkHttp,便于在电脑上跑单元测试。
 */
class EdgeTtsClient(cacheDir: File) {
    private val cacheDir: File = cacheDir.apply { mkdirs() }
    private val http = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(35, TimeUnit.SECONDS)
        .callTimeout(45, TimeUnit.SECONDS)
        .retryOnConnectionFailure(true)
        .build()

    fun synthesize(
        text: String,
        voice: String = DEFAULT_VOICE,
        ratePercent: Int = -8,
        pitchHz: Int = -2,
    ): File {
        val clean = text.trim()
        if (clean.isEmpty()) throw IOException("空句子")
        val key = sha1("$voice|$ratePercent|$pitchHz|$clean")
        val target = File(cacheDir, "$key.mp3")
        if (target.exists() && target.length() > 0) return target
        val audio = fetch(clean, voice, ratePercent, pitchHz)
        val tmp = File(cacheDir, "$key.tmp")
        tmp.writeBytes(audio)
        if (!tmp.renameTo(target)) {
            tmp.copyTo(target, overwrite = true)
            tmp.delete()
        }
        return target
    }

    private fun fetch(text: String, voice: String, rate: Int, pitch: Int): ByteArray {
        val requestId = UUID.randomUUID().toString()
        val url = "https://api.msedgeservices.com/tts/cognitiveservices/websocket/v1"
            .replace("https://", "wss://") +
            "?Ocp-Apim-Subscription-Key=$TRUSTED_TOKEN" +
            "&Sec-MS-GEC=${secMsGec()}" +
            "&Sec-MS-GEC-Version=$GEC_VERSION" +
            "&ConnectionId=$requestId"

        val request = Request.Builder()
            .url(url)
            .header("Pragma", "no-cache")
            .header("Cache-Control", "no-cache")
            .header("Origin", EXTENSION_ORIGIN)
            .header("User-Agent", EDGE_UA)
            .header("Accept-Language", "en-US,en;q=0.9")
            .header("Cookie", "MUID=${randomHex(16)}")
            .build()

        val latch = CountDownLatch(1)
        val audio = ByteArrayOutputStream()
        var failure: Throwable? = null
        var gotAudio = false
        val timestamp = timestamp()

        val ws = http.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                try {
                    webSocket.send(
                        "X-Timestamp:$timestamp\r\n" +
                            "Content-Type:application/json; charset=utf-8\r\n" +
                            "Path:speech.config\r\n\r\n" +
                            "{\"context\":{\"synthesis\":{\"audio\":{\"metadataoptions\":" +
                            "{\"sentenceBoundaryEnabled\":true,\"wordBoundaryEnabled\":true}," +
                            "\"outputFormat\":\"audio-24khz-48kbitrate-mono-mp3\"}}}}"
                    )
                    webSocket.send(
                        "X-RequestId:$requestId\r\n" +
                            "Content-Type:application/ssml+xml\r\n" +
                            "X-Timestamp:$timestamp\r\n" +
                            "Path:ssml\r\n\r\n" +
                            buildSsml(text, voice, rate, pitch)
                    )
                } catch (e: Exception) {
                    failure = e
                    webSocket.cancel()
                    latch.countDown()
                }
            }

            override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
                val data = bytes.toByteArray()
                if (data.size < 2) return
                val headerLength = ((data[0].toInt() and 0xff) shl 8) or (data[1].toInt() and 0xff)
                if (headerLength <= 0 || data.size < 2 + headerLength) return
                val header = String(data, 2, headerLength, Charsets.UTF_8)
                if (header.contains("Path:audio", ignoreCase = true)) {
                    val bodyOffset = 2 + headerLength
                    if (data.size > bodyOffset) {
                        audio.write(data, bodyOffset, data.size - bodyOffset)
                        gotAudio = true
                    }
                }
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (text.contains("Path:turn.end", ignoreCase = true)) {
                    try { webSocket.close(1000, null) } catch (_: Exception) {}
                    latch.countDown()
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                failure = if (response != null) {
                    IOException("语音服务连接失败(HTTP ${response.code})")
                } else {
                    IOException("语音服务连接失败:${t.message}")
                }
                latch.countDown()
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                latch.countDown()
            }
        })

        if (!latch.await(35, TimeUnit.SECONDS)) {
            ws.cancel()
            throw IOException("语音合成超时")
        }
        val err = failure
        if (err != null) throw err
        if (!gotAudio || audio.size() == 0) throw IOException("语音服务没有返回音频")
        return audio.toByteArray()
    }

    private fun buildSsml(text: String, voice: String, rate: Int, pitch: Int): String {
        val safeVoice = if (VOICES.contains(voice)) voice else DEFAULT_VOICE
        val signedRate = if (rate >= 0) "+${rate}%" else "${rate}%"
        val signedPitch = if (pitch >= 0) "+${pitch}Hz" else "${pitch}Hz"
        val escaped = text
            .replace("&", "&amp;")
            .replace("<", "&lt;")
            .replace(">", "&gt;")
            .replace("\"", "&quot;")
            .replace("'", "&apos;")
        return "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" " +
            "xmlns:mstts=\"https://www.w3.org/2001/mstts\" xml:lang=\"en-US\">" +
            "<voice name=\"$safeVoice\"><prosody pitch=\"$signedPitch\" rate=\"$signedRate\" volume=\"+0%\">" +
            escaped +
            "</prosody></voice></speak>"
    }

    private fun secMsGec(): String {
        var ticks = System.currentTimeMillis() / 1000 + 11644473600L
        ticks -= ticks % 300
        val windowsTicks = ticks * 10_000_000L
        val digest = MessageDigest.getInstance("SHA-256")
            .digest((windowsTicks.toString() + TRUSTED_TOKEN).toByteArray(Charsets.US_ASCII))
        return digest.joinToString("") { "%02X".format(it.toInt() and 0xff) }
    }

    private fun timestamp(): String {
        val fmt = SimpleDateFormat("EEE, MMM dd, yyyy, hh:mm:ss a 'UTC'", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone("UTC")
        return fmt.format(Date())
    }

    private fun randomHex(bytes: Int): String {
        val arr = ByteArray(bytes)
        java.security.SecureRandom().nextBytes(arr)
        return arr.joinToString("") { "%02X".format(it.toInt() and 0xff) }
    }

    private fun sha1(s: String): String {
        val d = MessageDigest.getInstance("SHA-1").digest(s.toByteArray(Charsets.UTF_8))
        return d.joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    companion object {
        const val DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"
        val VOICES = setOf(
            "zh-CN-XiaoxiaoNeural",
            "zh-CN-XiaoyiNeural",
            "zh-CN-YunxiNeural",
            "zh-CN-YunjianNeural",
            "zh-CN-YunyangNeural",
        )
        private const val TRUSTED_TOKEN = "6A5AA1D4EAFF4E9FB37E23D68491D6F4"
        private const val GEC_VERSION = "1-155.0.4283.45"
        private const val EXTENSION_ORIGIN = "chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold"
        private const val EDGE_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 " +
                "(KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36 Edg/155.0.0.0"
    }
}
