using System;
using System.Collections.Generic;
using UnityEngine;
using SpiderMan.Map;

namespace SpiderMan
{
    /// <summary>
    /// Этап 1: карта в сцене Unity.
    ///  - Если в сцене уже есть объекты карты (CityObjects, их ставит «SpiderMan → Карта → Обновить объекты карты в сцене»),
    ///    работаем с ними: выбор лучом по коллайдерам, подсветка, камера.
    ///  - Если объектов нет (например, запустили сцену до построения) — строим город из карты через CityView.
    /// Камера: ПКМ/СКМ — орбита, колесо — масштаб, ЛКМ — выбрать, F — навести на выбранное.
    /// </summary>
    public class MapBoot : MonoBehaviour
    {
        public string mapId = "meridian";
        public Shader instancedShader;
        public Shader unlitShader;

        public CityView view;
        public Camera cam;
        public Vector3 target = new Vector3(0, 30, 0);
        public float distance = 640f;
        public float yaw = 34f, pitch = 30f;
        public MapDoc doc;
        public string selectedInfo = "";

        private readonly List<GameObject> outlinePool = new List<GameObject>();
        private GameObject outline;
        private GameObject selectedGo;
        private Vector2 downPos;
        private bool dragging;
        private Vector3 lastMouse;
        private float flyT;
        private bool sceneMode;
        private int diagFrames;
        private bool diagDone;

        private void Start()
        {
            if (!cam) cam = Camera.main;
            if (!cam)
            {
                var camGo = new GameObject("Main Camera");
                camGo.tag = "MainCamera";
                cam = camGo.AddComponent<Camera>();
                cam.clearFlags = CameraClearFlags.SolidColor;
                cam.backgroundColor = new Color(0.06f, 0.07f, 0.09f);
                cam.farClipPlane = 5000f;
            }
            cam.fieldOfView = 50f;
            cam.nearClipPlane = 0.5f;

            var root = GameObject.Find("CityObjects");
            if (root != null)
            {
                // Объекты карты уже в сцене: карта читается только для подписи в инспекторе.
                sceneMode = true;
                try { doc = MapStore.LoadById(mapId); } catch { doc = null; }
                ApplyCamera();
                int n = 0;
                foreach (var t in root.GetComponentsInChildren<Transform>(true)) if (t.GetComponent<MapEntityInfo>() != null) n++;
                Debug.Log($"[SpiderMan] карта в сцене: объектов {n}, групп {root.transform.childCount}; карта «{(doc != null ? doc.metadata.name : "?")}»");
            }
            else
            {
                try { doc = MapStore.LoadById(mapId); }
                catch (Exception e) { Debug.LogError("[SpiderMan] не удалось загрузить карту: " + e.Message); return; }
                view = new GameObject("City").AddComponent<CityView>();
                view.transform.SetParent(transform, false);
                if (instancedShader) view.instancedShader = instancedShader;
                if (unlitShader) view.unlitShader = unlitShader;
                view.Build(doc);
                ApplyCamera();
                var w = doc.metadata.world;
                Debug.Log($"[SpiderMan] карта «{doc.metadata.name}» загружена: {doc.entities.Count} сущностей, в сцене {view.builtCount} ({view.kindsBuilt} видов)" + (w != null ? $", мир {w.bounds.Width:0}×{w.bounds.Depth:0} м" : ""));
            }
            try
            {
                var dir = Application.isEditor ? Application.dataPath + "/../Temp/SpiderMaps" : Application.persistentDataPath;
                MapStore.EnsureWritableMaps(dir);
            }
            catch { /* копия карт для записи не критична для просмотра */ }
        }

        private void Update()
        {
            if (!cam) return;
            if (Input.GetMouseButtonDown(1) || Input.GetMouseButtonDown(2)) { dragging = true; lastMouse = Input.mousePosition; }
            if (Input.GetMouseButtonUp(1) || Input.GetMouseButtonUp(2)) dragging = false;
            if (dragging)
            {
                var d = Input.mousePosition - lastMouse;
                lastMouse = Input.mousePosition;
                yaw += d.x * 0.25f;
                pitch = Mathf.Clamp(pitch - d.y * 0.2f, 4f, 85f);
                ApplyCamera();
            }
            float wheel = Input.mouseScrollDelta.y;
            if (Mathf.Abs(wheel) > 0.001f) { distance = Mathf.Clamp(distance * (1f - wheel * 0.1f), 25f, 2200f); ApplyCamera(); }
            if (Input.GetMouseButtonDown(0)) downPos = Input.mousePosition;
            if (Input.GetMouseButtonUp(0) && ((Vector2)Input.mousePosition - downPos).sqrMagnitude < 25f)
            {
                var ray = cam.ScreenPointToRay(Input.mousePosition);
                if (sceneMode) PickSceneObject(ray);
                else
                {
                    var id = view.Pick(ray);
                    view.Select(id);
                    selectedInfo = Describe(id);
                    if (id != null) Debug.Log("[SpiderMan] выбрано: " + selectedInfo);
                }
            }
            if (Input.GetKeyDown(KeyCode.F))
            {
                var e = doc != null && !string.IsNullOrEmpty(SelectedId()) ? doc.Find(SelectedId()) : null;
                if (e != null)
                {
                    target = new Vector3(e.transform.position.x, e.transform.position.y, e.transform.position.z);
                    distance = Mathf.Clamp(Mathf.Max(e.transform.scale.x, e.transform.scale.y, e.transform.scale.z) * 3f, 30f, 800f);
                    flyT = 0.4f;
                    ApplyCamera();
                }
            }
            if (flyT > 0f) flyT -= Time.deltaTime;
        }

