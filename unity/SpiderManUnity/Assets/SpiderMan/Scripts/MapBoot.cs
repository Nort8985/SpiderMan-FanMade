using System.Collections.Generic;
using UnityEngine;
using SpiderMan.Game;
using SpiderMan.Map;

namespace SpiderMan
{
    /// <summary>
    /// Игра на сцене Unity. Город — объекты CityObjects (или резервный CityView, если их нет).
    /// Здесь: герой (HeroController + CameraRig), сбор «паучьих тайников», враги-хулиганы,
    /// HUD (скорость, паутина, здоровье, счёт), выбор объекта карты кликом по Tab.
    /// Управление: WASD — бег, Shift — спринт, Ctrl — шаг, Пробел/ЛКМ — паутина и прыжок,
    /// ПКМ — камера, колесо — зум, E — удар, T — костюм, R — на спавн, Tab — режим просмотра карты.
    /// </summary>
    public class MapBoot : MonoBehaviour
    {
        public string mapId = "meridian";
        public Shader instancedShader;
        public Shader unlitShader;

        public CityView view;
        public Camera cam;
        public MapDoc doc;
        public HeroController hero;
        public CameraRig camRig;
        public bool inspectMode;
        public string selectedInfo = "";

        private readonly List<Vector3> perches = new List<Vector3>();
        private readonly List<GameObject> pickups = new List<GameObject>();
        private readonly List<Vector3> pickupPos = new List<Vector3>();
        private readonly List<GameObject> enemies = new List<GameObject>();
        private readonly List<Vector3> enemyHome = new List<Vector3>();
        private readonly List<float> enemyHp = new List<float>();
        private GameObject outline;
        private GameObject selectedGo;
        private Vector3 inspectTarget = new Vector3(0, 30, 0);
        private float inspectYaw = 34f, inspectPitch = 30f, inspectDist = 640f;
        private Vector3 lastMouse;
        private bool dragging;
        private int score, collected;
        private float hp = 100f, invuln, enemyTimer, hintT;
        private bool sceneMode;
        private float groundY;
        private Material pickupMat, enemyMat;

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
            cam.fieldOfView = 55f; cam.nearClipPlane = 0.3f;
            try { doc = MapStore.LoadById(mapId); } catch (System.Exception e) { Debug.LogError("[SpiderMan] карта: " + e.Message); doc = null; }

            Vector3 spawn = new Vector3(-11f, 256f, -95f);
            var root = GameObject.Find("CityObjects");
            if (root != null)
            {
                sceneMode = true;
                foreach (var t in root.GetComponentsInChildren<Transform>(true))
                    if (t.GetComponent<MapEntityInfo>() != null && t.GetComponent<MapEntityInfo>().kind == "perch") perches.Add(t.position);
                // Маркеры старта/точек рывка — служебные: в игре они не нужны (герой появляется прямо в точке старта).
                foreach (var name in new[] { "spawns", "perches" })
                {
                    var g = root.transform.Find(name);
                    if (g) g.gameObject.SetActive(false);
                }
            }
            if (doc != null)
            {
                var sp = doc.entities.Find(e => e.kind == "spawn");
                if (sp != null) spawn = new Vector3(sp.transform.position.x, sp.transform.position.y + 0.5f, sp.transform.position.z);
            }
            groundY = 0f;
            if (!sceneMode)
            {
                // Резервный режим: города-объектов нет, строим instanced-вид и площадку для героя.
                view = new GameObject("City").AddComponent<CityView>();
                view.transform.SetParent(transform, false);
                if (instancedShader) view.instancedShader = instancedShader;
                if (unlitShader) view.unlitShader = unlitShader;
                if (doc != null) view.Build(doc);
                var floor = GameObject.CreatePrimitive(PrimitiveType.Cube);
                floor.name = "FallbackFloor";
                floor.transform.position = new Vector3(0, -0.5f, 0);
                floor.transform.localScale = new Vector3(400, 1, 400);
                groundY = 0f;
                spawn = new Vector3(0, 1.2f, 0);
                // Точки рывка для резервного режима — из карты.
                if (doc != null)
                    foreach (var e in doc.entities) if (e.kind == "perch") perches.Add(new Vector3(e.transform.position.x, e.transform.position.y, e.transform.position.z));
            }

