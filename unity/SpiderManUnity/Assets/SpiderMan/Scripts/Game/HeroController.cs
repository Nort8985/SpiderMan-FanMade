using System.Collections.Generic;
using UnityEngine;

namespace SpiderMan.Game
{
    /// <summary>
    /// Управление героем по образцу веб-версии:
    ///  - WASD — бег (вперёд — туда, куда смотрит камера), Shift — спринт, Ctrl — шаг;
    ///  - Пробел — прыжок, в воздухе ещё раз — двойной прыжок; в полёте на паутине — отпустить с подбросом;
    ///  - ПКМ / X / Z (удерживать) — паутина: с земли прыжок и выстрел нитью, в воздухе — маятник
    ///    (физика упругого каната, как Rope.solve в веб-версии), у верхней дуги нить сама перецепляется;
    ///  - Q — рывок к точке (zip) или подмотка нити во время полёта;
    ///  - ЛКМ / E — удар, C — уклонение (рывок в сторону), T — костюм, R — на спавн.
    /// </summary>
    public class HeroController : MonoBehaviour
    {
        public float walk = 6.8f, run = 12.8f, sprint = 19f, jump = 10.8f, gravity = 23f;
        public Transform cam;
        public HeroRig rig;
        public Vector3[] perches = new Vector3[0];
        public Vector3 spawnPos;
        public Vector3 velocity;
        public bool grounded, swinging, zipping;
        public Vector3 anchor;
        public float ropeLen, web = 1f, ropeReel;
        public float Speed => velocity.magnitude;
        public float Web => web;
        public float jumpCooldown;
        private CharacterController cc;
        private float yaw, webDelay, lastAttach, ropeTension, invuln, dodgeT;
        private int hand, jumps = 1;
        private float ropeFreq = 2.9f;

        public void Init(Vector3 spawn)
        {
            spawnPos = spawn;
            cc = gameObject.AddComponent<CharacterController>();
            cc.height = 1.8f; cc.radius = 0.38f; cc.center = new Vector3(0, 0.9f, 0);
            cc.stepOffset = 0.45f; cc.slopeLimit = 55f; cc.skinWidth = 0.04f;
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
            velocity = Vector3.zero; swinging = false; zipping = false; web = 1f; ropeReel = 0f; jumps = 1;
        }

