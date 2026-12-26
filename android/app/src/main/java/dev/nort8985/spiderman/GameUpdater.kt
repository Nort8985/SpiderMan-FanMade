package dev.nort8985.spiderman

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Обновление самой игры без переустановки APK.
 *
 * Игра — один самодостаточный HTML-файл. APK везёт свою копию в assets, а обновлённая
 * лежит в `filesDir/update/index.html` и подставляется вместо встроенной. Скачивается
 * она с того же адреса GitHub Pages, что открывается в браузере, поэтому «Обновить игру»
 * в настройках = свежая игра при том же установленном APK.
 */
class GameUpdater(private val ctx: Context) {

    companion object {
        const val GAME_URL = "https://nort8985.github.io/SpiderMan-FanMade/index.html"
        /** Меньше мегабайта — значит, пришла страница ошибки, а не игра. */
        private const val MIN_BYTES = 1_000_000L
    }

    val dir: File = File(ctx.filesDir, "update")
    private val game: File = File(dir, "index.html")
    private val tmp: File = File(dir, "index.tmp")
    private val meta: File = File(dir, "meta.json")

    /** Есть ли уже скачанное обновление, которое подставляется вместо встроенного. */
    val hasDownloaded: Boolean get() = game.isFile && game.length() > MIN_BYTES

    fun info(): JSONObject {
        val m = readMeta()
        return JSONObject().apply {
            put("mode", if (hasDownloaded) "update" else "bundled")
            put("bytes", if (hasDownloaded) game.length() else 0L)
            put("savedAt", if (hasDownloaded) game.lastModified() else 0L)
            put("checkedAt", m?.optLong("checkedAt") ?: 0L)
            put("hash", m?.optString("hash") ?: "")
            put("shellVersion", BuildConfig.VERSION_NAME)
            put("url", GAME_URL)
        }
    }

    /**
     * Скачивает игру. Колбэки зовутся из фонового потока — вызывающий сам переносит их в UI.
     * `onDone(true, …)` означает «на диске лежит новая игра», в том числе когда она не изменилась:
     * во втором случае текст говорит, что версия уже последняя.
     */
    fun download(onProgress: (Float, String) -> Unit, onDone: (Boolean, String, Boolean) -> Unit) {
        Thread {
            try {
                val conn = (URL(GAME_URL).openConnection() as HttpURLConnection).apply {
                    connectTimeout = 15_000
                    readTimeout = 180_000
                    instanceFollowRedirects = true
                    setRequestProperty("Cache-Control", "no-cache")
                    setRequestProperty("User-Agent", "SpiderMan-FanMade-Android/${BuildConfig.VERSION_NAME}")
                }
                try {
                    val code = conn.responseCode
                    if (code !in 200..299) {
                        onDone(false, "Сервер ответил $code — проверьте интернет", false)
                        return@Thread
                    }
                    val total = conn.contentLengthLong
                    dir.mkdirs()
                    tmp.delete()
                    var read = 0L
                    var lastTick = 0L
                    conn.inputStream.use { input ->
                        tmp.outputStream().use { out ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                val n = input.read(buf)
                                if (n < 0) break
                                out.write(buf, 0, n)
                                read += n
                                val now = System.currentTimeMillis()
                                if (now - lastTick > 150) {
                                    lastTick = now
                                    val k = if (total > 0) read.toFloat() / total else -1f
                                    onProgress(k, "Скачивание игры: ${read / 1024 / 1024} МБ" + if (total > 0) " из ${total / 1024 / 1024}" else "")
                                }
                            }
                        }
                    }
                    if (tmp.length() < MIN_BYTES) {
                        tmp.delete()
                        onDone(false, "Файл игры пришёл неполным — попробуйте позже", false)
                        return@Thread
                    }
                    if (!looksLikeGame(tmp)) {
                        tmp.delete()
                        onDone(false, "Пришёл не тот файл: похоже, страница ошибки", false)
                        return@Thread
                    }
                    val hash = sha256(tmp)
                    val same = hasDownloaded && readMeta()?.optString("hash") == hash
                    if (same) {
                        tmp.delete()
                        writeMeta(hash)
                        onDone(true, "У вас уже последняя версия игры", false)
                        return@Thread
                    }
                    // Старую копию держим рядом: если новая почему-то не откроется,
                    // MainActivity вернётся к встроенной, а не покажет пустой экран.
                    if (game.isFile) game.renameTo(File(dir, "previous.html"))
                    if (!tmp.renameTo(game)) {
                        tmp.copyTo(game, overwrite = true)
                        tmp.delete()
                    }
                    writeMeta(hash)
                    onDone(true, "Игра обновлена", true)
                } finally {
                    conn.disconnect()
                }
            } catch (e: java.net.UnknownHostException) {
                // Самая частая причина: интернета нет. Игра при этом полностью работает.
                tmp.delete()
                onDone(false, "Нет интернета. Игра работает и без него — обновление попробуйте позже", false)
            } catch (e: java.net.SocketTimeoutException) {
                tmp.delete()
                onDone(false, "Сайт не ответил вовремя — проверьте связь и попробуйте ещё раз", false)
            } catch (e: java.io.IOException) {
                tmp.delete()
                onDone(false, "Связь оборвалась во время скачивания — попробуйте ещё раз", false)
            } catch (e: Exception) {
                tmp.delete()
                onDone(false, "Не удалось скачать обновление: ${e.javaClass.simpleName}", false)
            }
        }.apply { isDaemon = true }.start()
    }

    /** Убирает скачанное обновление: игра вернётся к версии из APK. */
    fun reset() {
        dir.listFiles()?.forEach { it.delete() }
    }

    private fun looksLikeGame(f: File): Boolean = try {
        val text = f.readText()
        val head = text.take(2048).lowercase()
        head.contains("<!doctype html") && text.contains("id=\"root\"") && !head.contains("404")
    } catch (_: Exception) {
        false
    }

    private fun sha256(f: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        f.inputStream().use { s ->
            val buf = ByteArray(1 shl 16)
            while (true) {
                val n = s.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun readMeta(): JSONObject? = try {
        if (meta.isFile) JSONObject(meta.readText()) else null
    } catch (_: Exception) {
        null
    }

    private fun writeMeta(hash: String) {
        try {
            meta.writeText(JSONObject().apply {
                put("hash", hash)
                put("checkedAt", System.currentTimeMillis())
            }.toString())
        } catch (_: Exception) {
            // Метаданные нужны только для «проверить ещё раз» — без них игра работает.
        }
    }
}
