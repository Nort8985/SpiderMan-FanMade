import { open, errors } from './lib5205.mjs';
const { browser, page, shot } = await open({ q: 'high', w: 1280, h: 720 });
await page.evaluate(() => __sim(20));
await shot('menu2');
const fight = await page.evaluate(() => {
  const g = __game; g.start(true); __sim(8);
  const bank = g.missions.story[1].start;
  g.player.teleport(bank.x - 4.2, bank.y + 1.2, bank.z, 1.57);
  g.cam.snap(g.player, 1.57);
  g.missions.start(g.missions.story[1]);
  __sim(40);
  const before = g.enemies.list.map((e) => e.hp);
  let swings = 0;
  __sim(90, 1 / 60, (i) => {
    const e = g.enemies.list.find((q) => q.active && !q.out);
    if (!e) return;
    g.cam.yaw = Math.atan2(e.pos.x - g.player.pos.x, e.pos.z - g.player.pos.z);
    g.input.setStick(0, Math.min(1, e.pos.distanceTo(g.player.pos) / 3));
    if (i % 18 === 0) { __key('attack', true); swings++; }
    if (i % 18 === 2) __key('attack', false);
  });
  g.input.setStick(0, 0);
  return { before, after: g.enemies.list.map((e) => `${e.type}:${e.hp.toFixed(0)}:${e.state}`), swings, php: g.player.hp, combo: g.combat.combo, state: g.player.state.name };
});
console.log('fight', JSON.stringify(fight));
await shot('fight3');
// улица с людьми впереди
await page.evaluate(() => {
  const g = __game; g.missions.stop();
  for (const e of g.enemies.list) e.despawn();
  const b = g.plan.blocks.find((q) => q.district === 'old');
  const w = g.missions.places.walk(b, 0.2);
  g.player.teleport(w.x, 1.2, w.z, Math.PI);
  g.cam.snap(g.player, Math.PI);
  g.world.sky.hour = 15.2;
  __sim(500);
});
await shot('streetlife');
console.log('errors', errors.filter((e) => !/extension not supported/.test(e)).length);
await browser.close();