        private void Update()
        {
            if (!cc) return;
            float dt = Time.deltaTime;
            webDelay -= dt; invuln -= dt; dodgeT -= dt; jumpCooldown -= dt;

            Vector3 flatF = cam ? cam.forward : Vector3.forward; flatF.y = 0;
            if (flatF.sqrMagnitude < 1e-4f) flatF = Vector3.forward; flatF.Normalize();
            Vector3 flatR = new Vector3(flatF.z, 0, -flatF.x); // вправо от взгляда (Unity: +X при взгляде в +Z)
            Vector3 input = new Vector3(Input.GetAxisRaw("Horizontal"), 0, Input.GetAxisRaw("Vertical"));
            Vector3 wish = flatF * input.z + flatR * input.x; // W — вперёд по взгляду, D — вправо
            float wishMag = Mathf.Clamp01(wish.magnitude);
            if (wishMag > 0.01f) wish /= wish.magnitude;

            bool webHeld = Input.GetMouseButton(1) || Input.GetKey(KeyCode.X) || Input.GetKey(KeyCode.Z);
            bool webPressed = Input.GetMouseButtonDown(1) || Input.GetKeyDown(KeyCode.X) || Input.GetKeyDown(KeyCode.Z);
            bool jumpPressed = Input.GetKeyDown(KeyCode.Space);
            bool zipPressed = Input.GetKeyDown(KeyCode.Q);
            bool sprintHeld = Input.GetKey(KeyCode.LeftShift);

            // ── Полёт на паутине (маятник) ──
            if (swinging)
            {
                if (!webHeld || grounded) { ReleaseSwing(false); }
                else if (jumpPressed) { ReleaseSwing(true); jumpPressed = false; }
                else
                {
                    SwingStep(dt, wish, wishMag, Input.GetKey(KeyCode.Q));
                    UpdateRig();
                    return;
                }
            }
            // ── Рывок к точке (zip) ──
            if (zipping)
            {
                Vector3 to = anchor - (transform.position + Vector3.up * 1.1f);
                float dist = to.magnitude;
                if (dist < 3f || jumpPressed || grounded) { zipping = false; velocity *= 0.5f; jumpPressed = false; }
                else
                {
                    velocity = Vector3.MoveTowards(velocity, to.normalized * 46f, 140f * dt);
                    cc.Move(velocity * dt);
                    FaceDir(dt, to);
                    UpdateRig();
                    return;
                }
            }

            grounded = cc.isGrounded;
            if (grounded)
            {
                jumps = 1;
                // С земли: ПКМ/X/Z — прыжок и сразу выстрел нитью (как в веб-версии), Пробел — просто прыжок.
                if (webPressed && webDelay <= 0f)
                {
                    velocity.y = jump * 1.15f;
                    grounded = false;
                    webDelay = 0.08f;
                    cc.Move(velocity * dt);
                    UpdateRig();
                    return;
                }
                if (jumpPressed && jumpCooldown <= 0f)
                {
                    velocity.y = sprintHeld ? 13f : jump;
                    grounded = false;
                    jumpCooldown = 0.15f;
                    webDelay = Mathf.Max(webDelay, 0.02f);
                }
            }
            else
            {
                // В воздухе: двойной прыжок и попытка прикрепить нить.
                if (jumpPressed && jumps > 0 && jumpCooldown <= 0f)
                {
                    jumps--;
                    velocity.y = Mathf.Max(velocity.y * 0.35f, 0f) + 10.2f;
                    jumpCooldown = 0.2f;
                }
                if (zipPressed && webDelay <= 0f && TryAttach(wish, wishMag, flatF, true)) { UpdateRig(); return; }
                if ((webPressed || (webHeld && webDelay <= 0f && Time.time - lastAttach > 0.35f)) && TryAttach(wish, wishMag, flatF, false))
                {
                    UpdateRig();
                    return;
                }
            }

            // ── Бег ──
            float speed = Input.GetKey(KeyCode.LeftControl) ? walk : (sprintHeld ? sprint : run);
            Vector3 horiz = wish * speed;
            if (grounded)
            {
                velocity.x = Mathf.MoveTowards(velocity.x, horiz.x, 90f * dt);
                velocity.z = Mathf.MoveTowards(velocity.z, horiz.z, 90f * dt);
                if (velocity.y < 0) velocity.y = -2f;
                web = Mathf.Min(1f, web + dt * 0.35f);
            }
            else
            {
                // В воздухе инерция сохраняется: можно подруливать, но скорость не сбрасывается.
                float accel = 16f * dt;
                velocity.x = Mathf.MoveTowards(velocity.x, horiz.x, accel);
                velocity.z = Mathf.MoveTowards(velocity.z, horiz.z, accel);
            }
            // Уклонение (C): короткий рывок в сторону ввода.
            if (Input.GetKeyDown(KeyCode.C) && dodgeT <= 0f && wishMag > 0.1f)
            {
                velocity += wish * 16f;
                dodgeT = 0.5f;
                invuln = 0.4f;
            }
            velocity.y -= gravity * dt;
            if (velocity.y < -56f) velocity.y = -56f;
            cc.Move(velocity * dt);
            grounded = cc.isGrounded;
            if (grounded && velocity.y < 0) velocity.y = 0;

            FaceDir(dt, new Vector3(velocity.x, 0, velocity.z));
            if (transform.position.y < -8f) Respawn();
            UpdateRig();
        }

        private void ReleaseSwing(bool boost)
        {
            if (swinging) Debug.Log($"[SpiderMan] отпустил нить (boost={boost}): pos {transform.position}, vel {velocity}");
            swinging = false;
            ropeReel = 0f;
            if (boost)
            {
                // Пробел в полёте — отпустить с подбросом (как letGo(good, jump=true) в веб-версии).
                Vector3 h = new Vector3(velocity.x, 0, velocity.z);
                float hs = h.magnitude;
                velocity.y += 7.5f;
                // Как addBoost в веб-версии: +7.5 вверх и +1.5 вдоль текущей скорости.
                if (velocity.sqrMagnitude > 1f) velocity += velocity.normalized * 1.5f;
            }
            else
            {
                // Отпустил на взлёте — плавная прибавка вместо рывка.
                Vector3 h = new Vector3(velocity.x, 0, velocity.z);
                float hs = h.magnitude;
                if (hs > 1f && velocity.y > 2f) velocity += h / hs * 3.2f + Vector3.up * 3.4f;
            }
        }

