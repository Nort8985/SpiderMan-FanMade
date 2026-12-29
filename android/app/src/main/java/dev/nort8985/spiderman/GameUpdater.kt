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
 * Игра — один самодостаточный HTML-файл, а карта города — отдельный файл
 * `meridian.map.json` рядом с ним. APK везёт обе копии в assets, а обновлённые
 * лежат в `filesDir/update/index.html` и `filesDir/update/meridian.map.json`
 * и подставляются вместо встроенных. Скачиваются они с того же адреса GitHub Pages,
 * что открывается в браузере, поэтому «Обновить игру» в настройках = свежая игра
 * и свежая карта при том же установленном APK.
 */
class GameUpdater(private val ctx: Context) {

    companion object {
        const val GAME_URL = "https://nort8985.github.io/SpiderMan-FanMade/index.html"
        /** Карта лежит рядом с игрой и обновляется вместе с ней. */
        const val MAP_URL = "https://nort8985.github.io/SpiderMan-FanMade/meridian.map.json"
        /** Меньше мегабайта — значит, пришла страница ошибки, а не игра. */
        private const val MIN_BYTES = 1_000_000L
        /** Карта Меридиана — несколько мегабайт; меньше сотни килобайт — точно не она. */
        private const val MIN_MAP_BYTES = 100_000L
        const val MAP_NAME = "meridian.map.json"
    }

    val dir: File = File(ctx.filesDir, "update")
    private val game: File = File(dir, "index.html")
    private val tmp: File = File(dir, "index.tmp")
    private val map: File = File(dir, MAP_NAME)
    private val mapTmp: File = File(dir, "meridian.map.tmp")
    private val meta: File = File(dir, "meta.json")

    /** Есть ли уже скачанное обновление, которое подставляется вместо встроенного. */
    val hasDownloaded: Boolean get() = game.isFile && game.length() > MIN_BYTES

    /** Есть ли скачанная карта: подставляется вместо встроенной. */
    val hasDownloadedMap: Boolean get() = map.isFile && map.length() > MIN_MAP_BYTES

    fun info(): JSONObject {
        val m = readMeta()
        return JSONObject().apply {
            put("mode", if (hasDownloaded) "update" else "bundled")
            put("bytes", if (hasDownloaded) game.length() else 0L)
            put("savedAt", if (hasDownloaded) game.lastModified() else 0L)
            put("mapMode", if (hasDownloadedMap) "update" else "bundled")
            put("mapBytes", if (hasDownloadedMap) map.length() else 0L)
            put("mapSavedAt", if (hasDownloadedMap) map.lastModified() else 0L)
            put("checkedAt", m?.optLong("checkedAt") ?: 0L)
            put("hash", m?.optString("hash") ?: "")
            put("mapHash", m?.optString("mapHash") ?: "")
            put("shellVersion", BuildConfig.VERSION_NAME)
            put("url", GAME_URL)
        }
    }

