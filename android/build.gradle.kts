// Корневая сборка Android-оболочки. Сама игра лежит в ../docs/index.html
// и подкладывается в assets при сборке — второй копии в репозитории нет.
plugins {
    id("com.android.application") version "8.7.3" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
}
