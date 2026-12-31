using UnityEngine;

namespace SpiderMan.Map
{
    /// <summary>
    /// Метка объекта карты на GameObject в сцене Unity: по ней работают выбор кликом,
    /// инспектор и обратное сохранение сцены в SpiderMap/1.
    /// </summary>
    public class MapEntityInfo : MonoBehaviour
    {
        public string id;
        public string kind;
        public string layerName;
        public string entityName;
    }
}
