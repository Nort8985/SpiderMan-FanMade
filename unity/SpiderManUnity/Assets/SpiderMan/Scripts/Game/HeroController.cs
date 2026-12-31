using System.Collections.Generic;
using UnityEngine;

namespace SpiderMan.Game
{
    /// <summary>
    /// Управление героем: CharacterController, бег/спринт/прыжок, полёт на паутине
    /// (маятник: точка крепления — ближайшая точка рывка или точка над героем),
    /// приземление на крыши и улицы (у всех объектов CityObjects есть BoxCollider).
    /// </summary>
    public class HeroController : MonoBehaviour
    {
        public float walk = 10f, run = 20f, sprint = 30f, jump = 13f, gravity = 28f;
        public float webRecharge = 0.35f;
        public Transform cam;
        public HeroRig rig;
        public Vector3[] perches = new Vector3[0];
        public Vector3 spawnPos;
        public Vector3 velocity;
        public bool grounded, swinging;
        public Vector3 anchor;
        public float ropeLen, web = 1f;
        public float Speed => new Vector2(velocity.x, velocity.z).magnitude;
        private CharacterController cc;
        private float yaw;

        public void Init(Vector3 spawn)
        {
            spawnPos = spawn;
            cc = gameObject.AddComponent<CharacterController>();
            cc.height = 1.8f; cc.radius = 0.4f; cc.center = new Vector3(0, 0.9f, 0);
            cc.stepOffset = 0.4f; cc.slopeLimit = 50f; cc.skinWidth = 0.05f;
            transform.position = spawn;
            rig = HeroRig.Build(transform, PlayerPrefs.GetInt("sp_suit", 0) == 1);
        }

        public void ToggleSuit()
        {
            int s = PlayerPrefs.GetInt("sp_suit", 0) == 1 ? 0 : 1;
            PlayerPrefs.SetInt("sp_suit", s);
            if (rig) rig.SetSuit(s == 1);
        }

        public void Respawn()
        {
            cc.enabled = false;
            transform.position = spawnPos;
            cc.enabled = true;
            velocity = Vector3.zero; swinging = false; web = 1f;
        }

        private void Update()
        {
            if (!cc) return;
            float dt = Time.deltaTime;
            grounded = cc.isGrounded;
            Vector3 fwd = cam ? cam.forward : Vector3.forward; fwd.y = 0; if (fwd.sqrMagnitude < 1e-4f) fwd = Vector3.forward; fwd.Normalize();
            Vector3 right = cam ? cam.right : Vector3.right; right.y = 0; right.Normalize();
            Vector3 input = new Vector3(Input.GetAxisRaw("Horizontal"), 0, Input.GetAxisRaw("Vertical"));
            Vector3 move = fwd * input.z + right * input.x;
            if (move.sqrMagnitude > 1f) move.Normalize();
            bool wantWeb = (Input.GetKey(KeyCode.Space) || Input.GetMouseButton(0)) && web > 0.02f;

            if (swinging)
            {
                if (!wantWeb || grounded)
                {
                    swinging = false;
                    velocity += Vector3.up * 2.5f; // подброс при отпускании
                }
                else
                {
                    SwingStep(dt, move);
                    UpdateRig();
                    return;
                }
            }
            else if (wantWeb && !grounded && !groundedRecently)
            {
                if (TryAttach(move, fwd))
                {
                    SwingStep(dt, move);
                    UpdateRig();
                    return;
                }
            }

            float speed = Input.GetKey(KeyCode.LeftShift) ? sprint : (Input.GetKey(KeyCode.LeftControl) ? walk : run);
            Vector3 horiz = move * speed;
            if (grounded)
            {
                velocity.x = horiz.x; velocity.z = horiz.z;
                if (velocity.y < 0) velocity.y = -2f;
                if (Input.GetKeyDown(KeyCode.Space)) velocity.y = jump;
                web = Mathf.Min(1f, web + dt * webRecharge);
            }
            else
            {
                velocity.x = Mathf.MoveTowards(velocity.x, horiz.x, 12f * dt);
                velocity.z = Mathf.MoveTowards(velocity.z, horiz.z, 12f * dt);
            }
            velocity.y -= gravity * dt;
            if (velocity.magnitude > 90f) velocity = velocity.normalized * 90f;
            cc.Move(velocity * dt);
            grounded = cc.isGrounded;
            if (grounded && velocity.y < 0) velocity.y = 0;

            FaceVelocity(dt);
            if (transform.position.y < -8f) Respawn();
            UpdateRig();
        }

        private bool groundedRecently;

        private bool TryAttach(Vector3 move, Vector3 fwd)
        {
            Vector3 pos = transform.position + Vector3.up * 1.2f;
            Vector3 dir = (move.sqrMagnitude > 0.01f ? move.normalized : fwd);
            Vector3 best = Vector3.zero;
            float bestScore = float.MaxValue;
            bool found = false;
            for (int i = 0; i < perches.Length; i++)
            {
                Vector3 d = perches[i] - pos;
                float h = d.y;
                if (h < 4f || h > 55f) continue;
                float flat = new Vector2(d.x, d.z).magnitude;
                if (flat > 70f) continue;
                float ahead = Vector3.Dot(new Vector3(d.x, 0, d.z).normalized, dir);
                if (ahead < 0.15f) continue;
                float score = flat * 0.6f - ahead * 10f + Mathf.Abs(h - 28f) * 0.4f;
                if (score < bestScore) { bestScore = score; best = perches[i]; found = true; }
            }
            if (!found)
            {
                // Нет подходящей точки рывка рядом — цепляемся за воздух над героем впереди.
                best = pos + Vector3.up * 28f + dir * 14f;
            }
            anchor = best;
            ropeLen = Mathf.Clamp(Vector3.Distance(pos, anchor), 10f, 70f);
            swinging = true;
            groundedRecently = true;
            return true;
        }

        private void SwingStep(float dt, Vector3 move)
        {
            Vector3 toA = anchor - transform.position;
            float dist = Mathf.Max(toA.magnitude, 0.001f);
            Vector3 n = toA / dist;
            velocity += Vector3.down * (gravity * 0.95f) * dt;
            if (move.sqrMagnitude > 0.01f) velocity += move * 10f * dt; // раскачка
            float radial = Vector3.Dot(velocity, n);
            if (radial < 0) velocity -= n * radial; // нить не даёт лететь к точке крепления
            if (velocity.magnitude > 75f) velocity = velocity.normalized * 75f;
            cc.Move(velocity * dt);
            toA = anchor - transform.position; dist = toA.magnitude;
            if (dist > ropeLen)
            {
                Vector3 nn = toA / Mathf.Max(dist, 0.001f);
                cc.Move(nn * (dist - ropeLen));
                float rv = Vector3.Dot(velocity, nn);
                if (rv < 0) velocity -= nn * rv;
            }
            web = Mathf.Max(0f, web - dt * 0.035f);
            FaceVelocity(dt);
        }

        private void FaceVelocity(float dt)
        {
            Vector3 face = new Vector3(velocity.x, 0, velocity.z);
            if (face.sqrMagnitude > 0.5f) yaw = Mathf.Atan2(face.x, face.z) * Mathf.Rad2Deg;
            transform.rotation = Quaternion.Slerp(transform.rotation, Quaternion.Euler(0, yaw, 0), dt * 10f);
        }

        private void UpdateRig()
        {
            if (!rig) return;
            rig.speed = Speed; rig.grounded = grounded; rig.swinging = swinging;
            rig.webVisible = swinging; rig.webAnchor = anchor;
        }
    }
}
