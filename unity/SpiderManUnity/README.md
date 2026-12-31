# Unity — проект

Игра в Unity (6000.6.10f1, Windows-билд). Редактор карт и редактор паучка остаются в веб-версии; здесь карта — это сцена Unity.

## Где лежит

- Проект: `D:\UnityProjects\SpiderManUnity` (вне git — `Library` большая).
- Исходники для git: `unity/SpiderManUnity/` (`Assets`, `Packages`, `ProjectSettings`, `README.md`).

## Что уже работает

- **Карта** (`Assets/SpiderMan/Scripts/Map/MapFormat.cs`, `MapStore.cs`): парсер `SpiderMap/1`, загрузка из `StreamingAssets` (`meridian.map.json`, `maps/index.json`).
- **Сцена** (`MapSceneBuilder` + меню **SpiderMan → Карта**): все 32 226 объектов карты — настоящие GameObject-ы `CityObjects` (группы по видам, меши, палитра, коллайдеры, `MapEntityInfo`). Сцена `City.unity` весит ~120 МБ и в git не коммитится — собирается командой «Создать тестовую сцену» / «Обновить объекты карты в сцене».
- **Игра** (`MapBoot`, `HeroController`, `HeroRig`, `CameraRig`):
  - герой на крыше ориентира (процедурная красно-синяя модель; `T` — переодеть в Майлза);
  - `WASD` — бег, `Shift` — спринт, `Ctrl` — шаг, `Пробел` — прыжок, `Пробел`/ЛКМ в воздухе — полёт на паутине (маятник к ближайшей точке рывка из карты, 9 535 точек), `E` — удар;
  - враги-хулиганы (5) ходят к герою и бьют, гибнут от `E`; 14 «паучьих тайников» на крышах дают очки;
  - HUD: скорость, полоска паутины и здоровья, счёт, подсказки; `R` — на спавн; `Tab` — режим просмотра карты (орбита, выбор объекта кликом, `F` — навести);
  - если объектов в сцене нет — резервный instanced-город (`CityView`) и площадка для героя.
- **Сборка Windows**: `Build/Windows/SpiderMan.exe` (132 МБ).

## Команды

```powershell
$unity = 'C:\Program Files\Unity\Hub\Editor\6000.6.10f1\Editor\Unity.exe'
$env:TEMP = 'D:\Temp'; $env:TMP = 'D:\Temp'
# тесты (6 шт.)
& $unity -batchmode -nographics -projectPath D:\UnityProjects\SpiderManUnity -runTests -testPlatform EditMode -testResults D:\Temp\unity-tests.xml -logFile D:\Temp\unity-tests.log
# сборка Windows (если редактор открыт — на копии проекта без Library/Build, затем перенести Build)
& $unity -batchmode -nographics -quit -projectPath D:\UnityProjects\SpiderManUnity -executeMethod SpiderMan.EditorTools.MapCommands.BuildWindows -logFile D:\Temp\unity-build.log
```

## Ограничения (по сравнению с веб-версией)

- Модель героя процедурная (капсулы), а не GLB Майлза/классики; анимации — процедурные (бег, полёт, прыжок), без `SpiderMotion/1`.
- Нет трафика, миссий, сохранений прогресса, звука, WebGL/Android-сборок — это следующие шаги.
