using System.Collections.Generic;
using UnityEngine;

namespace SpiderMan.Map
{
    /// <summary>Как выглядит сущность карты в Unity-сцене (аналог visual.ts веб-редактора).</summary>
    public static class MapVisual
    {
        public static readonly string[] Order = { "building", "road", "block", "bridge", "roof", "patch", "prop", "sign", "entity", "perch", "spawn", "enemy", "collectible", "missionPoint" };
        public static readonly HashSet<string> Markers = new HashSet<string> { "perch", "spawn", "enemy", "collectible", "missionPoint" };
        public static readonly HashSet<string> DefaultHidden = new HashSet<string> { "block", "perch" };

        private static readonly Dictionary<string, Color> PatchColor = new Dictionary<string, Color>
        {
            { "pave", Hex("#4b5261") }, { "plaza", Hex("#6b5f78") }, { "grass", Hex("#3d6b45") }, { "path", Hex("#8a7a5e") }, { "dirt", Hex("#6b5a44") },
        };
        private static readonly Dictionary<string, Color> RoofColor = new Dictionary<string, Color>
        {
            { "core", Hex("#6d7a8a") }, { "office", Hex("#697483") }, { "living", Hex("#8a7865") }, { "old", Hex("#7a5a48") }, { "port", Hex("#756a58") },
            { "park", Hex("#66775a") }, { "plaza", Hex("#8a8272") }, { "site", Hex("#7b7b7b") }, { "river", Hex("#607080") },
        };
        private static readonly Color[] SignColors = { Hex("#ffd27a"), Hex("#ff9e6a"), Hex("#8fd3ff"), Hex("#c6a4ff"), Hex("#9be8a8") };
        private static readonly Dictionary<string, Color> PropColor = new Dictionary<string, Color>
        {
            { "tree", Hex("#3c7a4c") }, { "lamp", Hex("#d8d2a8") }, { "signal", Hex("#c86a5a") }, { "mast", Hex("#b8c0cc") }, { "billboard", Hex("#b06a9a") },
            { "busStop", Hex("#6a9ac8") }, { "tank", Hex("#8a7a6a") }, { "container", Hex("#8a5a4a") }, { "car", Hex("#9a5a5a") }, { "ac", Hex("#9aa4ae") },
            { "solar", Hex("#4a6a9a") }, { "hatch", Hex("#6a6a72") }, { "vent", Hex("#7a7e86") }, { "dish", Hex("#c8c8c8") }, { "crate", Hex("#a0805a") },
            { "dumpster", Hex("#4a7a5a") }, { "kiosk", Hex("#b08a5a") }, { "bench", Hex("#8a7a6a") }, { "planter", Hex("#6a8a5a") }, { "umbrella", Hex("#c85a5a") },
            { "hydrant", Hex("#c84a4a") }, { "bin", Hex("#5a6a7a") }, { "bollard", Hex("#8a8a92") }, { "awning", Hex("#b07a5a") },
        };
        private static readonly HashSet<string> TallProps = new HashSet<string> { "lamp", "tree", "mast", "billboard", "signal", "busStop", "container", "tank" };

        public static Color Hex(string s)
        {
            if (!string.IsNullOrEmpty(s) && ColorUtility.TryParseHtmlString(s.StartsWith("#") ? s : "#" + s, out var c)) return c;
            return new Color(0.55f, 0.56f, 0.6f, 1f);
        }

        public static Color KindColor(string kind)
        {
            switch (kind)
            {
                case "building": return Hex("#e0b25a");
                case "prop": return Hex("#7fc6a4");
                case "sign": return Hex("#ff9e6a");
                case "roof": return Hex("#c58b6b");
                case "patch": return Hex("#7f9bb8");
                case "bridge": return Hex("#9aa8c2");
                case "road": return Hex("#8f9bb0");
                case "block": return Hex("#6f86b0");
                case "perch": return Hex("#4ad2ff");
                case "spawn": return Hex("#4cd964");
                case "enemy": return Hex("#ff5a4f");
                case "collectible": return Hex("#ffcf4a");
                case "missionPoint": return Hex("#b48cff");
                default: return Hex("#b0a898");
            }
        }

