using UnityEngine;

namespace SpiderMan.Game
{
    /// <summary>
    /// Процедурная модель героя (капсулы и сферы, как в веб-версии) и простая процедурная анимация:
    /// бег/спринт — махи ногами и руками, полёт на паутине — руки вверх, прыжок — поджатые ноги.
    /// </summary>
    public class HeroRig : MonoBehaviour
    {
        public Transform legL, legR, armL, armR, torso, head;
        public LineRenderer webLine;
        public bool swinging, grounded;
        public float speed;
        public Vector3 webAnchor;
        public bool webVisible;
        private float phase;
        private Material matRed, matBlue, matDark;

        public static HeroRig Build(Transform parent, bool miles)
        {
            var root = new GameObject("HeroRig").transform;
            root.SetParent(parent, false);
            var rig = root.gameObject.AddComponent<HeroRig>();
            Color red = miles ? new Color(0.07f, 0.07f, 0.09f) : new Color(0.78f, 0.1f, 0.12f);
            Color accent = miles ? new Color(0.78f, 0.1f, 0.12f) : new Color(0.12f, 0.2f, 0.5f);
            var sh = Resources.Load<Shader>("Shaders/InstancedColor");
            rig.matRed = new Material(sh) { name = "HeroRed" }; rig.matRed.SetColor("_Color", red);
            rig.matBlue = new Material(sh) { name = "HeroBlue" }; rig.matBlue.SetColor("_Color", accent);
            rig.matDark = new Material(sh) { name = "HeroDark" }; rig.matDark.SetColor("_Color", new Color(0.08f, 0.08f, 0.1f));

            Transform Part(string name, PrimitiveType type, Material mat, Vector3 pos, Vector3 scale, Transform par)
            {
                var g = GameObject.CreatePrimitive(type);
                g.name = name;
                Destroy(g.GetComponent<Collider>());
                g.transform.SetParent(par, false);
                g.transform.localPosition = pos;
                g.transform.localScale = scale;
                g.GetComponent<MeshRenderer>().sharedMaterial = mat;
                g.GetComponent<MeshRenderer>().shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                return g.transform;
            }
            // Торс, ремень, голова.
            rig.torso = Part("Torso", PrimitiveType.Capsule, rig.matRed, new Vector3(0, 1.15f, 0), new Vector3(0.46f, 0.4f, 0.3f), root);
            Part("Belt", PrimitiveType.Cube, rig.matBlue, new Vector3(0, 0.96f, 0), new Vector3(0.46f, 0.1f, 0.31f), root);
            rig.head = Part("Head", PrimitiveType.Sphere, rig.matRed, new Vector3(0, 1.68f, 0), new Vector3(0.32f, 0.34f, 0.32f), root);
            Part("EyeL", PrimitiveType.Sphere, rig.matDark, new Vector3(-0.09f, 1.7f, 0.14f), new Vector3(0.1f, 0.05f, 0.04f), root);
            Part("EyeR", PrimitiveType.Sphere, rig.matDark, new Vector3(0.09f, 1.7f, 0.14f), new Vector3(0.1f, 0.05f, 0.04f), root);

            // Руки: пивот в плече, меш свисает вниз.
            rig.armL = new GameObject("ArmL").transform; rig.armL.SetParent(root, false); rig.armL.localPosition = new Vector3(-0.32f, 1.45f, 0);
            Part("ArmLMesh", PrimitiveType.Capsule, rig.matBlue, new Vector3(0, -0.3f, 0), new Vector3(0.16f, 0.32f, 0.16f), rig.armL);
            Part("HandL", PrimitiveType.Sphere, rig.matRed, new Vector3(0, -0.62f, 0), new Vector3(0.14f, 0.14f, 0.14f), rig.armL);
            rig.armR = new GameObject("ArmR").transform; rig.armR.SetParent(root, false); rig.armR.localPosition = new Vector3(0.32f, 1.45f, 0);
            Part("ArmRMesh", PrimitiveType.Capsule, rig.matBlue, new Vector3(0, -0.3f, 0), new Vector3(0.16f, 0.32f, 0.16f), rig.armR);
            Part("HandR", PrimitiveType.Sphere, rig.matRed, new Vector3(0, -0.62f, 0), new Vector3(0.14f, 0.14f, 0.14f), rig.armR);

            // Ноги: пивот в бедре.
            rig.legL = new GameObject("LegL").transform; rig.legL.SetParent(root, false); rig.legL.localPosition = new Vector3(-0.13f, 0.95f, 0);
            Part("LegLMesh", PrimitiveType.Capsule, rig.matBlue, new Vector3(0, -0.42f, 0), new Vector3(0.2f, 0.46f, 0.2f), rig.legL);
            Part("BootL", PrimitiveType.Cube, rig.matRed, new Vector3(0, -0.86f, 0.05f), new Vector3(0.2f, 0.14f, 0.32f), rig.legL);
            rig.legR = new GameObject("LegR").transform; rig.legR.SetParent(root, false); rig.legR.localPosition = new Vector3(0.13f, 0.95f, 0);
            Part("LegRMesh", PrimitiveType.Capsule, rig.matBlue, new Vector3(0, -0.42f, 0), new Vector3(0.2f, 0.46f, 0.2f), rig.legR);
            Part("BootR", PrimitiveType.Cube, rig.matRed, new Vector3(0, -0.86f, 0.05f), new Vector3(0.2f, 0.14f, 0.32f), rig.legR);

            // Нить паутины.
            var lr = root.gameObject.AddComponent<LineRenderer>();
            lr.positionCount = 2;
            lr.startWidth = 0.06f; lr.endWidth = 0.06f;
            lr.useWorldSpace = true;
            lr.sharedMaterial = new Material(Resources.Load<Shader>("Shaders/UnlitColor"));
            lr.sharedMaterial.SetColor("_Color", new Color(0.95f, 0.97f, 1f));
            lr.enabled = false;
            rig.webLine = lr;
            return rig;
        }

