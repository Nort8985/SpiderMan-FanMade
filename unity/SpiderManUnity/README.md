Unity — проект
===============

Игра в Unity (6000.6.10f1, Windows-билд). Редактор карт и редактор паучка остаются в веб-версии; здесь карта — это сцена Unity.

Где лежит
---------

- Проект: `D:\UnityProjects\SpiderManUnity` (вне git веб-репозитория — `Library` большая).
- Исходники для git: `unity/SpiderManUnity/` (`Assets`, `Packages`, `ProjectSettings`, `README.md`).

Этап 0 — каркас и парсер карты
------------------------------

- `Assets/SpiderMan/Scripts/Map/MapFormat.cs` — парсер и сериализатор `SpiderMap/1` (обычный и компактный JSON, мир, метаданные, `data` как `JObject`).
- `Assets/SpiderMan/Scripts/Map/MapStore.cs` — загрузка карт из `StreamingAssets`: `meridian.map.json` и `maps/index.json` + `maps/*.map.json`.
- `Assets/SpiderMan/Scripts/Map/MapVisual.cs` — как сущность карты выглядит в сцене (позиция/поворот/размер/цвет по виду).
- `Assets/SpiderMan/Tests/EditMode/MapFormatTests.cs` — тесты парсера и реального Меридиана.

Этап 1 — карта в сцене Unity настоящими объектами
-------------------------------------------------

- **Меню SpiderMan → Карта → «Обновить объекты карты в сцене»**: строит `CityObjects` — группы по видам (`buildings`, `roads`, `roofs`, `props`, `signs`, `patches`, `bridges`, `blocks`, `perches`, `spawns`, …), внутри — каждый объект карты отдельным GameObject: `MeshFilter` (UnitBox / MarkerOcta), `MeshRenderer` с материалом из палитры, `BoxCollider` и компонент `MapEntityInfo` (id, kind, layerName, entityName).
- **«Создать тестовую сцену»** делает новую сцену `Assets/SpiderMan/Scenes/City.unity`: камера, солнце, все 32 226 объектов карты, `MapBoot`. Сцена уже собрана и лежит в проекте.
- **«Собрать Windows»** — сборка `Build/Windows/SpiderMan.exe`.
- В игре (Play в редакторе или собранный exe): `MapBoot` работает по объектам сцены — ПКМ/СКМ орбита, колесо масштаб, ЛКМ выбор объекта (луч по коллайдерам, рамка вокруг выбранного, подпись вверху), `F` — навести камеру. Если объектов в сцене нет — строится резервный instanced-город (`CityView`).

Команды (PowerShell)
--------------------

```powershell
$unity = 'C:\Program Files\Unity\Hub\Editor\6000.6.10f1\Editor\Unity.exe'
$env:TEMP = 'D:\Temp'; $env:TMP = 'D:\Temp'   # на C: мало места

# тесты
& $unity -batchmode -nographics -projectPath D:\UnityProjects\SpiderManUnity `
  -runTests -testPlatform EditMode -testResults D:\Temp\unity-tests.xml -logFile D:\Temp\unity-tests.log

# пересобрать объекты карты в сцене (из StreamingAssets/meridian.map.json)
& $unity -batchmode -nographics -quit -projectPath D:\UnityProjects\SpiderManUnity `
  -executeMethod SpiderMan.EditorTools.MapCommands.RebuildSceneObjects -logFile D:\Temp\unity-scene.log

# новая тестовая сцена / сборка Windows
& $unity -batchmode -nographics -quit -projectPath D:\UnityProjects\SpiderManUnity `
  -executeMethod SpiderMan.EditorTools.MapCommands.CreateScene -logFile D:\Temp\unity-scene.log
& $unity -batchmode -nographics -quit -projectPath D:\UnityProjects\SpiderManUnity `
  -executeMethod SpiderMan.EditorTools.MapCommands.BuildWindows -logFile D:\Temp\unity-build.log
```

Важно: пока редактор Unity открыт, `-batchmode` по этому же проекту не запускается (проект занят). Для фоновых команд можно собрать копию проекта без `Library/Build` (например, в `D:\Temp\SpiderManBuildProj`) и запускать Unity на копии, а готовые `Assets/SpiderMan/Scenes/City.unity`, `Meshes`, `Materials` переносить в основной проект.

Что в сцене сейчас
------------------

- `CityObjects`: 32 226 объектов в 14 группах; группы `blocks` и `perches` по умолчанию выключены (как в веб-редакторе — включаются галочкой в Hierarchy).
- Меши: `Assets/SpiderMan/Meshes/UnitBox.asset`, `MarkerOcta.asset`; материалы палитры: `Assets/SpiderMan/Materials/Palette/c_<hex>.mat` (общие для одинаковых цветов).

Дальше
------

- Этап 2: герой (GLB, риг, анимации `SpiderMotion/1`), управление, паутина, физика.
- Этап 3: город в игре (коллизии, крыши, трафик, враги, миссии, HUD, звук, сохранения).
- Этап 4: сборка Windows/WebGL, CI.
