using UnityEngine;

namespace SpiderMan.Game
{
    /// <summary>
    /// Процедурная модель героя (капсулы/сферы, как в веб-версии) и процедурная анимация:
    /// бег/спринт — махи ногами и руками, полёт на паутине — рука тянется к точке крепления,
    /// ноги назад, рывок (Q) — обе руки вперёд, прыжок — поджатые ноги.
    /// </summary>
    public class HeroRig : MonoBehaviour
    {
        public Transform legL, legR, armL, armR, torso, head, root;
        public LineRenderer webLine;
        public bool swinging, grounded, zipping;
        public float speed;
        public Vector3 anchor;
        public int webHand = 1; // 0 — левая, 1 — правая
        private float phase, lean;
        private Material matRed, matBlue, matDark;
        private Color redClassic = new Color(0.80f, 0.10f, 0.12f), blueClassic = new Color(0.10f, 0.18f, 0.46f);
        private Color redMiles = new Color(0.08f, 0.08f, 0.10f), blueMiles = new Color(0.80f, 0.10f, 0.12f);

        public static HeroRig Build(Transform parent, bool miles)
        {
            var rootT = new GameObject("HeroRig").transform;
            rootT.SetParent(parent, false);
            var rig = rootT.gameObject.AddComponent<HeroRig>();
            rig.root = rootT;
            var sh = Resources.Load<Shader>("Shaders/InstancedColor");
            rig.matRed = new Material(sh) { name = "HeroRed" };
            rig.matBlue = new Material(sh) { name = "HeroBlue" };
            rig.matDark = new Material(sh) { name = "HeroDark" }; rig.matDark.SetColor("_Color", new Color(0.05f, 0.05f, 0.07f));

            Transform Part(string name, PrimitiveType type, Material mat, Vector3 pos, Vector3 scale, Transform par, Vector3? euler = null)
            {
                var g = GameObject.CreatePrimitive(type);
                g.name = name;
                Destroy(g.GetComponent<Collider>());
                g.transform.SetParent(par, false);
                g.transform.localPosition = pos;
                g.transform.localScale = scale;
                if (euler.HasValue) g.transform.localRotation = Quaternion.Euler(euler.Value);
                var mr = g.GetComponent<MeshRenderer>();
                mr.sharedMaterial = mat;
                mr.shadowCastingMode = UnityEngine.Rendering.ShadowCastingMode.Off;
                return g.transform;
            }

            // Торс: грудь шире пояса, ремень, шея.
            rig.torso = Part("Torso", PrimitiveType.Capsule, rig.matRed, new Vector3(0, 1.2f, 0), new Vector3(0.44f, 0.42f, 0.28f), rootT);
            Part("Belt", PrimitiveType.Cube, rig.matBlue, new Vector3(0, 0.97f, 0), new Vector3(0.44f, 0.09f, 0.3f), rootT);
            Part("Neck", PrimitiveType.Cylinder, rig.matRed, new Vector3(0, 1.53f, 0), new Vector3(0.12f, 0.06f, 0.12f), rootT);
            // Голова и глаза-маска.
            rig.head = Part("Head", PrimitiveType.Sphere, rig.matRed, new Vector3(0, 1.7f, 0.01f), new Vector3(0.3f, 0.33f, 0.3f), rootT);
            Part("EyeL", PrimitiveType.Sphere, rig.matDark, new Vector3(-0.075f, 1.72f, 0.125f), new Vector3(0.105f, 0.05f, 0.03f), rootT, new Vector3(0, 0, 22));
            Part("EyeR", PrimitiveType.Sphere, rig.matDark, new Vector3(0.075f, 1.72f, 0.125f), new Vector3(0.105f, 0.05f, 0.03f), rootT, new Vector3(0, 0, -22));

            // Руки: пивот в плече, меш свисает вниз по -Y.
            Transform Arm(string name, float side)
            {
                var arm = new GameObject(name).transform;
                arm.SetParent(rootT, false);
                arm.localPosition = new Vector3(side * 0.29f, 1.44f, 0);
                Part(name + "Shoulder", PrimitiveType.Sphere, rig.matRed, Vector3.zero, new Vector3(0.2f, 0.2f, 0.2f), arm);
                Part(name + "Mesh", PrimitiveType.Capsule, rig.matBlue, new Vector3(0, -0.3f, 0), new Vector3(0.15f, 0.3f, 0.15f), arm);
                Part(name + "Hand", PrimitiveType.Sphere, rig.matRed, new Vector3(0, -0.6f, 0), new Vector3(0.15f, 0.15f, 0.15f), arm);
                return arm;
            }
            rig.armL = Arm("ArmL", -1f);
            rig.armR = Arm("ArmR", 1f);

            // Ноги: пивот в бедре.
            Transform Leg(string name, float side)
            {
                var leg = new GameObject(name).transform;
                leg.SetParent(rootT, false);
                leg.localPosition = new Vector3(side * 0.12f, 0.96f, 0);
                Part(name + "Mesh", PrimitiveType.Capsule, rig.matBlue, new Vector3(0, -0.42f, 0), new Vector3(0.19f, 0.44f, 0.19f), leg);
                Part(name + "Boot", PrimitiveType.Cube, rig.matRed, new Vector3(0, -0.86f, 0.05f), new Vector3(0.2f, 0.13f, 0.32f), leg);
                return leg;
            }
            rig.legL = Leg("LegL", -1f);
            rig.legR = Leg("LegR", 1f);

            // Нить паутины.
            var lr = rootT.gameObject.AddComponent<LineRenderer>();
            lr.positionCount = 2;
            lr.startWidth = 0.05f; lr.endWidth = 0.05f;
            lr.useWorldSpace = true;
            lr.sharedMaterial = new Material(Resources.Load<Shader>("Shaders/UnlitColor"));
            lr.sharedMaterial.SetColor("_Color", new Color(0.95f, 0.97f, 1f));
            lr.enabled = false;
            rig.webLine = lr;
            rig.SetSuit(miles);
            return rig;
        }