        /// <summary>
        /// Ищет точку крепления: точки рывка (perch) впереди и выше в пределах 95 м,
        /// иначе — луч по геометрии вверх-вперёд (стена/крыша).
        /// </summary>
        private bool TryAttach(Vector3 wish, float wishMag, Vector3 flatF, bool zip)
        {
            Vector3 pos = transform.position + Vector3.up * 1.2f;
            Vector3 head = flatF;
            if (wishMag > 0.3f) head += wish * 1.4f;
            float hs = new Vector2(velocity.x, velocity.z).magnitude;
            if (hs > 6f) head += new Vector3(velocity.x, 0, velocity.z) / hs * Mathf.Min(1.1f, hs / 22f);
            head.y = 0f;
            if (head.sqrMagnitude < 0.01f) head = flatF;
            head.Normalize();

            Vector3 best = Vector3.zero;
            float bestScore = float.MinValue;
            bool found = false;
            for (int i = 0; i < perches.Length; i++)
            {
                Vector3 d = perches[i] - pos;
                float L = d.magnitude;
                if (L < 7f || L > 95f) continue;
                float h = d.y;
                if (h < 4.5f) continue;
                Vector3 flat = new Vector3(d.x, 0, d.z);
                float fl = flat.magnitude;
                if (fl < 0.01f) continue;
                float ahead = Vector3.Dot(flat / fl, head);
                if (ahead < -0.1f) continue;
                // Оценка как AnchorFinder.swing: ближе к идеальной длине, выше и по курсу — лучше.
                float s = 1.1f * (1f - Mathf.Min(1.4f, Mathf.Abs(L - 42f) / 42f));
                s += 1.0f * ahead;
                s -= Mathf.Clamp((L - h + 2.5f) / 60f, 0f, 0.4f);
                if (s > bestScore) { bestScore = s; best = perches[i]; found = true; }
            }
            if (!found)
            {
                // Геометрия: луч вверх-вперёд — стена или крыша.
                Vector3 dir = (head * 0.55f + Vector3.up * 0.85f).normalized;
                bool was = cc.enabled; cc.enabled = false;
                bool hit = Physics.Raycast(pos, dir, out var h2, 70f);
                cc.enabled = was;
                if (hit && h2.point.y - pos.y > 4.5f) { best = h2.point; found = true; }
            }
            if (!found) { webDelay = 0.06f; return false; }

            anchor = best;
            if (zip)
            {
                // Q — рывок к точке (zip), без маятника.
                zipping = true; webDelay = 0.2f;
                velocity = (anchor - (transform.position + Vector3.up * 1.1f)).normalized * 42f;
                return true;
            }
            Vector3 toA = anchor - (transform.position + Vector3.up * 1.2f);
            ropeLen = Mathf.Clamp(toA.magnitude, 8f, 90f);
            ropeReel = 0f;
            swinging = true;
            Debug.Log($"[SpiderMan] нить: anchor {anchor}, len {ropeLen:0.0}, pos {transform.position}, vel {velocity}");
            lastAttach = Time.time;
            webDelay = 0.25f;
            hand = 1 - hand;
            return true;
        }

