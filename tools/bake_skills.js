// Run inside the fc-skill-trainer dev page (its console, or page.evaluate). Returns { bones, clips } for
// public/models/match/skills.json: every skill to both sides, body and ball relative to the player's moving root.
export default async function bake(ids) {
  const [T, { createPlayer }, { Animator }, { MOVES }] = await Promise.all([
    import('/node_modules/.vite/deps/three.js'), import('/src/render/player.ts'), import('/src/systems/animator.ts'), import('/src/data/moves.ts')]);
  const { root, pose } = await createPlayer(), by = {}, rest = {}, at = {}, D = Math.PI / 180;
  root.updateMatrixWorld(true);
  root.traverse((o) => { if (o.isBone) { by[o.name] = o; rest[o.name] = o.getWorldQuaternion(new T.Quaternion()).invert(); at[o.name] = o.getWorldPosition(new T.Vector3()); } });
  const bones = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', ...['Left', 'Right'].flatMap((s) => ['Shoulder', 'Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((b) => s + b))];
  const leg = at.LeftUpLeg.distanceTo(at.LeftLeg) + at.LeftLeg.distanceTo(at.LeftFoot);
  const dirs = {};
  for (const s of ['Left', 'Right']) for (const [a, b] of [['Arm', 'ForeArm'], ['ForeArm', 'Hand'], ['UpLeg', 'Leg'], ['Leg', 'Foot']]) dirs[s + a] = at[s + b].clone().sub(at[s + a]).normalize().toArray().map((v) => +v.toFixed(4));
  const b64 = (list, k) => { const a = new Int16Array(list.flat(9).map((v) => Math.round(v * k))), u = new Uint8Array(a.buffer); let s = ''; for (const c of u) s += String.fromCharCode(c); return btoa(s); };
  const smooth = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  const clips = {}, table = {}, up = new T.Vector3(0, 1, 0);
  for (const id of ids) for (const side of [1, -1]) {
    const an = new Animator(), Q = [], H = [], B = [], dt = 1 / 120; an.running = true;
    for (let i = 0; i < 300; i++) pose(an.step(dt), dt, an.mocap);
    an.play(id, side);
    for (let i = 0; an.state !== 'skill' && i < 200; i++) pose(an.step(dt), dt, an.mocap);
    const m = MOVES[id], x0 = an.x, z0 = an.z, th = an.th, s = Math.sin(th), c = Math.cos(th);
    for (let i = 0; an.state === 'skill'; i++) {
      if (i % 4 === 0) {
        root.updateMatrixWorld(true);
        const [f, r] = an.run.carry(an.t), yaw = th - side * m.exit * D * smooth((an.t / m.dur - 0.35) / 0.45);
        const turn = new T.Quaternion().setFromAxisAngle(up, -yaw), o = new T.Vector3(x0 + f * s - side * r * c, 0, z0 + f * c + side * r * s);
        const local = (v) => v.sub(o).applyQuaternion(turn);
        Q.push(bones.map((n) => turn.clone().multiply(by[n].getWorldQuaternion(new T.Quaternion())).multiply(rest[n]).toArray()));
        const h = local(by.Hips.getWorldPosition(new T.Vector3())), b = local(new T.Vector3(...an.out.slice(17, 20)));
        H.push([h.x / leg, (h.y - at.LeftFoot.y) / leg, h.z / leg]); B.push([b.x / leg, (b.y - 0.11) / leg, b.z / leg]);
      }
      pose(an.step(dt), dt, an.mocap);
    }
    clips[id + (side > 0 ? 'R' : 'L')] = { n: Q.length, loop: 0, speed: 0, dirs, q: b64(Q, 32767), hips: b64(H, 8000), ball: b64(B, 8000) };
    table[id] = { dur: +((Q.length - 1) / 30).toFixed(3), exit: m.exit, pace: +an.run.speed.toFixed(1), n: Q.length };
  }
  return { data: { bones, clips }, table };
}