            // Спавн: если в точке старта что-то есть (шпиль ориентира), ищем свободное место рядом.
            Physics.SyncTransforms();
            bool blocked = Physics.CheckSphere(spawn + Vector3.up * 1.2f, 1.4f);
            if (blocked)
            {
                Vector3 basePos = spawn;
                for (int ring = 1; ring <= 8 && blocked; ring++)
                {
                    for (int a = 0; a < 12; a++)
                    {
                        float ang = a * Mathf.PI / 6f;
                        Vector3 cand = basePos + new Vector3(Mathf.Cos(ang), 0, Mathf.Sin(ang)) * (ring * 4f);
                        if (!Physics.CheckSphere(cand + Vector3.up * 1.2f, 1.2f)) { spawn = cand + Vector3.up * 0.6f; blocked = false; break; }
                    }
                }
            }
            var heroGo = new GameObject("Hero");
            hero = heroGo.AddComponent<HeroController>();
            hero.Init(spawn);
            hero.perches = perches.ToArray();
            var rig = cam.gameObject.GetComponent<CameraRig>() ?? cam.gameObject.AddComponent<CameraRig>();
            rig.target = hero.transform; camRig = rig;
            cam.transform.position = spawn + new Vector3(-6, 6, -8);

            BuildPickupsAndEnemies();
            ApplyInspectCamera();
            // В игре курсор захвачен: мышь сразу управляет камерой (Esc — отпустить, клик — снова захват).
            Cursor.lockState = CursorLockMode.Locked;
            Cursor.visible = false;
            Debug.Log($"[SpiderMan] игра: карта «{(doc != null ? doc.metadata.name : "?")}», объектов в сцене {(sceneMode ? "CityObjects" : "CityView")}, точек рывка {perches.Count}, тайников {pickups.Count}, врагов {enemies.Count}, спавн {spawn}, блокирован={blocked}");
            InvokeRepeating(nameof(LogDiag), 3f, 3f);
        }

        private void BuildPickupsAndEnemies()
        {
            var sh = Resources.Load<Shader>("Shaders/InstancedColor");
            pickupMat = new Material(sh) { name = "Pickup" }; pickupMat.SetColor("_Color", new Color(1f, 0.82f, 0.25f));
            enemyMat = new Material(sh) { name = "Enemy" }; enemyMat.SetColor("_Color", new Color(0.85f, 0.2f, 0.2f));
            var rng = new System.Random(1337);
            // Тайники — на крышах случайных зданий из карты.
            if (doc != null)
            {
                var buildings = new List<MapEntity>();
                foreach (var e in doc.entities) if (e.kind == "building") buildings.Add(e);
                for (int i = 0; i < 14 && buildings.Count > 0; i++)
                {
                    var b = buildings[rng.Next(buildings.Count)];
                    float top = b.transform.position.y + Mathf.Abs(b.transform.scale.y) * 0.5f;
                    var go = GameObject.CreatePrimitive(PrimitiveType.Sphere);
                    go.name = "Pickup_" + i;
                    go.transform.position = new Vector3(b.transform.position.x, top + 1.4f, b.transform.position.z);
                    go.transform.localScale = Vector3.one * 1.6f;
                    Destroy(go.GetComponent<Collider>());
                    go.GetComponent<MeshRenderer>().sharedMaterial = pickupMat;
                    pickups.Add(go); pickupPos.Add(go.transform.position);
                }
                // Враги — на улицах у перекрёстков (первые 10 дорог).
                int n = 0;
                foreach (var e in doc.entities)
                {
                    if (e.kind != "road" || n >= 10) continue;
                    if ((n % 2) == 0)
                    {
                        var go = GameObject.CreatePrimitive(PrimitiveType.Capsule);
                        go.name = "Enemy_" + n;
                        Vector3 p = new Vector3(e.transform.position.x + 2f, 1.1f, e.transform.position.z + 2f);
                        go.transform.position = p;
                        go.transform.localScale = new Vector3(0.8f, 1.1f, 0.8f);
                        Destroy(go.GetComponent<Collider>());
                        go.GetComponent<MeshRenderer>().sharedMaterial = enemyMat;
                        enemies.Add(go); enemyHome.Add(p); enemyHp.Add(30f);
                    }
                    n++;
                }
            }
            if (enemies.Count == 0)
            {
                // Резервный режим: пара врагов на площадке.
                for (int i = 0; i < 4; i++)
                {
                    var go = GameObject.CreatePrimitive(PrimitiveType.Capsule);
                    go.name = "Enemy_" + i;
                    Vector3 p = new Vector3(-20 + i * 14, 1.1f, 20f);
                    go.transform.position = p; go.transform.localScale = new Vector3(0.8f, 1.1f, 0.8f);
                    Destroy(go.GetComponent<Collider>());
                    go.GetComponent<MeshRenderer>().sharedMaterial = enemyMat;
                    enemies.Add(go); enemyHome.Add(p); enemyHp.Add(30f);
                }
            }
        }

