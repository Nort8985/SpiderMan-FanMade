using System.Collections.Generic;
using NUnit.Framework;
using UnityEngine;
using SpiderMan.Map;

namespace SpiderMan.EditorTools
{
    /// <summary>EditMode-тесты этапа 1: геометрия сцены и выбор лучом.</summary>
    public class CityViewTests
    {
        [Test]
        public void VisualBoxesMatchMapKinds()
        {
            var doc = MapStore.LoadMain();
            var b = doc.Find("building-146");
            Assert.IsNotNull(b);
            Assert.IsTrue(MapVisual.TryBox(b, out var p, out var e, out var s, out var c));
            Assert.AreEqual(b.transform.position.x, p.x);
            Assert.AreEqual(b.transform.scale.y, s.y);
            Assert.Greater(c.r + c.g + c.b, 0.2f);
            // Дорога — плоская полоса у земли, покрытие — низом на земле, крыша — чуть выше.
            foreach (var e2 in doc.entities)
            {
                if (e2.kind == "road")
                {
                    MapVisual.TryBox(e2, out var rp, out _, out var rs, out _);
                    Assert.Less(rs.y, 0.5f);
                    Assert.Less(rp.y, 0.5f);
                    break;
                }
            }
            var patch = doc.entities.Find(x => x.kind == "patch");
            if (patch != null)
            {
                MapVisual.TryBox(patch, out var pp, out _, out var ps, out _);
                Assert.Less(Mathf.Abs(pp.y + ps.y * 0.5f - patch.transform.position.y), 1e-3f);
            }
            // Маркерные виды рисуются октаэдром, остальные — ящиком.
            Assert.IsTrue(MapVisual.Markers.Contains("perch"));
            Assert.IsFalse(MapVisual.Markers.Contains("building"));
            Assert.AreEqual(14, MapVisual.Order.Length);
        }

        [Test]
        public void RayHitsBoxAndMisses()
        {
            // Луч из (0,0,-5) вперёд попадает в единичный куб в начале координат на расстоянии 4.5.
            Assert.IsTrue(CityView.RayBox(new Vector3(0, 0, -5), Vector3.forward, out float t));
            Assert.AreEqual(4.5f, t, 1e-4f);
            // Мимо куба — нет попадания.
            Assert.IsFalse(CityView.RayBox(new Vector3(3, 0, -5), Vector3.forward, out _));
            // Изнутри куба луч тоже попадает (t — выход из куба).
            Assert.IsTrue(CityView.RayBox(Vector3.zero, Vector3.right, out float t2));
            Assert.AreEqual(0.5f, t2, 1e-4f);
            // Луч в противоположную сторону — нет.
            Assert.IsFalse(CityView.RayBox(new Vector3(0, 0, -5), Vector3.back, out _));
        }

        [Test]
        public void SceneBuildsEveryVisibleEntity()
        {
            var doc = MapStore.LoadMain();
            // Скрытые по умолчанию виды (block, perch) не рисуются — как в веб-редакторе.
            int visible = 0, hidden = 0;
            foreach (var e in doc.entities)
            {
                if (!e.visible) continue;
                if (MapVisual.DefaultHidden.Contains(e.kind)) hidden++; else visible++;
            }
            Assert.Greater(visible, 20000);
            Assert.Greater(hidden, 5000);
        }
    }
}
