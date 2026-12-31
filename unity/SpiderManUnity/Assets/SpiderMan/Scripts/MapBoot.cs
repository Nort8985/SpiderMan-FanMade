using UnityEngine;
using SpiderMan.Map;

namespace SpiderMan
{
    /// <summary>
    /// Точка входа этапа 0: при старте игры читает карту Меридиана из StreamingAssets,
    /// печатает сводку в лог и (в редакторе/Windows) кладёт копию карт в папку данных.
    /// На следующих этапах сюда добавится построение сцены из карты.
    /// </summary>
    public class MapBoot : MonoBehaviour
    {
        public string mapId = "meridian";

        private void Start()
        {
            try
            {
                var doc = MapStore.LoadById(mapId);
                var w = doc.metadata.world;
                Debug.Log($"[SpiderMan] карта «{doc.metadata.name}» загружена: {doc.entities.Count} сущностей, зданий {doc.Count("building")}, дорог {doc.Count("road")}" + (w != null ? $", мир {w.bounds.Width:0}×{w.bounds.Depth:0} м" : ""));
                var root = Application.isEditor ? Application.dataPath + "/../Temp/SpiderMaps" : Application.persistentDataPath;
                MapStore.EnsureWritableMaps(root);
            }
            catch (System.Exception e)
            {
                Debug.LogError("[SpiderMan] не удалось загрузить карту: " + e.Message);
            }
        }
    }
}
