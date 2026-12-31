# Unity — проект

Игра, перенесённая в Unity (Unity 6000.6.10f1). Редактор карт и редактор паучка остаются в веб-версии; здесь
карта — это сцена Unity, а инструменты — меню **SpiderMan** в редакторе.

## Где лежит

- Проект: `D:\UnityProjects\SpiderManUnity` (вне git веб-репозитория — папка `Library` большая).
- Исходники для git: `unity/SpiderManUnity/Assets`, `Packages`, `ProjectSettings` (скопировать из проекта).

## Этап 0 — что уже сделано

- Проект создан: Unity 6000.6.10f1, пакеты `com.unity.test-framework 1.8.0`, `com.unity.ugui 2.6.0`,
  `com.unity.inputsystem 1.20.1`, `com.unity.nuget.newtonsoft-json 3.2.2`, модули Windows/WebGL.
- `Assets/StreamingAssets/`: `meridian.map.json` (32 226 сущностей) и `maps/index.json` + `maps/neighbourhood.map.json`.
- `Assets/SpiderMan/Scripts/Map/MapFormat.cs` — парсер и сериализатор `SpiderMap/1` на C#
  (обычный и компактный JSON, мир, метаданные, `data` как `JObject`), `MapStore.cs` — загрузка из StreamingAssets,
  `MapBoot.cs` — стартовая точка: читает карту при запуске и пишет сводку в лог.
- `Assets/SpiderMan/Editor/MapCommands.cs` — меню **SpiderMan → Карта**:
  «Проверить загрузку», «Создать тестовую сцену» (`Assets/SpiderMan/Scenes/City.unity`), «Собрать Windows» (`Build/Windows/SpiderMan.exe`).
- `Assets/SpiderMan/Tests/EditMode/MapFormatTests.cs` — 3 теста (круговорот JSON, ошибки формата, реальный Меридиан и список карт).

## Команды (PowerShell, из любой папки)

```powershell
$unity = 'C:\Program Files\Unity\Hub\Editor\6000.6.10f1\Editor\Unity.exe'
$env:TEMP = 'D:\Temp'; $env:TMP = 'D:\Temp'   # на C: мало места

# проверить загрузку карты (сводка в лог)
& $unity -batchmode -nographics -quit -projectPath D:\UnityProjects\SpiderManUnity `
  -executeMethod SpiderMan.EditorTools.MapCommands.LoadReport -logFile D:\Temp\unity-load.log

# тесты
& $unity -batchmode -nographics -projectPath D:\UnityProjects\SpiderManUnity `
  -runTests -testPlatform EditMode -testResults D:\Temp\unity-tests.xml -logFile D:\Temp\unity-tests.log

# сцена и сборка Windows
& $unity -batchmode -nographics -quit -projectPath D:\UnityProjects\SpiderManUnity `
  -executeMethod SpiderMan.EditorTools.MapCommands.CreateScene -logFile D:\Temp\unity-scene.log
& $unity -batchmode -nographics -quit -projectPath D:\UnityProjects\SpiderManUnity `
  -executeMethod SpiderMan.EditorTools.MapCommands.BuildWindows -logFile D:\Temp\unity-build.log
```

Запуск собранной игры: `D:\UnityProjects\SpiderManUnity\Build\Windows\SpiderMan.exe` — в логе
`[SpiderMan] карта «Меридиан» загружена: 32226 сущностей, зданий 1579, дорог 24, мир 1092×1062 м`.

## Дальше

- Этап 1: построение сцены из карты (InstancedMesh зданий, дороги, река), камера, выбор.
- Этап 2: герой (GLB, риг, анимации `SpiderMotion/1`), управление, паутина, физика.
- Этап 3: город в игре (коллизии, крыши, трафик, враги, миссии, HUD, звук, сохранения).
- Этап 4: сборка Windows/WebGL, CI.
