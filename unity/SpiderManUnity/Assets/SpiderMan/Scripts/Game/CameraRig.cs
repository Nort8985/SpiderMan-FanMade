using UnityEngine;

namespace SpiderMan.Game
{
    /// <summary>Камера от третьего лица: орбита мышью (ПКМ или захваченный курсор), колесо — зум, стены не перекрывают героя.</summary>
    public class CameraRig : MonoBehaviour
    {
        public Transform target;
        public float distance = 9f, height = 1.6f;
        public float yaw = 34f, pitch = 18f;
        public float minPitch = -35f, maxPitch = 70f;

        private void LateUpdate()
        {
            if (!target) return;
            if (Input.GetMouseButton(1) || Cursor.lockState == CursorLockMode.Locked)
            {
                yaw += Input.GetAxis("Mouse X") * 3f;
                pitch = Mathf.Clamp(pitch - Input.GetAxis("Mouse Y") * 2f, minPitch, maxPitch);
            }
            float wheel = Input.mouseScrollDelta.y;
            if (Mathf.Abs(wheel) > 0.001f) distance = Mathf.Clamp(distance - wheel * 0.8f, 4f, 20f);
            var rot = Quaternion.Euler(pitch, yaw, 0);
            Vector3 pivot = target.position + Vector3.up * height;
            Vector3 pos = pivot + rot * Vector3.back * distance;
            // Стены не должны перекрывать героя, но свой CharacterController луч не должен ловить.
            var cc = target.GetComponent<CharacterController>();
            bool was = cc && cc.enabled;
            if (was) cc.enabled = false;
            if (Physics.Linecast(pivot, pos, out var hit, ~0, QueryTriggerInteraction.Ignore)) pos = hit.point + hit.normal * 0.3f;
            if (was) cc.enabled = true;
            transform.position = pos;
            transform.rotation = Quaternion.LookRotation(pivot - pos, Vector3.up);
        }
    }
}