        private string SelectedId()
        {
            if (sceneMode) { var i = selectedGo ? selectedGo.GetComponent<MapEntityInfo>() : null; return i ? i.id : null; }
            return view ? view.selectedId : null;
        }

        /// <summary>Выбор объекта в сцене: луч по коллайдерам CityObjects (с учётом активности групп).</summary>
        private void PickSceneObject(Ray ray)
        {
            var hits = Physics.RaycastAll(ray, 5000f);
            GameObject best = null;
            float bestD = float.MaxValue;
            foreach (var h in hits)
            {
                var info = h.collider.GetComponentInParent<MapEntityInfo>();
                if (info == null || !h.collider.gameObject.activeInHierarchy) continue;
                if (h.distance < bestD) { bestD = h.distance; best = h.collider.gameObject; }
            }
            SelectSceneObject(best);
        }

        private void SelectSceneObject(GameObject go)
        {
            selectedGo = go;
            var info = go ? go.GetComponent<MapEntityInfo>() : null;
            selectedInfo = info ? $"{info.entityName} ({info.id}) · {info.kind} · слой {info.layerName} · {go.transform.position}" : "";
            if (info != null) Debug.Log("[SpiderMan] выбрано: " + selectedInfo);
            // Подсветка: вокруг выбранного объекта — полупрозрачный контур (материал SelectionOutline).
            if (outline == null)
            {
                outline = GameObject.CreatePrimitive(PrimitiveType.Cube);
                outline.name = "SelectionOutline";
                Destroy(outline.GetComponent<Collider>());
                var sh = Resources.Load<Shader>("Shaders/UnlitColor");
                var mat = new Material(sh) { name = "SelectionOutlineRuntime" };
                mat.SetColor("_Color", new Color(1f, 0.75f, 0.31f, 1f));
                outline.GetComponent<MeshRenderer>().sharedMaterial = mat;
            }
            outline.SetActive(go != null);
            if (go != null)
            {
                outline.transform.position = go.transform.position;
                outline.transform.rotation = go.transform.rotation;
                outline.transform.localScale = go.transform.lossyScale + Vector3.one * 0.8f;
            }
        }

        private void LateUpdate()
        {
            if (diagDone) return;
            diagFrames++;
            if (diagFrames < 90) return;
            diagDone = true;
            if (sceneMode) Debug.Log($"[SpiderMan] отрисовка сцены: камера {cam.transform.position} → {target}, FOV {cam.fieldOfView}");
            else if (view != null)
            {
                var sh = view.instancedShader;
                Debug.Log($"[SpiderMan] отрисовка: экземпляров {view.drawnInstances}, батчей {view.drawnCalls}, камера {cam.transform.position} → {target}, FOV {cam.fieldOfView}, shader {(sh ? sh.name : "НЕТ")}");
            }
        }

        public string Describe(string id)
        {
            if (string.IsNullOrEmpty(id) || doc == null) return "";
            var e = doc.Find(id);
            if (e == null) return "";
            return $"{e.name} ({e.id}) · {e.kind} · слой {e.layer} · позиция {e.transform.position} · размер {e.transform.scale}";
        }

        private void ApplyCamera()
        {
            var rot = Quaternion.Euler(pitch, yaw, 0);
            cam.transform.position = target + (rot * Vector3.back) * distance;
            cam.transform.rotation = rot;
        }

        private void OnGUI()
        {
            var style = new GUIStyle(GUI.skin.label) { fontSize = 14 };
            if (sceneMode)
            {
                GUI.Label(new Rect(12, 10, 900, 24), "Карта в сцене Unity: объекты CityObjects (группы по видам)", style);
            }
            else if (doc != null)
            {
                GUI.Label(new Rect(12, 10, 900, 24), $"Карта «{doc.metadata.name}» · сущностей {doc.entities.Count} · в сцене {view.builtCount} · видов {view.kindsBuilt}", style);
            }
            if (!string.IsNullOrEmpty(selectedInfo)) GUI.Label(new Rect(12, 34, 1400, 24), "Выбрано: " + selectedInfo, style);
            GUI.Label(new Rect(12, Screen.height - 30, 1100, 24), "ПКМ — вращать камеру · колесо — масштаб · ЛКМ — выбрать · F — навести на выбранное", style);
        }
    }
}