        /// <summary>Один шаг маятника: гравитация, упругий канат (Rope.solve), раскачка по касательной, подмотка Q.</summary>
        private void SwingStep(float dt, Vector3 wish, float wishMag, bool pull)
        {
            Vector3 pos = transform.position + Vector3.up * 1.2f;
            Vector3 v = velocity;
            v.y -= gravity * dt;
            float hs = new Vector2(v.x, v.z).magnitude;
            Vector3 heading = hs > 2f ? new Vector3(v.x / hs, 0, v.z / hs) : wish;

            if (wishMag > 0.1f)
            {
                Vector3 n0 = (anchor - pos).normalized;
                Vector3 tang = v - n0 * Vector3.Dot(v, n0);
                float vt = tang.magnitude;
                if (vt > 1f)
                {
                    tang /= vt;
                    float fwd = Vector3.Dot(wish, heading);
                    float speed = v.magnitude;
                    float pump = fwd > 0f ? 12.5f * fwd * Mathf.Max(0f, 1f - speed / 47f) : 9f * fwd;
                    v += tang * (pump * wishMag * dt);
                }
                else v += wish * (8f * dt);
                // Поворот скорости вокруг вертикали в сторону ввода.
                float cr = v.z * wish.x - v.x * wish.z;
                float a = Mathf.Clamp(hs > 0.5f ? cr / hs : 0f, -1f, 1f) * 1.5f * wishMag * dt;
                float c = Mathf.Cos(a), s = Mathf.Sin(a), vx = v.x, vz = v.z;
                v.x = vx * c + vz * s;
                v.z = -vx * s + vz * c;
            }

            // Подмотка нити по Q.
            ropeReel = Mathf.MoveTowards(ropeReel, pull ? 24f : 0f, (pull ? 60f : 90f) * dt);
            if (ropeReel > 0f) ropeLen = Mathf.Max(3f, ropeLen - ropeReel * dt);

            // Упругий канат: одностороннее ограничение длины (Rope.solve из веб-версии).
            Vector3 to = anchor - pos;
            float L = to.magnitude;
            float stretch = L - ropeLen;
            if (stretch > 0f && L > 0.01f)
            {
                if (stretch > 1.6f) { ropeLen = L - 1.6f; stretch = 1.6f; }
                Vector3 n = to / L;
                float vr = Vector3.Dot(v, n);
                float cdot = -vr + ropeReel;
                float w = 2f * Mathf.PI * ropeFreq;
                float a1 = 2f + dt * w;
                float a2 = dt * w * a1;
                float a3 = 1f / (1f + a2);
                float dv = Mathf.Min(170f * dt, a2 * a3 * (cdot + (w / a1) * stretch));
                if (dv > 0f)
                {
                    float e0 = v.sqrMagnitude;
                    v += n * dv;
                    // Часть потерянной на рывке энергии уходит в движение по дуге (redirect 0.62).
                    if (vr < 0f)
                    {
                        float lost = e0 - v.sqrMagnitude;
                        if (lost > 0f)
                        {
                            Vector3 t = v - n * Vector3.Dot(v, n);
                            float vt = t.magnitude;
                            if (vt > 0.5f) v += t * ((Mathf.Sqrt(vt * vt + lost * 0.62f) - vt) / vt);
                        }
                    }
                    ropeTension = dv / dt;
                }
            }
            else ropeTension = 0f;

            // Сопротивление воздуха.
            float sp = v.magnitude;
            v *= 1f - (0.012f + sp * 0.0007f) * dt;
            if (v.magnitude > 75f) v = v.normalized * 75f;

            velocity = v;
            cc.Move(v * dt);
            grounded = cc.isGrounded;
            if (grounded) { ReleaseSwing(false); return; }
            web = Mathf.Max(0f, web - dt * 0.035f);
            FaceDir(dt, new Vector3(v.x, 0, v.z));
            // Автоотпускание у верхней точки, если игрок держит нить: как autoChain в веб-версии.
            float arc = Vector3.Dot((transform.position + Vector3.up * 1.2f - anchor).normalized, heading);
            if (arc > 0.55f && v.y > -3f && v.y < 9f && Time.time - lastAttach > 0.5f && !pull)
            {
                ReleaseSwing(false);
                webDelay = 0.25f;
            }
        }

        private void FaceDir(float dt, Vector3 dir)
        {
            dir.y = 0;
            if (dir.sqrMagnitude > 0.25f) yaw = Mathf.Atan2(dir.x, dir.z) * Mathf.Rad2Deg;
            transform.rotation = Quaternion.Slerp(transform.rotation, Quaternion.Euler(0, yaw, 0), 1f - Mathf.Exp(-12f * dt));
        }

        private void UpdateRig()
        {
            if (!rig) return;
            rig.speed = Speed; rig.grounded = grounded; rig.swinging = swinging; rig.zipping = zipping;
            rig.anchor = anchor; rig.webHand = hand;
        }
    }
}