        /// <summary>Позиция, поворот (Эйлер в градусах) и размер ящика сущности в сцене Unity.</summary>
        public static bool TryBox(MapEntity e, out Vector3 pos, out Vector3 euler, out Vector3 scale, out Color color)
        {
            var t = e.transform;
            pos = new Vector3(t.position.x, t.position.y, t.position.z);
            euler = new Vector3(t.rotation.x * Mathf.Rad2Deg, t.rotation.y * Mathf.Rad2Deg, t.rotation.z * Mathf.Rad2Deg);
            scale = new Vector3(t.scale.x, t.scale.y, t.scale.z);
            color = Color.white;
            switch (e.kind)
            {
                case "building":
                    color = Hex(e.Str("tint", "#b5a690"));
                    return true;
                case "entity":
                    color = Hex(e.Str("color", "#94908a"));
                    return true;
                case "road":
                    pos.y = 0.04f; euler = new Vector3(0, euler.y, 0); scale = new Vector3(t.scale.x, 0.08f, t.scale.z);
                    color = e.Bool("avenue") ? Hex("#2c3545") : Hex("#333d4d");
                    return true;
                case "block":
                    pos.y = 0.015f; euler = new Vector3(0, euler.y, 0); scale = new Vector3(t.scale.x, 0.03f, t.scale.z);
                    color = Hex("#2a3a55");
                    return true;
                case "bridge":
                    color = Hex("#5a6472");
                    return true;
                case "roof":
                    pos.y = t.position.y + 0.09f; euler = new Vector3(0, euler.y, 0); scale = new Vector3(t.scale.x, 0.18f, t.scale.z);
                    color = RoofColor.TryGetValue(e.Str("district", "living"), out var rc) ? rc : Hex("#7a7062");
                    return true;
                case "patch":
                {
                    float h = Mathf.Max(0.02f, t.scale.y);
                    pos.y = t.position.y - h / 2f; euler = new Vector3(0, euler.y, 0); scale = new Vector3(t.scale.x, h, t.scale.z);
                    color = PatchColor.TryGetValue(e.Str("kind", "pave"), out var pc) ? pc : Hex("#4b5261");
                    return true;
                }
                case "sign":
                {
                    float w = Mathf.Max(0.1f, e.Num("w", 1f)), h = Mathf.Max(0.1f, e.Num("h", 1f));
                    int id = Mathf.Abs(Mathf.RoundToInt(e.Num("textId", 0f)));
                    scale = new Vector3(w, h, 0.22f); euler = new Vector3(0, euler.y, 0);
                    color = SignColors[id % SignColors.Length];
                    return true;
                }
                case "prop":
                {
                    float k = Mathf.Max(0.05f, Mathf.Abs(t.scale.x) > 0.0001f ? Mathf.Abs(t.scale.x) : 1f);
                    string type = e.Str("type", "crate");
                    bool tall = TallProps.Contains(type);
                    float w = (tall ? 1.8f : 1.6f) * k, h = (tall ? 4.2f : 1.6f) * k;
                    pos.y = t.position.y + h / 2f; euler = new Vector3(0, euler.y, 0); scale = new Vector3(w, h, w);
                    string c = e.Str("color", "");
                    color = !string.IsNullOrEmpty(c) ? Hex(c) : (PropColor.TryGetValue(type, out var pc2) ? pc2 : Hex("#8a8f99"));
                    return true;
                }
                case "perch":
                    scale = new Vector3(2.6f * t.scale.x, 2.6f * t.scale.y, 2.6f * t.scale.z); euler = Vector3.zero; color = Hex("#4ad2ff");
                    return true;
                case "spawn":
                    scale = new Vector3(4.5f * t.scale.x, 4.5f * t.scale.y, 4.5f * t.scale.z); euler = Vector3.zero; color = Hex("#4cd964");
                    return true;
                case "enemy":
                    scale = new Vector3(3.6f * t.scale.x, 3.6f * t.scale.y, 3.6f * t.scale.z); euler = Vector3.zero; color = Hex("#ff5a4f");
                    return true;
                case "collectible":
                    scale = new Vector3(3.6f * t.scale.x, 3.6f * t.scale.y, 3.6f * t.scale.z); euler = Vector3.zero; color = Hex("#ffcf4a");
                    return true;
                case "missionPoint":
                    scale = new Vector3(4.0f * t.scale.x, 4.0f * t.scale.y, 4.0f * t.scale.z); euler = Vector3.zero; color = Hex("#b48cff");
                    return true;
                default:
                    color = Hex("#9aa2ab");
                    return true;
            }
        }
    }
}