    /**
     * Скачивает игру и карту. Колбэки зовутся из фонового потока — вызывающий сам переносит их в UI.
     * `onDone(true, …, changed)` означает «на диске лежит новая версия», в том числе когда она
     * не изменилась: во втором случае `changed=false` и текст говорит, что версия уже последняя.
     */
    fun download(onProgress: (Float, String) -> Unit, onDone: (Boolean, String, Boolean) -> Unit) {
        Thread {
            try {
                val gameBytes = fetch(GAME_URL, tmp, 0f, 0.8f, "Скачивание игры", onProgress)
                if (gameBytes < 0) { onDone(false, "Не удалось скачать игру: сервер ответил ${-gameBytes} — проверьте интернет", false); return@Thread }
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

                // Карта: ошибка скачивания не отменяет обновление игры.
                var mapError: String? = null
                val mapBytes = fetch(MAP_URL, mapTmp, 0.8f, 1f, "Скачивание карты", onProgress)
                if (mapBytes < 0) {
                    mapError = "сервер ответил ${-mapBytes}"
                } else if (mapTmp.length() < MIN_MAP_BYTES) {
                    mapError = "файл карты пришёл неполным"
                } else if (!looksLikeMap(mapTmp)) {
                    mapError = "пришёл не тот файл карты"
                }
                val newMap = mapError == null
                if (!newMap) mapTmp.delete()

                val hash = sha256(tmp)
                val mapHash = if (newMap) sha256(mapTmp) else null
                val old = readMeta()
                val gameSame = hasDownloaded && old?.optString("hash") == hash
                val mapSame = !newMap || (hasDownloadedMap && old?.optString("mapHash")?.isNotEmpty() == true && old.optString("mapHash") == mapHash)

                var gameChanged = false
                if (!gameSame) {
                    // Старую копию держим рядом: если новая почему-то не откроется,
                    // MainActivity вернётся к встроенной, а не покажет пустой экран.
                    if (game.isFile) game.renameTo(File(dir, "previous.html"))
                    if (!tmp.renameTo(game)) {
                        tmp.copyTo(game, overwrite = true)
                        tmp.delete()
                    }
                    gameChanged = true
                } else {
                    tmp.delete()
                }

                var mapChanged = false
                if (newMap && !mapSame) {
                    if (map.isFile) map.renameTo(File(dir, "previous.map.json"))
                    if (!mapTmp.renameTo(map)) {
                        mapTmp.copyTo(map, overwrite = true)
                        mapTmp.delete()
                    }
                    mapChanged = true
                } else if (newMap) {
                    mapTmp.delete()
                }

                writeMeta(hash, mapHash ?: old?.optString("mapHash") ?: "")
                val changed = gameChanged || mapChanged
                val text = when {
                    mapError != null && changed -> "Игра обновлена, но карту скачать не удалось ($mapError) — осталась прежняя"
                    mapError != null -> "Игра последняя, но карту скачать не удалось: $mapError"
                    changed -> if (mapChanged) "Игра и карта обновлены" else "Игра обновлена"
                    else -> "У вас уже последняя версия игры и карты"
                }
                onDone(true, text, changed)
            } catch (e: java.net.UnknownHostException) {
                // Самая частая причина: интернета нет. Игра при этом полностью работает.
                tmp.delete(); mapTmp.delete()
                onDone(false, "Нет интернета. Игра работает и без него — обновление попробуйте позже", false)
            } catch (e: java.net.SocketTimeoutException) {
                tmp.delete(); mapTmp.delete()
                onDone(false, "Сайт не ответил вовремя — проверьте связь и попробуйте ещё раз", false)
            } catch (e: java.io.IOException) {
                tmp.delete(); mapTmp.delete()
                onDone(false, "Связь оборвалась во время скачивания — попробуйте ещё раз", false)
            } catch (e: Exception) {
                tmp.delete(); mapTmp.delete()
                onDone(false, "Не удалось скачать обновление: ${e.javaClass.simpleName}", false)
            }
        }.apply { isDaemon = true }.start()
    }

    /**
     * Скачивает файл во временную копию. Возвращает размер в байтах или отрицательный HTTP-код,
     * если сервер не отдал файл. Прогресс интерполируется в диапазон [from, to].
     */
    private fun fetch(
        url: String, target: File, from: Float, to: Float, label: String,
        onProgress: (Float, String) -> Unit,
    ): Long {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 180_000
            instanceFollowRedirects = true
            // Карта меняется вместе с игрой: никаких «условных» кэшей, только свежий файл.
            setRequestProperty("Cache-Control", "no-cache")
            setRequestProperty("User-Agent", "SpiderMan-FanMade-Android/${BuildConfig.VERSION_NAME}")
        }
        try {
            val code = conn.responseCode
            if (code !in 200..299) return -code.toLong()
            val total = conn.contentLengthLong
            dir.mkdirs()
            target.delete()
            var read = 0L
            var lastTick = 0L
            conn.inputStream.use { input ->
                target.outputStream().use { out ->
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
                            onProgress(if (k < 0) from else from + (to - from) * k, "$label: ${read / 1024 / 1024} МБ" + if (total > 0) " из ${total / 1024 / 1024}" else "")
                        }
                    }
                }
            }
            return read
        } finally {
            conn.disconnect()
        }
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

    private fun looksLikeMap(f: File): Boolean = try {
        val text = f.readText()
        text.trimStart().startsWith("{") && text.contains("\"SpiderMap/1\"")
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

    private fun writeMeta(hash: String, mapHash: String) {
        try {
            meta.writeText(JSONObject().apply {
                put("hash", hash)
                put("mapHash", mapHash)
                put("checkedAt", System.currentTimeMillis())
            }.toString())
        } catch (_: Exception) {
            // Метаданные нужны только для «проверить ещё раз» — без них игра работает.
        }
    }
}