        private void Update()
        {
            if (!hero) return;
            if (Input.GetKeyDown(KeyCode.Tab)) { inspectMode = !inspectMode; Cursor.lockState = CursorLockMode.None; ApplyInspectCamera(); }
            if (Input.GetKeyDown(KeyCode.T)) hero.ToggleSuit();
            if (Input.GetKeyDown(KeyCode.R)) hero.Respawn();
            if (inspectMode)
            {
                UpdateInspect();
                return;
            }
            // Мышь — камера: в игре курсор захвачен; Esc отпускает, клик в окне — снова захват.
            if (Cursor.lockState != CursorLockMode.Locked && Input.GetMouseButtonDown(0)) Cursor.lockState = CursorLockMode.Locked;
            if (Input.GetKeyDown(KeyCode.Escape)) Cursor.lockState = CursorLockMode.None;
            Cursor.visible = Cursor.lockState != CursorLockMode.Locked;

            // Тайники: подобрать в радиусе 3 м.
            for (int i = pickups.Count - 1; i >= 0; i--)
            {
                if (!pickups[i]) continue;
                pickups[i].transform.Rotate(0, 90f * Time.deltaTime, 0);
                if ((pickups[i].transform.position - hero.transform.position).sqrMagnitude < 16f)
                {
                    Destroy(pickups[i]); pickups.RemoveAt(i); pickupPos.RemoveAt(i);
                    score += 18; collected++; hintT = 1.5f;
                }
            }
            // Враги: идут к герою в радиусе 45 м, бьют при касании, гибнут от удара E.
            invuln -= Time.deltaTime;
            for (int i = enemies.Count - 1; i >= 0; i--)
            {
                var en = enemies[i];
                if (!en) { enemies.RemoveAt(i); enemyHome.RemoveAt(i); enemyHp.RemoveAt(i); continue; }
                Vector3 d = hero.transform.position - en.transform.position; d.y = 0;
                float dist = d.magnitude;
                if (dist < 45f && dist > 1.4f)
                {
                    en.transform.position += d.normalized * 3.6f * Time.deltaTime;
                    en.transform.rotation = Quaternion.LookRotation(d.normalized);
                }
                else if (dist > 45f)
                {
                    Vector3 home = enemyHome[i];
                    en.transform.position = Vector3.MoveTowards(en.transform.position, home, 2f * Time.deltaTime);
                }
                if (dist < 1.8f && invuln <= 0f) { hp = Mathf.Max(0f, hp - 8f); invuln = 0.8f; if (hp <= 0f) { hero.Respawn(); hp = 100f; } }
                if ((Input.GetKeyDown(KeyCode.E) || (Cursor.lockState == CursorLockMode.Locked && Input.GetMouseButtonDown(0))) && dist < 3.5f)
                {
                    enemyHp[i] -= 15f;
                    if (enemyHp[i] <= 0f) { Destroy(en); score += 25; }
                }
            }
            if (hintT > 0f) hintT -= Time.deltaTime;
        }

        private bool swingingNow => hero && hero.swinging;

        private void LogDiag()
        {
            Debug.Log($"[SpiderMan] герой {hero.transform.position} · grounded={hero.grounded} · swinging={hero.swinging} · скорость={hero.Speed:0} · паутина={hero.web:0.00} · тайники={collected} · счёт={score} · lock={Cursor.lockState}");
        }

        private void ApplyInspectCamera()
        {
            if (camRig) camRig.enabled = !inspectMode;
            if (inspectMode) UpdateInspectCamera();
        }

        private void UpdateInspectCamera()
        {
            var rot = Quaternion.Euler(inspectPitch, inspectYaw, 0);
            cam.transform.position = inspectTarget + rot * Vector3.back * inspectDist;
            cam.transform.rotation = rot;
        }

