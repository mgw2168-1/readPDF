package com.tingshu.reader

import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.file.Files

class EdgeTtsClientTest {
    @Test
    fun synthesizesChineseMp3() {
        val dir = Files.createTempDirectory("tingshu-tts").toFile()
        val file = EdgeTtsClient(dir).synthesize(
            "夜色渐深,窗外的风轻轻掠过树梢。这是一段安卓语音测试。",
            "zh-CN-XiaoxiaoNeural",
            -8,
            -2,
        )
        assertTrue("file should exist", file.exists())
        assertTrue("file should contain audio (size=${file.length()})", file.length() > 2000)
        val head = file.readBytes().take(3)
        val isMp3 = (head[0].toInt() and 0xff) == 0xff || String(head.toByteArray()).startsWith("ID3")
        assertTrue("should be mp3, head=$head", isMp3)
        println("TTS OK: ${file.length()} bytes -> ${file.absolutePath}")
    }
}
