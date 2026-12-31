using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using Newtonsoft.Json.Linq;

namespace SpiderMan.Map
{
    /// <summary>Примитив карты: позиция, поворот (Эйлер, радианы, XYZ), масштаб.</summary>
    [Serializable]
    public struct Vec3
    {
        public float x, y, z;
        public Vec3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; }
        public override string ToString() => $"{x:0.###}, {y:0.###}, {z:0.###}";
    }

    [Serializable]
    public struct TransformData
    {
        public Vec3 position, rotation, scale;
        public static TransformData Identity => new TransformData { position = new Vec3(0, 0, 0), rotation = new Vec3(0, 0, 0), scale = new Vec3(1, 1, 1) };
    }

    [Serializable]
    public struct RectData
    {
        public float x0, z0, x1, z1;
        public float Width => Math.Abs(x1 - x0);
        public float Depth => Math.Abs(z1 - z0);
        public float CenterX => (x0 + x1) * 0.5f;
        public float CenterZ => (z0 + z1) * 0.5f;
    }

    [Serializable]
    public class MapWorld
    {
        public int gridCols, gridRows;
        public bool hasGrid;
        public RectData bounds, river, park;
        public Vec3 landmark; // x, top, z — как в карте: x, y = top, z
        public Vec3 site;
        public float railX, railZ0, railZ1;
        public float[] railStations = Array.Empty<float>();
        public float? waterY, curb;
    }

    [Serializable]
    public class MapMetadata
    {
        public string name = "Карта";
        public string author;
        public string updatedAt;
        public string description;
        public MapWorld world;
    }

    /// <summary>Сущность карты: трансформ, видимость, слой и свободные данные компонента.</summary>
    [Serializable]
    public class MapEntity
    {
        public string id;
        public string name;
        public string kind;
        public TransformData transform;
        public bool visible = true;
        public string layer;
        public JObject data;

        /// <summary>Число из data или значение по умолчанию.</summary>
        public float Num(string key, float fallback = 0f)
        {
            var t = data?[key];
            if (t == null || t.Type == JTokenType.Null) return fallback;
            return t.Value<float?>() ?? fallback;
        }

        public string Str(string key, string fallback = "")
        {
            var t = data?[key];
            return t != null && t.Type == JTokenType.String ? t.Value<string>() : fallback;
        }

        public bool Bool(string key, bool fallback = false)
        {
            var t = data?[key];
            return t != null && t.Type == JTokenType.Boolean ? t.Value<bool>() : fallback;
        }
    }

    /// <summary>Документ карты SpiderMap/1.</summary>
    public class MapDoc
    {
        public const string FormatName = "SpiderMap/1";
        public string format = FormatName;
        public int version = 1;
        public MapMetadata metadata = new MapMetadata();
        public List<MapEntity> entities = new List<MapEntity>();
        public JObject extra;

        public int Count(string kind)
        {
            int n = 0;
            foreach (var e in entities) if (e.kind == kind) n++;
            return n;
        }

        public MapEntity Find(string id)
        {
            foreach (var e in entities) if (e.id == id) return e;
            return null;
        }
    }

    /// <summary>Запись списка карт проекта (maps/index.json).</summary>
    [Serializable]
    public class MapEntry
    {
        public string id;
        public string name;
        public string file;
        public string description;
    }

    /// <summary>Ошибка разбора карты с понятным текстом.</summary>
    public class MapFormatException : Exception
    {
        public MapFormatException(string message) : base(message) { }
    }

    /// <summary>
    /// Чтение и запись карты SpiderMap/1. Понимает обычный JSON и компактную форму
    /// (compact: 1 + columns + строки-массивы) — ту, что сохраняет веб-редактор.
    /// Формат описан в репозитории игры: src/engine/map/schema.ts и serialize.ts.
    /// </summary>
    public static class MapFormat
    {
        private static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

        /// <summary>Разбирает JSON карты. Бросает MapFormatException с понятной причиной.</summary>
        public static MapDoc Parse(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) throw new MapFormatException("Пустой текст карты");
            JObject root;
            try { root = JObject.Parse(json); }
            catch (Exception e) { throw new MapFormatException("Карта не является корректным JSON: " + e.Message); }

            var format = root["format"]?.Value<string>();
            if (format != MapDoc.FormatName) throw new MapFormatException($"Ожидается формат «{MapDoc.FormatName}», получено «{format}»");
            var version = root["version"]?.Value<int?>() ?? 0;
            if (version != 1) throw new MapFormatException($"Неподдерживаемая версия карты: {version}");

            var doc = new MapDoc { format = format, version = version, metadata = ParseMetadata(root["metadata"] as JObject) };
            if (root["extra"] is JObject extra) doc.extra = extra;

            if (root["compact"] != null)
            {
                if (root["compact"]!.Value<int>() != 1) throw new MapFormatException($"Неподдерживаемая версия компактной карты: {root["compact"]}");
                doc.entities = ParseCompact(root);
            }
            else
            {
                var list = root["entities"] as JArray ?? throw new MapFormatException("В карте нет списка сущностей");
                var ids = new HashSet<string>();
                foreach (var item in list)
                {
                    var e = ParseEntity(item as JObject);
                    if (e == null) continue;
                    if (!ids.Add(e.id)) throw new MapFormatException($"Повторяющийся id сущности: {e.id}");
                    doc.entities.Add(e);
                }
            }
            return doc;
        }

        private static MapMetadata ParseMetadata(JObject m)
        {
            var meta = new MapMetadata();
            if (m == null) return meta;
            meta.name = m["name"]?.Value<string>() ?? "Карта";
            meta.author = m["author"]?.Value<string>();
            meta.updatedAt = m["updatedAt"]?.Value<string>();
            meta.description = m["description"]?.Value<string>();
            if (m["world"] is JObject w) meta.world = ParseWorld(w);
            return meta;
        }

        private static MapWorld ParseWorld(JObject w)
        {
            var world = new MapWorld
            {
                bounds = ParseRect(w["bounds"]),
                river = ParseRect(w["river"]),
                park = ParseRect(w["park"]),
            };
            if (w["grid"] is JObject g)
            {
                world.hasGrid = true;
                world.gridCols = g["cols"]?.Value<int>() ?? 0;
                world.gridRows = g["rows"]?.Value<int>() ?? 0;
            }
            if (w["landmark"] is JObject lm)
                world.landmark = new Vec3(lm["x"]?.Value<float>() ?? 0f, lm["top"]?.Value<float>() ?? 0f, lm["z"]?.Value<float>() ?? 0f);
            if (w["site"] is JObject st)
                world.site = new Vec3(st["x"]?.Value<float>() ?? 0f, 0f, st["z"]?.Value<float>() ?? 0f);
            if (w["rail"] is JObject rail)
            {
                world.railX = rail["x"]?.Value<float>() ?? 0f;
                world.railZ0 = rail["z0"]?.Value<float>() ?? 0f;
                world.railZ1 = rail["z1"]?.Value<float>() ?? 0f;
                if (rail["stations"] is JArray stArr)
                {
                    var arr = new List<float>();
                    foreach (var s in stArr) arr.Add(s.Value<float>());
                    world.railStations = arr.ToArray();
                }
            }
            if (w["waterY"] != null && w["waterY"].Type != JTokenType.Null) world.waterY = w["waterY"].Value<float>();
            if (w["curb"] != null && w["curb"].Type != JTokenType.Null) world.curb = w["curb"].Value<float>();
            return world;
        }

        private static RectData ParseRect(JToken t)
        {
            if (t is JObject r)
                return new RectData { x0 = r["x0"]?.Value<float>() ?? 0f, z0 = r["z0"]?.Value<float>() ?? 0f, x1 = r["x1"]?.Value<float>() ?? 0f, z1 = r["z1"]?.Value<float>() ?? 0f };
            return new RectData();
        }

        private static float F(JToken t, int index, float fallback = 0f)
        {
            if (t is JArray a && index < a.Count) return a[index].Value<float>();
            return fallback;
        }
        private static bool B(JToken t, int index, bool fallback = true)
        {
            if (t is JArray a && index < a.Count) return a[index].Value<bool>();
            return fallback;
        }

        private static List<MapEntity> ParseCompact(JObject root)
        {
            var columns = root["columns"] as JArray ?? throw new MapFormatException("В компактной карте нет описания колонок");
            var rows = root["entities"] as JArray ?? throw new MapFormatException("В компактной карте нет списка сущностей");
            var idx = new Dictionary<string, int>();
            for (int i = 0; i < columns.Count; i++) idx[columns[i].Value<string>()] = i;
            int C(string name) => idx.TryGetValue(name, out var i) ? i : -1;
            int iId = C("id"), iName = C("name"), iKind = C("kind"), iVisible = C("visible"), iLayer = C("layer"), iData = C("data");
            if (iId < 0 || iKind < 0 || C("px") < 0 || iData < 0) throw new MapFormatException("В компактной карте не хватает колонок");

            var list = new List<MapEntity>(rows.Count);
            var ids = new HashSet<string>();
            foreach (var row in rows)
            {
                if (!(row is JArray a) || a.Count < columns.Count) throw new MapFormatException("Строка компактной карты повреждена");
                var e = new MapEntity
                {
                    id = a[iId].Value<string>(),
                    name = iName >= 0 ? (a[iName].Value<string>() ?? "") : a[iId].Value<string>(),
                    kind = a[iKind].Value<string>(),
                    transform = new TransformData
                    {
                        position = new Vec3(F(row, C("px")), F(row, C("py")), F(row, C("pz"))),
                        rotation = new Vec3(F(row, C("rx")), F(row, C("ry")), F(row, C("rz"))),
                        scale = new Vec3(F(row, C("sx"), 1f), F(row, C("sy"), 1f), F(row, C("sz"), 1f)),
                    },
                    visible = iVisible >= 0 ? B(row, iVisible, true) : true,
                    layer = iLayer >= 0 ? (a[iLayer].Value<string>() ?? "default") : "default",
                    data = a[iData] as JObject ?? new JObject(),
                };
                if (!ids.Add(e.id)) throw new MapFormatException($"Повторяющийся id сущности: {e.id}");
                list.Add(e);
            }
            return list;
        }

        private static MapEntity ParseEntity(JObject o)
        {
            if (o == null) return null;
            var id = o["id"]?.Value<string>();
            var kind = o["kind"]?.Value<string>();
            if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(kind)) return null;
            var t = o["transform"] as JObject;
            Vec3 P(string key) => t?[key] is JObject v ? new Vec3(v["x"]?.Value<float>() ?? 0f, v["y"]?.Value<float>() ?? 0f, v["z"]?.Value<float>() ?? 0f) : new Vec3(1, 1, 1);
            var e = new MapEntity
            {
                id = id,
                name = o["name"]?.Value<string>() ?? id,
                kind = kind,
                transform = new TransformData { position = P("position"), rotation = P("rotation"), scale = P("scale") },
                visible = o["visible"]?.Value<bool?>() ?? true,
                layer = o["layer"]?.Value<string>() ?? "default",
                data = o["data"] as JObject ?? new JObject(),
            };
            return e;
        }

        /// <summary>Пишет карту в компактный JSON (как serializeMap(doc, {compact:true}) веб-версии).</summary>
        public static string SerializeCompact(MapDoc doc)
        {
            var root = new JObject
            {
                ["format"] = doc.format,
                ["version"] = doc.version,
                ["compact"] = 1,
                ["metadata"] = SerializeMetadata(doc.metadata),
                ["columns"] = new JArray("id", "name", "kind", "px", "py", "pz", "rx", "ry", "rz", "sx", "sy", "sz", "visible", "layer", "data"),
            };
            var rows = new JArray();
            foreach (var e in doc.entities)
            {
                rows.Add(new JArray(
                    e.id, e.name, e.kind,
                    R(e.transform.position.x), R(e.transform.position.y), R(e.transform.position.z),
                    R(e.transform.rotation.x), R(e.transform.rotation.y), R(e.transform.rotation.z),
                    R(e.transform.scale.x), R(e.transform.scale.y), R(e.transform.scale.z),
                    e.visible, e.layer, e.data ?? new JObject()));
            }
            root["entities"] = rows;
            if (doc.extra != null) root["extra"] = doc.extra;
            return root.ToString(Newtonsoft.Json.Formatting.None);
        }

        private static double R(float v) => Math.Round((double)v, 4);

        private static JObject SerializeMetadata(MapMetadata m)
        {
            var o = new JObject { ["name"] = m.name ?? "Карта" };
            if (!string.IsNullOrEmpty(m.author)) o["author"] = m.author;
            if (!string.IsNullOrEmpty(m.updatedAt)) o["updatedAt"] = m.updatedAt;
            if (!string.IsNullOrEmpty(m.description)) o["description"] = m.description;
            if (m.world != null)
            {
                var w = new JObject();
                if (m.world.hasGrid) w["grid"] = new JObject { ["cols"] = m.world.gridCols, ["rows"] = m.world.gridRows };
                w["bounds"] = RectJson(m.world.bounds);
                w["river"] = RectJson(m.world.river);
                w["park"] = RectJson(m.world.park);
                w["landmark"] = new JObject { ["x"] = R(m.world.landmark.x), ["z"] = R(m.world.landmark.z), ["top"] = R(m.world.landmark.y) };
                w["site"] = new JObject { ["x"] = R(m.world.site.x), ["z"] = R(m.world.site.z) };
                var rail = new JObject { ["x"] = R(m.world.railX), ["z0"] = R(m.world.railZ0), ["z1"] = R(m.world.railZ1), ["stations"] = new JArray(Array.ConvertAll(m.world.railStations ?? Array.Empty<float>(), s => (double)R(s))) };
                w["rail"] = rail;
                if (m.world.waterY.HasValue) w["waterY"] = R(m.world.waterY.Value);
                if (m.world.curb.HasValue) w["curb"] = R(m.world.curb.Value);
                o["world"] = w;
            }
            return o;
        }

        private static JObject RectJson(RectData r) => new JObject { ["x0"] = R(r.x0), ["z0"] = R(r.z0), ["x1"] = R(r.x1), ["z1"] = R(r.z1) };

        /// <summary>Разбирает maps/index.json. Нет файла или он битый — пустой список.</summary>
        public static List<MapEntry> ParseIndex(string json)
        {
            var list = new List<MapEntry>();
            try
            {
                var root = JObject.Parse(json);
                if (!(root["maps"] is JArray arr)) return list;
                foreach (var t in arr)
                {
                    if (!(t is JObject o)) continue;
                    var id = o["id"]?.Value<string>();
                    var name = o["name"]?.Value<string>();
                    var file = o["file"]?.Value<string>();
                    if (string.IsNullOrWhiteSpace(id) || string.IsNullOrWhiteSpace(name) || string.IsNullOrWhiteSpace(file)) continue;
                    if (file.Contains("/") || file.Contains("\\") || !file.EndsWith(".json")) continue;
                    list.Add(new MapEntry { id = id, name = name, file = file, description = o["description"]?.Value<string>() });
                }
            }
            catch { /* битый индекс — пустой список */ }
            return list;
        }
    }
}
