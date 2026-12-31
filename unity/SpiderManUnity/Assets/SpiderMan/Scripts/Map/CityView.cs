using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace SpiderMan.Map
{
    /// <summary>
    /// Строит сцену города из карты. Каждая сущность рисуется через DrawMeshInstanced
    /// (один вызов на вид, батчами по 1023 экземпляра), маркеры — октаэдрами.
    /// Выбор кликом — луч по ящикам сущностей (в их локальных координатах).
    /// </summary>
    public class CityView : MonoBehaviour
    {
        public Shader instancedShader;
        public Shader unlitShader;

        private class InstanceBuffer
        {
            public Matrix4x4[] matrices;
            public Vector4[] colors;
            public MaterialPropertyBlock block;
        }

        private class KindBatch
        {
            public string kind;
            public List<MapEntity> entities = new List<MapEntity>();
            public List<Matrix4x4> matrices = new List<Matrix4x4>();
            public List<Vector4> colors = new List<Vector4>();
            public Mesh mesh;
            // Готовые срезы по 1023 экземпляра: в Update не нужно ничего копировать.
            public List<Matrix4x4[]> matChunks = new List<Matrix4x4[]>();
            public List<Vector4[]> colChunks = new List<Vector4[]>();
            // Готовые Instanced-буферы: Graphics.RenderMeshInstanced рисует их как InstancedMesh,
            // а Graphics.DrawMeshInstanced в HDRP/URP без SRP Batcher молча ничего не рисует.
            public List<RenderParams> renderParams = new List<RenderParams>();
            public List<InstanceBuffer> buffers = new List<InstanceBuffer>();
        }

        private readonly List<KindBatch> batches = new List<KindBatch>();
        private readonly HashSet<string> hidden = new HashSet<string>(MapVisual.DefaultHidden);
        private readonly Dictionary<string, KindBatch> byKind = new Dictionary<string, KindBatch>();
        private MapDoc doc;
        private const int MaxPerDraw = 1023;
        private Mesh boxMesh, markerMesh;
        private Material boxMat, markerMat, unlitMat;
        public Material boxMaterial => boxMat;
        public Material markerMaterial => markerMat;
        private MaterialPropertyBlock block;
        private GameObject outlineGo;
        private MeshRenderer outlineRenderer;
        public string selectedId { get; private set; }
        public int builtCount { get; private set; }
        public int kindsBuilt { get; private set; }
        /// <summary>Сколько экземпляров реально отправлено в отрисовку на последнем кадре (для диагностики).</summary>
        public int drawnInstances { get; private set; }
        public int drawnCalls { get; private set; }

        private static readonly int ColorProp = Shader.PropertyToID("_Color");

        private void Awake()
        {
            boxMesh = BuildBoxMesh();
            markerMesh = BuildOctaMesh();
            // Shader.Find в сборке может не найти шейдер, поэтому сначала пробуем Resources.
            var inst = Resources.Load<Shader>("Shaders/InstancedColor");
            var unlit = Resources.Load<Shader>("Shaders/UnlitColor");
            if (!inst) inst = Shader.Find("SpiderMan/InstancedColor");
            if (!unlit) unlit = Shader.Find("SpiderMan/UnlitColor");
            instancedShader = inst;
            unlitShader = unlit;
            if (!instancedShader) Debug.LogError("[SpiderMan] не найден шейдер SpiderMan/InstancedColor");
            if (!unlitShader) Debug.LogError("[SpiderMan] не найден шейдер SpiderMan/UnlitColor");
            // Материалы-ассеты из Resources: у них включён instancing, поэтому вариант шейдера
            // с multi_compile_instancing попадает в сборку (иначе DrawMeshInstanced рисует пустоту).
            boxMat = Resources.Load<Material>("Materials/CityBox");
            markerMat = Resources.Load<Material>("Materials/CityMarker");
            unlitMat = Resources.Load<Material>("Materials/SelectionOutline");
            if (!boxMat) { boxMat = new Material(instancedShader) { name = "CityBox", enableInstancing = true }; }
            if (!markerMat) { markerMat = new Material(instancedShader) { name = "CityMarker", enableInstancing = true }; }
            if (!unlitMat) { unlitMat = new Material(unlitShader) { name = "SelectionOutline" }; }
            block = new MaterialPropertyBlock();
            outlineGo = new GameObject("SelectionOutline");
            outlineGo.transform.SetParent(transform, false);
            outlineRenderer = outlineGo.AddComponent<MeshRenderer>();
            outlineRenderer.sharedMaterial = unlitMat;
            outlineRenderer.shadowCastingMode = ShadowCastingMode.Off;
            outlineRenderer.receiveShadows = false;
            outlineRenderer.enabled = false;
        }

        /// <summary>Строит сцену из документа карты.</summary>
        public void Build(MapDoc map)
        {
            doc = map;
            batches.Clear();
            byKind.Clear();
            builtCount = 0;
            kindsBuilt = 0;
            foreach (var kind in MapVisual.Order)
            {
                if (hidden.Contains(kind)) continue;
                KindBatch batch = null;
                foreach (var e in doc.entities)
                {
                    if (e.kind != kind || !e.visible) continue;
                    if (batch == null) batch = new KindBatch { kind = kind, mesh = MapVisual.Markers.Contains(kind) ? markerMesh : boxMesh };
                    MapVisual.TryBox(e, out var p, out var eul, out var s, out var c);
                    batch.entities.Add(e);
                    batch.matrices.Add(Matrix4x4.TRS(p, Quaternion.Euler(eul), s));
                    batch.colors.Add(c);
                }
                if (batch == null) continue;
                for (int start = 0; start < batch.matrices.Count; start += MaxPerDraw)
                {
                    int count = Mathf.Min(MaxPerDraw, batch.matrices.Count - start);
                    var mats = batch.matrices.GetRange(start, count).ToArray();
                    var cols = batch.colors.GetRange(start, count).ToArray();
                    batch.matChunks.Add(mats);
                    batch.colChunks.Add(cols);
                    var buf = new InstanceBuffer { matrices = mats, colors = cols, block = new MaterialPropertyBlock() };
                    buf.block.SetVectorArray(ColorProp, cols);
                    batch.buffers.Add(buf);
                    batch.renderParams.Add(new RenderParams(batch.mesh == markerMesh ? markerMat : boxMat)
                    {
                        worldBounds = new Bounds(Vector3.zero, Vector3.one * 2000f),
                        shadowCastingMode = ShadowCastingMode.Off,
                        receiveShadows = false,
                        layer = 0,
                    });
                }
                batches.Add(batch);
                byKind[kind] = batch;
                builtCount += batch.entities.Count;
                kindsBuilt++;
            }
            UpdateOutline();
        }

        public void SetKindVisible(string kind, bool visible)
        {
            if (visible) hidden.Remove(kind); else hidden.Add(kind);
            if (doc != null) Build(doc);
        }

        public int CountKind(string kind) => byKind.TryGetValue(kind, out var b) ? b.entities.Count : 0;

        private void Update()
        {
            if (batches.Count == 0) return;
            drawnInstances = 0;
            drawnCalls = 0;
            for (int b = 0; b < batches.Count; b++)
            {
                var batch = batches[b];
                for (int c = 0; c < batch.buffers.Count; c++)
                {
                    var buf = batch.buffers[c];
                    // Цвет на экземпляр передаём через MaterialPropertyBlock (в RenderParams его нет).
                    Graphics.DrawMeshInstanced(batch.mesh, 0, batch.mesh == markerMesh ? markerMat : boxMat, buf.matrices, buf.matrices.Length, buf.block, ShadowCastingMode.Off, false, 0, null, LightProbeUsage.Off, null);
                    drawnInstances += buf.matrices.Length;
                    drawnCalls++;
                }
            }
        }

        /// <summary>Луч по сущностям: id ближайшего ящика под лучом или null.</summary>
        public string Pick(Ray ray)
        {
            string best = null;
            float bestT = float.MaxValue;
            for (int b = 0; b < batches.Count; b++)
            {
                var batch = batches[b];
                int n = batch.entities.Count;
                for (int i = 0; i < n; i++)
                {
                    var inv = batch.matrices[i].inverse;
                    var ro = inv.MultiplyPoint3x4(ray.origin);
                    var rd = inv.MultiplyVector(ray.direction);
                    if (RayBox(ro, rd, out float t) && t >= 0f && t < bestT)
                    {
                        bestT = t;
                        best = batch.entities[i].id;
                    }
                }
            }
            return best;
        }

        /// <summary>Пересечение луча с единичным кубом [-0.5, 0.5]^3 (в локальных координатах экземпляра).</summary>
        public static bool RayBox(Vector3 ro, Vector3 rd, out float t)
        {
            t = 0f;
            float tmin = float.NegativeInfinity, tmax = float.PositiveInfinity;
            for (int a = 0; a < 3; a++)
            {
                float o = ro[a], d = rd[a];
                if (Mathf.Abs(d) < 1e-8f)
                {
                    if (o < -0.5f || o > 0.5f) return false;
                    continue;
                }
                float t1 = (-0.5f - o) / d, t2 = (0.5f - o) / d;
                if (t1 > t2) { var s = t1; t1 = t2; t2 = s; }
                if (t1 > tmin) tmin = t1;
                if (t2 < tmax) tmax = t2;
                if (tmin > tmax) return false;
            }
            if (tmax < 0f) return false;
            t = tmin >= 0f ? tmin : tmax;
            return true;
        }

        public void Select(string id)
        {
            selectedId = id;
            UpdateOutline();
        }

        private void UpdateOutline()
        {
            if (outlineRenderer == null) return;
            if (string.IsNullOrEmpty(selectedId) || doc == null)
            {
                outlineRenderer.enabled = false;
                return;
            }
            var e = doc.Find(selectedId);
            if (e == null)
            {
                outlineRenderer.enabled = false;
                return;
            }
            MapVisual.TryBox(e, out var p, out var eul, out var s, out _);
            outlineGo.transform.position = p;
            outlineGo.transform.rotation = Quaternion.Euler(eul);
            outlineGo.transform.localScale = new Vector3(Mathf.Abs(s.x) + 0.8f, Mathf.Abs(s.y) + 0.8f, Mathf.Abs(s.z) + 0.8f);
            outlineRenderer.enabled = true;
        }

        public static Mesh BuildBoxMesh()
        {
            // Кубик 1×1×1 с центром в нуле: вершины в [-0.5, 0.5] по всем осям.
            var m = new Mesh { name = "UnitBox" };
            var v = new List<Vector3>(24);
            var n = new List<Vector3>(24);
            var idx = new List<int>(36);
            void Quad(Vector3 normal, Vector3 a, Vector3 b, Vector3 c, Vector3 d)
            {
                int i0 = v.Count;
                v.Add(a); v.Add(b); v.Add(c); v.Add(d);
                for (int k = 0; k < 4; k++) n.Add(normal);
                idx.Add(i0); idx.Add(i0 + 1); idx.Add(i0 + 2); idx.Add(i0); idx.Add(i0 + 2); idx.Add(i0 + 3);
            }
            const float h = 0.5f;
            // Верх и низ (порядок обхода не важен: у шейдера Cull Off).
            Quad(Vector3.up, new Vector3(-h, h, -h), new Vector3(-h, h, h), new Vector3(h, h, h), new Vector3(h, h, -h));
            Quad(Vector3.down, new Vector3(-h, -h, -h), new Vector3(h, -h, -h), new Vector3(h, -h, h), new Vector3(-h, -h, h));
            Quad(Vector3.forward, new Vector3(-h, -h, h), new Vector3(h, -h, h), new Vector3(h, h, h), new Vector3(-h, h, h));
            Quad(Vector3.back, new Vector3(h, -h, -h), new Vector3(-h, -h, -h), new Vector3(-h, h, -h), new Vector3(h, h, -h));
            Quad(Vector3.right, new Vector3(h, -h, h), new Vector3(h, -h, -h), new Vector3(h, h, -h), new Vector3(h, h, h));
            Quad(Vector3.left, new Vector3(-h, -h, -h), new Vector3(-h, -h, h), new Vector3(-h, h, h), new Vector3(-h, h, -h));
            m.SetVertices(v); m.SetNormals(n); m.SetTriangles(idx, 0);
            m.RecalculateBounds();
            return m;
        }

        public static Mesh BuildOctaMesh()
        {
            var m = new Mesh { name = "MarkerOcta" };
            var v = new List<Vector3> { Vector3.up, Vector3.down, Vector3.forward, Vector3.back, Vector3.right, Vector3.left };
            var n = new List<Vector3> { Vector3.up, Vector3.down, Vector3.forward, Vector3.back, Vector3.right, Vector3.left };
            var idx = new List<int> { 0, 2, 4, 0, 4, 3, 0, 3, 5, 0, 5, 2, 1, 4, 2, 1, 3, 4, 1, 5, 3, 1, 2, 5 };
            m.SetVertices(v); m.SetNormals(n); m.SetTriangles(idx, 0);
            m.RecalculateBounds();
            return m;
        }
    }
}