        private void UpdateInspect()
        {
            if (Input.GetMouseButtonDown(1) || Input.GetMouseButtonDown(2)) { dragging = true; lastMouse = Input.mousePosition; }
            if (Input.GetMouseButtonUp(1) || Input.GetMouseButtonUp(2)) dragging = false;
            if (dragging)
            {
                var d = Input.mousePosition - lastMouse; lastMouse = Input.mousePosition;
                inspectYaw += d.x * 0.25f; inspectPitch = Mathf.Clamp(inspectPitch - d.y * 0.2f, 4f, 85f);
                UpdateInspectCamera();
            }
            float wheel = Input.mouseScrollDelta.y;
            if (Mathf.Abs(wheel) > 0.001f) { inspectDist = Mathf.Clamp(inspectDist * (1f - wheel * 0.1f), 25f, 2200f); UpdateInspectCamera(); }
            if (Input.GetMouseButtonUp(0) && sceneMode)
            {
                var hits = Physics.RaycastAll(cam.ScreenPointToRay(Input.mousePosition), 5000f);
                GameObject best = null; float bestD = float.MaxValue;
                foreach (var h in hits)
                {
                    var info = h.collider.GetComponentInParent<MapEntityInfo>();
                    if (info == null || !h.collider.gameObject.activeInHierarchy) continue;
                    if (h.distance < bestD) { bestD = h.distance; best = h.collider.gameObject; }
                }
                SelectSceneObject(best);
            }
            if (Input.GetKeyDown(KeyCode.F) && selectedGo) { inspectTarget = selectedGo.transform.position; UpdateInspectCamera(); }
        }

        private void SelectSceneObject(GameObject go)
        {
            selectedGo = go;
            var info = go ? go.GetComponent<MapEntityInfo>() : null;
            selectedInfo = info ? $"{info.entityName} ({info.id}) · {info.kind} · слой {info.layerName}" : "";
            if (outline == null)
            {
                outline = GameObject.CreatePrimitive(PrimitiveType.Cube);
                outline.name = "SelectionOutline";
                Destroy(outline.GetComponent<Collider>());
                var mat = new Material(Resources.Load<Shader>("Shaders/UnlitColor"));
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

        private void OnGUI()
        {
            if (!hero) return;
            var st = new GUIStyle(GUI.skin.label) { fontSize = 14 };
            if (inspectMode)
            {
                GUI.Label(new Rect(12, 10, 1200, 24), "Режим просмотра карты (Tab — назад к игре) · ПКМ — камера · колесо — зум · ЛКМ — выбрать объект · F — навести", st);
                if (!string.IsNullOrEmpty(selectedInfo)) GUI.Label(new Rect(12, 34, 1400, 24), "Выбрано: " + selectedInfo, st);
                return;
            }
            GUI.Label(new Rect(12, 10, 900, 24), $"Скорость: {hero.Speed:0} м/с · {(hero.swinging ? "ПОЛЁТ НА ПАУТИНЕ" : (hero.zipping ? "РЫВОК" : (hero.grounded ? "на земле" : "в воздухе")))} · Счёт: {score} · Тайники: {collected}", st);
            // Полоска паутины и здоровья.
            var bar = new Texture2D(1, 1); bar.SetPixel(0, 0, Color.white); bar.Apply();
            GUI.color = new Color(0.95f, 0.95f, 1f); GUI.DrawTexture(new Rect(12, 40, 220 * hero.Web, 12), bar);
            GUI.color = new Color(1f, 0.35f, 0.3f); GUI.DrawTexture(new Rect(12, 58, 220 * (hp / 100f), 12), bar);
            GUI.color = Color.white;
            GUI.Label(new Rect(240, 36, 300, 24), "паутина", st);
            GUI.Label(new Rect(240, 54, 300, 24), $"здоровье {hp:0}", st);
            if (hintT > 0f) GUI.Label(new Rect(Screen.width * 0.5f - 100, 80, 300, 30), "+18 · паучий тайник!", st);
            GUI.Label(new Rect(12, Screen.height - 30, 1260, 24), "WASD — бег · Shift — спринт · Пробел — прыжок · ПКМ/X/Z — паутина (держать) · Q — рывок к точке / подмотка · E/ЛКМ — удар · C — уклонение · T — костюм · R — на спавн · Tab — просмотр карты", st);
        }
    }
}
