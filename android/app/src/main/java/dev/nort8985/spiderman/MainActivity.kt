package dev.nort8985.spiderman

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import org.json.JSONObject
import java.io.File

/**
 * Оболочка игры для Android: WebView, который открывает игру с внутреннего https-адреса.
 *
 * Почему не `file://`: на файловом адресе браузер запрещает IndexedDB, и сохранения
 * перестают работать. `WebViewAssetLoader` отдаёт ту же самую страницу как обычный
 * https-сайт, поэтому прогресс, настройки и всё остальное живут как в браузере.
 *
 * Игра внутри APK — снимок на момент сборки. Кнопка «Обновить игру» в настройках
 * скачивает свежий HTML с GitHub Pages в приватную папку приложения и подставляет его
 * вместо встроенного: APK остаётся тем же, игра — свежая.
 */
class MainActivity : Activity() {

    companion object {
        /** Внутренний адрес; должен совпадать с тем, что настроено в WebViewAssetLoader. */
        private const val HOST = "game.spiderman.local"
    }

    private lateinit var web: WebView
    private lateinit var updater: GameUpdater
    private lateinit var loader: WebViewAssetLoader
    private var bundledOnly = false

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        updater = GameUpdater(this)

        // Карта обновляется вместе с игрой: /update/meridian.map.json берётся из скачанной
        // копии, а если её ещё нет — из assets APK. Остальные файлы /update/ — как раньше.
        val assets = WebViewAssetLoader.AssetsPathHandler(this)
        val updated = WebViewAssetLoader.InternalStoragePathHandler(this, updater.dir)
        val updateHandler = WebViewAssetLoader.PathHandler { path ->
            if (path == GameUpdater.MAP_NAME && !updater.hasDownloadedMap) {
                // Встроенная карта лежит в assets рядом с index.html (gameAssets/meridian.map.json).
                assets.handle(path)
            } else {
                val res = updated.handle(path)
                // Карта меняется без смены адреса — запрещаем WebView держать старую копию.
                if (path == GameUpdater.MAP_NAME && res != null) {
                    val headers = (res.responseHeaders ?: emptyMap()).toMutableMap()
                    headers["Cache-Control"] = "no-cache"
                    res.responseHeaders = headers
                }
                res
            }
        }

        loader = WebViewAssetLoader.Builder()
            .setDomain(HOST)
            .addPathHandler("/assets/", assets)
            .addPathHandler("/update/", updateHandler)
            .build()

        web = WebView(this)
        web.setBackgroundColor(Color.parseColor("#14101f"))
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
            allowContentAccess = false
            cacheMode = WebSettings.LOAD_DEFAULT
            setSupportZoom(false)
            builtInZoomControls = false
            displayZoomControls = false
            useWideViewPort = true
            loadWithOverviewMode = true
        }
        web.isVerticalScrollBarEnabled = false
        web.isHorizontalScrollBarEnabled = false
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (url.host == HOST) return false
                // Редактор паука и прочие ссылки открываем в браузере, а не внутри игры.
                startActivity(Intent(Intent.ACTION_VIEW, url))
                return true
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (!request.isForMainFrame) return
                // Скачанное обновление не открылось — откатываемся к встроенной игре.
                if (!bundledOnly) {
                    updater.reset()
                    bundledOnly = true
                    load()
                }
            }
        }
        web.addJavascriptInterface(Bridge(), "SpiderShell")

        setContentView(web)
        hideBars()
        load()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideBars()
    }

    private fun hideBars() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, web).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility =
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY or View.SYSTEM_UI_FLAG_LAYOUT_STABLE or
                View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_FULLSCREEN
    }

    /**
     * Открывает скачанную игру, а если её нет — встроенную в APK.
     * Карта ищется рядом со страницей: /update/meridian.map.json или /assets/meridian.map.json.
     */
    private fun load() {
        val updated = !bundledOnly && updater.hasDownloaded && File(updater.dir, "index.html").isFile
        val page = if (updated) "https://$HOST/update/index.html" else "https://$HOST/assets/index.html"
        web.loadUrl(page)
    }

    /** Событие для страницы: `window.__shell({...})`. */
    private fun emit(payload: JSONObject) {
        val js = "window.__shell && window.__shell(${payload})"
        runOnUiThread { web.evaluateJavascript(js, null) }
    }

    @Deprecated("Кнопку «назад» перехватываем сами, чтобы не выйти из игры случайно")
    override fun onBackPressed() {
        // Игра сама решает, закрыть ли открытую панель; если нечего закрывать — выходим.
        web.evaluateJavascript("window.__shellBack ? window.__shellBack() : false") { result ->
            if (result != "true") finish()
        }
    }

    inner class Bridge {

        @JavascriptInterface
        fun info(): String = updater.info().toString()

        @JavascriptInterface
        fun update() {
            emit(JSONObject().put("kind", "start"))
            updater.download(
                onProgress = { k, text ->
                    emit(JSONObject().put("kind", "progress").put("value", k.toDouble()).put("text", text))
                },
                onDone = { ok, text, changed ->
                    emit(
                        JSONObject()
                            .put("kind", "done")
                            .put("ok", ok)
                            .put("changed", changed)
                            .put("text", text)
                            .put("info", updater.info()),
                    )
                    // Перезагружаем страницу только если файл действительно сменился.
                    if (ok && changed) runOnUiThread { load() }
                },
            )
        }

        @JavascriptInterface
        fun resetContent() {
            updater.reset()
            bundledOnly = false
            runOnUiThread { load() }
        }

        @JavascriptInterface
        fun reload() {
            runOnUiThread { load() }
        }

        @JavascriptInterface
        fun openExternal(url: String) {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
            } catch (_: Exception) {
                // Нет браузера — не беда.
            }
        }
    }
}