        /// <summary>Переодевает героя (T): классический красно-синий или Майлз (чёрно-красный).</summary>
        public void SetSuit(bool miles)
        {
            Color red = miles ? new Color(0.07f, 0.07f, 0.09f) : new Color(0.78f, 0.1f, 0.12f);
            Color accent = miles ? new Color(0.78f, 0.1f, 0.12f) : new Color(0.12f, 0.2f, 0.5f);
            matRed.SetColor("_Color", red);
            matBlue.SetColor("_Color", accent);
        }

        private void LateUpdate()
        {
            float sp = Mathf.Clamp01(speed / 22f);
            float k = 1f - Mathf.Exp(-12f * Time.deltaTime);
            Quaternion targetLegL, targetLegR, targetArmL, targetArmR;
            if (swinging)
            {
                targetArmL = Quaternion.Euler(-155f, 0, 18f); targetArmR = Quaternion.Euler(-155f, 0, -18f);
                targetLegL = Quaternion.Euler(28f, 0, 0); targetLegR = Quaternion.Euler(-14f, 0, 0);
            }
            else if (!grounded)
            {
                targetArmL = Quaternion.Euler(-70f, 0, 32f); targetArmR = Quaternion.Euler(-70f, 0, -32f);
                targetLegL = Quaternion.Euler(34f, 0, 0); targetLegR = Quaternion.Euler(-24f, 0, 0);
            }
            else if (speed > 0.6f)
            {
                phase += Time.deltaTime * (3.5f + speed * 0.65f);
                float s = Mathf.Sin(phase) * (22f + sp * 48f);
                targetLegL = Quaternion.Euler(s, 0, 0); targetLegR = Quaternion.Euler(-s, 0, 0);
                targetArmL = Quaternion.Euler(-s * 0.8f, 0, 0); targetArmR = Quaternion.Euler(s * 0.8f, 0, 0);
            }
            else
            {
                targetLegL = targetLegR = targetArmL = targetArmR = Quaternion.identity;
            }
            legL.localRotation = Quaternion.Slerp(legL.localRotation, targetLegL, k);
            legR.localRotation = Quaternion.Slerp(legR.localRotation, targetLegR, k);
            armL.localRotation = Quaternion.Slerp(armL.localRotation, targetArmL, k);
            armR.localRotation = Quaternion.Slerp(armR.localRotation, targetArmR, k);

            webLine.enabled = webVisible;
            if (webVisible)
            {
                webLine.SetPosition(0, transform.position + Vector3.up * 1.5f);
                webLine.SetPosition(1, webAnchor);
            }
        }
    }
}
