using System;
using System.Collections.Generic;
using System.IO;
using NUnit.Framework;
using SpiderMan.Map;

namespace SpiderMan.Tests
{
    /// <summary>Проверка парсера SpiderMap/1 на настоящих картах проекта из StreamingAssets.</summary>
    public class MapFormatTests
    {
        private static string SampleJson()
        {
            var doc = new MapDoc { metadata = new MapMetadata { name = "Тест", description = "проба" } };
            doc.metadata.world = new MapWorld
            {
                bounds = new RectData { x0 = -100, z0 = -100, x1 = 100, z1 = 100 },
                river = new RectData { x0 = 20, z0 = -100, x1 = 40, z1 = 100 },
                park = new RectData { x0 = -60, z0 = -60, x1 = -30, z1 = -30 },
                landmark = new Vec3(1, 50, 2),
                site = new Vec3(5, 0, 6),
                railX = -10, railZ0 = -100, railZ1 = 100, railStations = new[] { -50f, 50f },
                hasGrid = true, gridCols = 3, gridRows = 4,
            };
            doc.entities.Add(new MapEntity
            {
                id = "building-1", name = "Дом", kind = "building", layer = "buildings", visible = true,
                transform = new TransformData { position = new Vec3(10, 20, -5), rotation = new Vec3(0, 0.5f, 0), scale = new Vec3(12, 40, 9) },
                data = Newtonsoft.Json.Linq.JObject.Parse("{\"style\":2,\"tint\":\"#b99c78\",\"size\":{\"w\":12,\"h\":40,\"d\":9},\"baseY\":0}"),
            });
            doc.entities.Add(new MapEntity
            {
                id = "prop-1", name = "Фонарь", kind = "prop", layer = "props", visible = false,
                transform = new TransformData { position = new Vec3(1, 2, 3), rotation = new Vec3(0, 0, 0), scale = new Vec3(1, 1, 1) },
                data = Newtonsoft.Json.Linq.JObject.Parse("{\"type\":\"lamp\"}"),
            });
            return MapFormat.SerializeCompact(doc);
        }

        [Test]
        public void ParseAndSerializeRoundTrip()
        {
            var json = SampleJson();
            var doc = MapFormat.Parse(json);
            Assert.AreEqual("Тест", doc.metadata.name);
            Assert.AreEqual(2, doc.entities.Count);
            var b = doc.Find("building-1");
            Assert.IsNotNull(b);
            Assert.AreEqual("building", b.kind);
            Assert.AreEqual(10f, b.transform.position.x);
            Assert.AreEqual(40f, b.transform.scale.y);
            Assert.AreEqual("#b99c78", b.Str("tint"));
            Assert.AreEqual(2f, b.Num("style"));
            Assert.IsFalse(doc.Find("prop-1").visible);
            Assert.AreEqual("lamp", doc.Find("prop-1").Str("type"));
            Assert.AreEqual(200f, doc.metadata.world.bounds.Width);
            Assert.AreEqual(50f, doc.metadata.world.landmark.y);
            Assert.AreEqual(2, doc.metadata.world.railStations.Length);

            // Повторная запись и разбор дают тот же документ.
            var again = MapFormat.Parse(MapFormat.SerializeCompact(doc));
            Assert.AreEqual(doc.entities.Count, again.entities.Count);
            Assert.AreEqual(b.transform.position.y, again.Find("building-1").transform.position.y);
            Assert.AreEqual(doc.metadata.world.bounds.z1, again.metadata.world.bounds.z1);
        }

        [Test]
        public void BadJsonAndBadFormatGiveClearError()
        {
            Assert.Throws<MapFormatException>(() => MapFormat.Parse("не json"));
            Assert.Throws<MapFormatException>(() => MapFormat.Parse(""));
            Assert.Throws<MapFormatException>(() => MapFormat.Parse("{\"format\":\"Other/1\",\"version\":1,\"entities\":[]}"));
            Assert.Throws<MapFormatException>(() => MapFormat.Parse("{\"format\":\"SpiderMap/1\",\"version\":2,\"entities\":[]}"));
        }

        [Test]
        public void LoadsRealMeridianAndProjectList()
        {
            var doc = MapStore.LoadMain();
            Assert.AreEqual("SpiderMap/1", doc.format);
            Assert.AreEqual("Меридиан", doc.metadata.name);
            // Мир — прямоугольник: ширина и глубина считаются от x0..x1 и z0..z1.
            Assert.AreEqual(1092f, doc.metadata.world.bounds.Width);
            Assert.AreEqual(1062f, doc.metadata.world.bounds.Depth);
            Assert.Greater(doc.entities.Count, 30000, "в Меридиане должно быть 32 тысячи сущностей");
            Assert.AreEqual(1579, doc.Count("building"));
            Assert.AreEqual(24, doc.Count("road"));
            Assert.IsNotNull(doc.metadata.world);
            Assert.IsTrue(doc.metadata.world.bounds.Width > 1000);

            var index = MapStore.LoadIndex();
            Assert.IsTrue(index.Count >= 1, "в maps/index.json должна быть хотя бы одна карта проекта");
            var alt = MapStore.LoadById(index[0].id);
            Assert.AreEqual(index[0].name, alt.metadata.name);
            Assert.Greater(alt.entities.Count, 30000);

            var ids = new HashSet<string>();
            foreach (var e in doc.entities) Assert.IsTrue(ids.Add(e.id), "повтор id: " + e.id);
        }
    }
}
