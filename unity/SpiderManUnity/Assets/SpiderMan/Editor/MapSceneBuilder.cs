using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using SpiderMan.Map;

namespace SpiderMan.EditorTools
{
    /// <summary>
    /// Переносит карту SpiderMap/1 в сцену Unity настоящими GameObject-ами:
    /// CityObjects → группы по видам (buildings, roads, roofs…) → объекты с мешем,
    /// материалом из палитры, BoxCollider и компонентом MapEntityInfo.
    /// Так все объекты видны и редактируются в Hierarchy, а игра рисует их напрямую.
    /// </summary>
    public static class MapSceneBuilder
    {
        public const string RootName = "CityObjects";
        private const string PaletteDir = "Assets/SpiderMan/Materials/Palette";
        private const string MeshDir = "Assets/SpiderMan/Meshes";
        private const string ScenePath = "Assets/SpiderMan/Scenes/City.unity";

        private static readonly Dictionary<string, string> GroupName = new Dictionary<string, string>
        {
            { "building", "buildings" }, { "road", "roads" }, { "block", "blocks" }, { "bridge", "bridges" }, { "roof", "roofs" },
            { "patch", "patches" }, { "prop", "props" }, { "sign", "signs" }, { "entity", "details" }, { "perch", "perches" },
            { "spawn", "spawns" }, { "enemy", "enemies" }, { "collectible", "collectibles" }, { "missionPoint", "missionPoints" },
        };

        private static Mesh boxMesh, octaMesh;
        private static readonly Dictionary<string, Material> palette = new Dictionary<string, Material>();

        private static Mesh BoxMesh => boxMesh ? boxMesh : (boxMesh = AssetDatabase.LoadAssetAtPath<Mesh>(MeshDir + "/UnitBox.asset"));
        private static Mesh OctaMesh => octaMesh ? octaMesh : (octaMesh = AssetDatabase.LoadAssetAtPath<Mesh>(MeshDir + "/MarkerOcta.asset"));

        /// <summary>Создаёт меши и материалы-палитру, если их ещё нет.</summary>
        public static void EnsureAssets()
        {
            MapCommands.EnsureMaterials();
            Directory.CreateDirectory(MeshDir);
            if (!File.Exists(MeshDir + "/UnitBox.asset"))
            {
                var m = CityView.BuildBoxMesh();
                AssetDatabase.CreateAsset(m, MeshDir + "/UnitBox.asset");
            }
            if (!File.Exists(MeshDir + "/MarkerOcta.asset"))
            {
                var m = CityView.BuildOctaMesh();
                AssetDatabase.CreateAsset(m, MeshDir + "/MarkerOcta.asset");
            }
            Directory.CreateDirectory(PaletteDir);
            AssetDatabase.SaveAssets();
            AssetDatabase.Refresh();
            boxMesh = AssetDatabase.LoadAssetAtPath<Mesh>(MeshDir + "/UnitBox.asset");
            octaMesh = AssetDatabase.LoadAssetAtPath<Mesh>(MeshDir + "/MarkerOcta.asset");
        }

        private static Material PaletteMaterial(Color c, Shader shader)
        {
            string hex = ColorUtility.ToHtmlStringRGB(c).ToLowerInvariant();
            if (palette.TryGetValue(hex, out var m) && m) return m;
            string path = PaletteDir + "/c_" + hex + ".mat";
            m = AssetDatabase.LoadAssetAtPath<Material>(path);
            if (!m)
            {
                m = new Material(shader) { enableInstancing = true };
                m.SetColor("_Color", c);
                AssetDatabase.CreateAsset(m, path);
            }
            palette[hex] = m;
            return m;
        }

        /// <summary>Строит объекты карты в активной сцене (или в City.unity). Возвращает число созданных.</summary>
        public static int Build(MapDoc doc, bool saveScene)
        {
            EnsureAssets();
            // Строим в активной сцене (новая из CreateScene или открытая City.unity).
            var scene = EditorSceneManager.GetActiveScene();
            if (!scene.isLoaded) scene = EditorSceneManager.OpenScene(ScenePath, OpenSceneMode.Single);

            var old = GameObject.Find(RootName);
            if (old) Object.DestroyImmediate(old);

            var root = new GameObject(RootName);
            var groups = new Dictionary<string, Transform>();
            foreach (var kind in MapVisual.Order)
            {
                var g = new GameObject(GroupName.TryGetValue(kind, out var n) ? n : kind);
                g.transform.SetParent(root.transform, false);
                groups[kind] = g.transform;
            }
            var shader = Resources.Load<Shader>("Shaders/InstancedColor");
            if (!shader) shader = Shader.Find("SpiderMan/InstancedColor");
            if (!shader) throw new System.Exception("Не найден шейдер SpiderMan/InstancedColor");
            var box = BoxMesh ?? throw new System.Exception("Нет меша UnitBox.asset");
            var octa = OctaMesh ?? throw new System.Exception("Нет меша MarkerOcta.asset");

            int created = 0;
            foreach (var e in doc.entities)
            {
                if (!groups.TryGetValue(e.kind, out var parent)) continue;
                if (!MapVisual.TryBox(e, out var p, out var eul, out var s, out var color)) continue;
                var go = new GameObject(string.IsNullOrEmpty(e.name) ? e.id : e.name + " · " + e.id);
                go.transform.SetParent(parent, false);
                go.transform.localPosition = p;
                go.transform.localRotation = Quaternion.Euler(eul);
                go.transform.localScale = s;
                bool marker = MapVisual.Markers.Contains(e.kind);
                go.AddComponent<MeshFilter>().sharedMesh = marker ? octa : box;
                var mr = go.AddComponent<MeshRenderer>();
                mr.sharedMaterial = PaletteMaterial(color, shader);
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                mr.receiveShadows = false;
                var col = go.AddComponent<BoxCollider>();
                col.size = Vector3.one;
                var info = go.AddComponent<MapEntityInfo>();
                info.id = e.id;
                info.kind = e.kind;
                info.layerName = e.layer;
                info.entityName = e.name;
                created++;
            }
            // Служебные виды (как и в веб-редакторе) по умолчанию скрыты — включаются галочкой в Hierarchy.
            foreach (var hidden in MapVisual.DefaultHidden)
                if (groups.TryGetValue(hidden, out var g)) g.gameObject.SetActive(false);

            EditorSceneManager.MarkSceneDirty(scene);
            if (saveScene) EditorSceneManager.SaveScene(scene);
            Debug.Log($"[SpiderMan] в сцену добавлено объектов: {created} (групп {groups.Count}); сцена {scene.path}" + (saveScene ? " — сохранена" : " — не сохранена (Ctrl+S)"));
            return created;
        }

        public static int BuildFromStreaming(bool saveScene)
        {
            return Build(MapStore.LoadMain(), saveScene);
        }
    }
}
