using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using UnityEngine;

namespace SpiderMan.Map
{
    /// <summary>
    /// Загрузка карт проекта из StreamingAssets: основная карта meridian.map.json и
    /// список карт в maps/index.json (в Unity — Assets/StreamingAssets).
    /// </summary>
    public static class MapStore
    {
        public const string MainMapFile = "meridian.map.json";
        public const string MapsIndexFile = "maps/index.json";

        public static string StreamingRoot => Application.streamingAssetsPath;
        public static string MainMapPath => Path.Combine(StreamingRoot, MainMapFile);
        public static string MapsDir => Path.Combine(StreamingRoot, "maps");

        public static string ReadText(string path)
        {
            if (!File.Exists(path)) throw new MapFormatException($"Файл не найден: {path}");
            return File.ReadAllText(path, Encoding.UTF8);
        }

        public static MapDoc LoadFile(string path) => MapFormat.Parse(ReadText(path));
        public static MapDoc LoadMain() => LoadFile(MainMapPath);

        public static string MapPath(MapEntry entry) => Path.Combine(MapsDir, entry.file);

        public static List<MapEntry> LoadIndex()
        {
            var p = Path.Combine(StreamingRoot, MapsIndexFile);
            if (!File.Exists(p)) return new List<MapEntry>();
            return MapFormat.ParseIndex(File.ReadAllText(p, Encoding.UTF8));
        }

        /// <summary>Копирует карты проекта из StreamingAssets в папку данных приложения (для записи из игры).</summary>
        public static string EnsureWritableMaps(string root)
        {
            var dst = Path.Combine(root, "maps");
            Directory.CreateDirectory(Path.Combine(dst, "maps"));
            void Copy(string rel)
            {
                var from = Path.Combine(StreamingRoot, rel);
                var to = Path.Combine(dst, rel);
                if (File.Exists(from) && !File.Exists(to)) File.Copy(from, to);
            }
            Copy(MainMapFile);
            Copy(MapsIndexFile);
            var index = LoadIndex();
            foreach (var e in index) Copy(Path.Combine("maps", e.file));
            return dst;
        }

        /// <summary>Карта по id: «meridian» — основная, иначе ищется в maps/index.json.</summary>
        public static MapDoc LoadById(string id)
        {
            if (string.IsNullOrEmpty(id) || id == "meridian") return LoadMain();
            foreach (var e in LoadIndex())
                if (e.id == id) return LoadFile(MapPath(e));
            throw new MapFormatException($"Карта «{id}» не найдена в списке карт (maps/index.json)");
        }
    }
}
