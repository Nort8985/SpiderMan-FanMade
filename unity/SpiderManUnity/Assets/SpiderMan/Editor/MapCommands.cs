using System;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using SpiderMan.Map;

namespace SpiderMan.EditorTools
{
    /// <summary>
    /// Команды для batchmode и меню Unity:
    ///  - «Проверить загрузку» — читает meridian.map.json и пишет сводку в лог;
    ///  - «Создать тестовую сцену» — сцена с камерой, светом и загрузчиком карты;
    ///  - «Собрать Windows» — сборка Windows x64 в Build/Windows.
    /// </summary>
    public static class MapCommands
    {
        private const string ScenePath = "Assets/SpiderMan/Scenes/City.unity";

        [MenuItem("SpiderMan/Карта/Проверить загрузку")]
        public static void LoadReport()
        {
            var doc = MapStore.LoadMain();
            var sb = new System.Text.StringBuilder();
            sb.AppendLine($"[SpiderMan] карта «{doc.metadata.name}»: {doc.entities.Count} сущностей");
            foreach (var kind in new[] { "building", "road", "prop", "sign", "roof", "patch", "bridge", "block", "perch", "spawn", "entity" })
                sb.AppendLine($"[SpiderMan]   {kind}: {doc.Count(kind)}");
            sb.AppendLine($"[SpiderMan] мир: x {doc.metadata.world.bounds.x0}..{doc.metadata.world.bounds.x1}, z {doc.metadata.world.bounds.z0}..{doc.metadata.world.bounds.z1}");
            var index = MapStore.LoadIndex();
            sb.AppendLine($"[SpiderMan] карт проекта: {index.Count}: " + string.Join(", ", index.ConvertAll(m => m.name + " (" + m.id + ")")));
            Debug.Log(sb.ToString());
        }

        [MenuItem("SpiderMan/Карта/Создать тестовую сцену")]
        public static void CreateScene()
        {
            Directory.CreateDirectory(Path.GetDirectoryName(ScenePath) ?? "Assets/SpiderMan/Scenes");
            var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
            var camGo = new GameObject("Main Camera");
            camGo.tag = "MainCamera";
            var cam = camGo.AddComponent<Camera>();
            cam.clearFlags = CameraClearFlags.SolidColor;
            cam.backgroundColor = new Color(0.06f, 0.07f, 0.09f);
            cam.fieldOfView = 50f;
            cam.farClipPlane = 5000f;
            camGo.transform.position = new Vector3(-360, 330, -520);
            camGo.transform.LookAt(new Vector3(0, 30, 0));
            camGo.AddComponent<AudioListener>();
            var sunGo = new GameObject("Sun");
            var sun = sunGo.AddComponent<Light>();
            sun.type = LightType.Directional;
            sun.intensity = 1.4f;
            sunGo.transform.rotation = Quaternion.Euler(50, -30, 0);
            // Загрузчик карты: при запуске читает StreamingAssets и строит сводку (этап 0 — проверка, что карта доехала в билд).
            var boot = new GameObject("MapBoot");
            boot.AddComponent<MapBoot>();
            EditorSceneManager.SaveScene(scene, ScenePath);
            EditorBuildSettings.scenes = new[] { new EditorBuildSettingsScene(ScenePath, true) };
            AssetDatabase.SaveAssets();
            Debug.Log("[SpiderMan] сцена создана: " + ScenePath);
        }

        [MenuItem("SpiderMan/Карта/Собрать Windows")]
        public static void BuildWindows()
        {
            if (!File.Exists(ScenePath)) CreateScene();
            var outDir = "Build/Windows";
            Directory.CreateDirectory(outDir);
            var opts = new BuildPlayerOptions
            {
                scenes = new[] { ScenePath },
                locationPathName = outDir + "/SpiderMan.exe",
                target = BuildTarget.StandaloneWindows64,
                options = BuildOptions.None,
            };
            var report = BuildPipeline.BuildPlayer(opts);
            if (report.summary.result != UnityEditor.Build.Reporting.BuildResult.Succeeded)
                throw new Exception("Сборка Windows не удалась: " + report.summary.result);
            Debug.Log("[SpiderMan] собрано: " + outDir + "/SpiderMan.exe, " + report.summary.totalSize + " байт");
        }
    }
}