        /// <summary>Переодевает героя (T): классический красно-синий или Майлз (чёрно-красный).</summary>
        public void SetSuit(bool miles)
        {
            matRed.SetColor("_Color", miles ? redMiles : redClassic);
            matBlue.SetColor("_Color", miles ? blueMiles : blueClassic);
        }

        private static Quaternion PointDown(Vector3 dir) => Quaternion.FromToRotation(Vector3.down, dir.normalized);

        private void LateUpdate()
        {
            if (!root) return;
            float dt = Time.deltaTime;
            float k = 1f - Mathf.Exp(-14f * dt);
            float sp = Mathf.Clamp01(speed / 30f);
            Quaternion targetLegL, targetLegR, targetArmL, targetArmR;
            float targetLean = 0f;

            if (swinging)
            {
                // Рука, которой держимся, тянется к точке крепления; вторая — балансирует.
                Vector3 toAnchor = anchor - (root.position + Vector3.up * 1.45f);
                Vector3 local = root.InverseTransformDirection(toAnchor.normalized);
                Quaternion hold = PointDown(local);
                Quaternion free = Quaternion.Euler(-40f, 0, webHand == 1 ? 35f : -35f);
                targetArmL = webHand == 0 ? hold : free;
                targetArmR = webHand == 1 ? hold : free;
                targetLegL = Quaternion.Euler(34f + Mathf.Sin(Time.time * 2.2f) * 8f, 0, 0);
                targetLegR = Quaternion.Euler(12f + Mathf.Sin(Time.time * 2.2f + 1f) * 10f, 0, 0);
                targetLean = -18f - sp * 16f;
            }
            else if (zipping)
            {
                targetArmL = Quaternion.Euler(-165f, 0, 12f); targetArmR = Quaternion.Euler(-165f, 0, -12f);
                targetLegL = Quaternion.Euler(22f, 0, 0); targetLegR = Quaternion.Euler(-12f, 0, 0);
                targetLean = -24f;
            }
            else if (!grounded)
            {
                float up = Mathf.Clamp(speed * 0.02f, 0f, 1f);
                targetArmL = Quaternion.Euler(-60f - 60f * up, 0, 42f); targetArmR = Quaternion.Euler(-60f - 60f * up, 0, -42f);
                targetLegL = Quaternion.Euler(28f, 0, 0); targetLegR = Quaternion.Euler(-22f, 0, 0);
                targetLean = -6f - sp * 22f;
            }
            else if (speed > 0.6f)
            {
                phase += dt * (4.2f + speed * 0.55f);
                float amp = 20f + sp * 46f;
                float s = Mathf.Sin(phase) * amp;
                targetLegL = Quaternion.Euler(s, 0, 0); targetLegR = Quaternion.Euler(-s, 0, 0);
                targetArmL = Quaternion.Euler(-s * 0.85f, 0, 6f); targetArmR = Quaternion.Euler(s * 0.85f, 0, -6f);
                targetLean = -6f - sp * 26f;
            }
            else
            {
                float b = Mathf.Sin(Time.time * 1.6f) * 2f;
                targetLegL = targetLegR = Quaternion.identity;
                targetArmL = Quaternion.Euler(b, 0, 5f); targetArmR = Quaternion.Euler(-b, 0, -5f);
                targetLean = 0f;
            }
            legL.localRotation = Quaternion.Slerp(legL.localRotation, targetLegL, k);
            legR.localRotation = Quaternion.Slerp(legR.localRotation, targetLegR, k);
            armL.localRotation = Quaternion.Slerp(armL.localRotation, targetArmL, k);
            armR.localRotation = Quaternion.Slerp(armR.localRotation, targetArmR, k);
            lean = Mathf.Lerp(lean, targetLean, k);
            // Наклон корпуса вперёд по ходу движения.
            root.localRotation = Quaternion.Euler(lean, 0, 0);

            webLine.enabled = swinging;
            if (swinging)
            {
                Transform hand = webHand == 1 ? armR : armL;
                webLine.SetPosition(0, hand.position);
                webLine.SetPosition(1, anchor);
            }
        }
    }
}
