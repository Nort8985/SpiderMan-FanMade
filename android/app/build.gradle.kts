plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "dev.nort8985.spiderman"
    compileSdk = 35

    defaultConfig {
        applicationId = "dev.nort8985.spiderman"
        minSdk = 26
        targetSdk = 34
        // versionCode/versionName относятся к самой оболочке (WebView, обновлятор),
        // а не к игре: игра обновляется из настроек без переустановки APK.
        versionCode = 3
        versionName = "1.2"
    }

    /**
     * Постоянный самоподписанный ключ. Он не от Play и ничего не защищает — он нужен
     * ровно для одного: подпись новой сборки должна совпадать с прежней, иначе Android
     * откажется ставить APK поверх установленного и потребует удаления.
     */
    signingConfigs {
        create("stable") {
            storeFile = rootProject.file("keystore/spider.p12")
            storeType = "PKCS12"
            storePassword = "spider8985"
            keyAlias = "spider"
            keyPassword = "spider8985"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("stable")
        }
        debug {
            signingConfig = signingConfigs.getByName("stable")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        buildConfig = true
    }

    // Игра — один HTML-файл из docs/. Копируется в assets при сборке.
    sourceSets.getByName("main").assets.srcDir(layout.buildDirectory.dir("gameAssets"))
}

dependencies {
    // WebViewAssetLoader: игра открывается с https-адреса внутри приложения,
    // поэтому localStorage и IndexedDB (сохранения) работают как в браузере.
    implementation("androidx.webkit:webkit:1.11.0")
    // WindowCompat / WindowInsetsControllerCompat — полноэкранный режим без системных панелей.
    implementation("androidx.core:core-ktx:1.13.1")
}

/** Переносит собранную игру в assets: копия всегда совпадает с docs/index.html. */
val copyGame by tasks.registering(Copy::class) {
    // Игра и карта города лежат рядом: игра читает ./meridian.map.json (и в APK, и на сайте).
    from(rootProject.file("../docs/index.html"))
    from(rootProject.file("../public/meridian.map.json"))
    into(layout.buildDirectory.dir("gameAssets"))
    rename { if (it == "index.html") "index.html" else "meridian.map.json" }
}

tasks.named("preBuild") { dependsOn(copyGame) }
