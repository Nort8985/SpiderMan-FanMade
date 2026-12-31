using UnityEngine;

namespace SpiderMan.Game
{
    /// <summary>
    /// Камера от третьего лица по образцу веб-версии:
    ///  - мышь (при зажатой ПКМ или захваченном курсоре): вправо — камера смотрит вправо, вверх — вверх;
    ///  - без движения мыши камера плавно доворачивается за направлением полёта/бега (autoCamera);
    ///  - колесо — зум, стены не перекрывают героя.
    /// </summary>
    public class CameraRig : MonoBehaviour
    {
        public Transform target;
        public float distance = 7.5f, height = 1.5f;
        public float yaw, pitch = 14f;
        public float minPitch = -55f, maxPitch = 75f;
        public float sensitivity = 2.6f;
        public bool autoCamera = true;
        private float lastLookTime, curDist;
        private Vector3 focus;

        private void Start()
        {
            if (target)
            {
                focus = target.position + Vector3.up * height;
                yaw = target.eulerAngles.y;
                curDist = distance;
                Apply(1f, true);
            }
        }

        private void LateUpdate()
        {
            if (!target) return;
            float dt = Time.deltaTime;
            bool look = Input.GetMouseButton(1) || Cursor.lockState == CursorLockMode.Locked;
            if (look)
            {
                float mx = Input.GetAxis("Mouse X"), my = Input.GetAxis("Mouse Y");
                if (Mathf.Abs(mx) + Mathf.Abs(my) > 0.0001f)
                {
                    yaw += mx * sensitivity;          // мышь вправо — взгляд вправо (без инверсии)
                    pitch -= my * sensitivity;        // мышь вверх — взгляд вверх
                    lastLookTime = Time.time;
                }
            }
            pitch = Mathf.Clamp(pitch, minPitch, maxPitch);
            float wheel = Input.mouseScrollDelta.y;
            if (Mathf.Abs(wheel) > 0.001f) distance = Mathf.Clamp(distance - wheel * 0.8f, 3.5f, 18f);

            // Авто-доводка: если мышь не двигали, камера смотрит за героем (как autoCamera в веб-версии).
            var hero = target.GetComponent<HeroController>();
            if (autoCamera && Time.time - lastLookTime > 1.2f)
            {
                Vector3 v = hero ? hero.velocity : Vector3.zero;
                float hs = new Vector2(v.x, v.z).magnitude;
                bool flying = hero && (hero.swinging || hero.zipping || !hero.grounded);
                if (hs > 6f && (flying || (hero && hero.grounded && hs > 8f)))
                {
                    float wantYaw = Mathf.Atan2(v.x, v.z) * Mathf.Rad2Deg;
                    float k = (flying ? 1.6f : 0.8f) * Mathf.Clamp01(hs / 22f) * Mathf.Clamp01((Time.time - lastLookTime - 1.2f) * 0.8f);
                    yaw = Mathf.LerpAngle(yaw, wantYaw, 1f - Mathf.Exp(-k * dt));
                }
                if (flying && hs > 7f)
                {
                    float wantPitch = Mathf.Clamp(v.y * 0.5f, -24f, 12f) + 10f;
                    pitch = Mathf.Lerp(pitch, wantPitch, 1f - Mathf.Exp(-0.9f * dt));
                }
                else if (hero && hero.grounded && hs > 3f)
                {
                    pitch = Mathf.Lerp(pitch, 14f, 1f - Mathf.Exp(-0.7f * dt));
                }
            }
            Apply(dt, false);
        }

        private void Apply(float dt, bool snap)
        {
            Vector3 pivot = target.position + Vector3.up * height;
            if (snap) focus = pivot;
            else
            {
                float lag = heroLag();
                float k = 1f - Mathf.Exp(-lag * dt);
                focus = Vector3.Lerp(focus, pivot, k);
                if ((focus - pivot).sqrMagnitude > 9f) focus = pivot;
            }
            Quaternion rot = Quaternion.Euler(pitch, yaw, 0);
            Vector3 dir = rot * Vector3.forward;
            Vector3 want = focus - dir * distance;
            // Стены не перекрывают героя (свой CharacterController луч не ловит).
            var cc = target.GetComponent<CharacterController>();
            bool was = cc && cc.enabled;
            if (was) cc.enabled = false;
            Vector3 from = focus;
            Vector3 to = want;
            float free = distance;
            if (Physics.Linecast(from, to, out var hit, ~0, QueryTriggerInteraction.Ignore))
                free = Mathf.Max(0.6f, Vector3.Distance(from, hit.point) - 0.2f);
            if (was) cc.enabled = true;
            curDist = snap ? free : (free < curDist ? Mathf.Lerp(curDist, free, 1f - Mathf.Exp(-30f * dt)) : Mathf.Lerp(curDist, free, 1f - Mathf.Exp(-4.5f * dt)));
            transform.position = focus - dir * curDist;
            transform.rotation = Quaternion.LookRotation(focus - transform.position, Vector3.up);
        }

        private float heroLag()
        {
            var hero = target.GetComponent<HeroController>();
            return hero && hero.Speed > 20f ? 14f : 20f;
        }
    }
}
