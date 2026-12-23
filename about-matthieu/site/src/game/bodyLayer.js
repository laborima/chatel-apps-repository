// Living layer over the baked clips: small offsets on the hips, the back, the head and the rig, from what the board feels
// (chop, gusts, turns). Hands and feet stay put: armIK.js closes the arms on the boom and the legs on the straps afterwards,
// so moving the hips bends the knees, and moving the rig stretches the arms.
// Everything is in the model's frame: bow towards -Z, windward = -X (the whole model is mirrored on starboard tack).
import * as THREE from 'three';
import { inRoot, setRootQuat } from './armIK';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
const D = Math.PI / 180;

/** The mixer only writes a property when the clip's value changes: remember what we wrote, to start again from the clip. */
const track = (obj, prop) => {
    const base = obj[prop].clone(), last = obj[prop].clone(); let written = false;
    return { begin() { if (written && obj[prop].equals(last)) obj[prop].copy(base); else base.copy(obj[prop]); },
             end() { last.copy(obj[prop]); written = true; } };
};

export const makeBodyLayer = (root) => {
    const get = (n) => root.getObjectByName(n);
    const hips = get('Hips'), head = get('Head'), neck = get('Neck'), rig = get('Rig');
    const spine = ['Spine', 'Spine1', 'Spine2'].map(get).filter(Boolean);
    if (!hips || !head || !rig) return null;
    const arms = [['Left', 'GripL'], ['Right', 'GripR']].map(([sd, g]) => ({ upper: get(`${sd}Arm`), fore: get(`${sd}ForeArm`), hand: get(`${sd}Hand`), grip: get(g) }))
        .filter((x) => x.upper && x.fore && x.hand && x.grip);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), g = new THREE.Vector3();
    const sails = []; root.traverse((o) => { if (o.morphTargetDictionary && 'power' in o.morphTargetDictionary) sails.push(o); });
    const windsurf = sails.length > 0;          // the wing is held freely overhead: its clips keep the wing to themselves
    const tracks = [track(hips, 'position'), track(rig, 'quaternion'), ...[head, neck, ...spine].map((b) => track(b, 'quaternion'))];
    const st = { w: 0, gust: 0, turn: 0, reach: 0, drop: 0, vdrop: 0, vz: 0, z: null, phase: 0, power: 0.4, luff: 0, look: 0 };
    const q = new THREE.Quaternion(), r = new THREE.Quaternion(), e = new THREE.Vector3(), v = new THREE.Vector3(), m = new THREE.Matrix4();

    /** Turn obj about axes of the root's frame (angles in radians). */
    const rotate = (obj, x, y, z) => {
        inRoot(root, obj, null, q);
        r.setFromAxisAngle(Y, y); q.premultiply(r); r.setFromAxisAngle(X, x); q.premultiply(r); r.setFromAxisAngle(Z, z); q.premultiply(r);
        setRootQuat(root, obj, q);
    };
    /** Move obj by a vector of the root's frame. */
    const move = (obj, d) => {
        m.copy(root.matrixWorld).invert().multiply(obj.parent.matrixWorld); e.setFromMatrixPosition(m.invert());
        v.copy(d).applyMatrix4(m).sub(e); obj.position.add(v); obj.updateMatrixWorld(true);
    };
    const d = new THREE.Vector3();

    /** s: physics state, side: -1 port tack, 1 starboard, ease: how much of the ride pose shows (0 in a manoeuvre clip) */
    return (s, side, ease, dt) => {
        if (dt <= 0) return;
        tracks.forEach((t) => t.begin());
        const sail = s.mode === 'sail' && !s.man; const k = (rate) => Math.min(1, dt * rate);
        st.w += ((sail ? ease : 0) - st.w) * k(7);
        st.gust += (clamp((s.tws / s.baseTws - 1) * 5, -1, 1) - st.gust) * k(2.2);
        st.turn += (clamp((s.turn || 0) * -side, -1, 1) - st.turn) * k(5);                 // > 0 bearing away, < 0 heading up
        const twa = Math.abs(s.twa ?? 1.57);
        st.reach += (clamp((twa - 95 * D) / (60 * D), -0.7, 1) - st.reach) * k(2.5);
        // the board jumps about under him, his body does not: a spring between the two, taken up by the knees
        if (st.z === null || Math.abs(s.z - st.z) > 1.5) { st.z = s.z; st.vz = 0; }
        const vz = clamp((s.z - st.z) / Math.max(dt, 1e-3), -4, 4), acc = clamp((vz - st.vz) / Math.max(dt, 1e-3), -14, 14); st.vz = vz; st.z = s.z;
        const chop = s.planing ? 0.9 * (Math.sin(s.time * 9.1) + 0.6 * Math.sin(s.time * 14.3 + 1)) * Math.min(1, s.speed / 10) : 0;
        st.vdrop += (-(acc * 0.55) - chop - 70 * st.drop - 11 * st.vdrop) * dt;
        st.drop = clamp(st.drop + st.vdrop * dt, -0.12, 0.03);

        const w = st.w, bear = Math.max(0, st.turn), luff = Math.max(0, -st.turn);
        const slow = s.planing ? 0 : 1, wob = Math.sin(s.time * 1.7) * 0.5 + Math.sin(s.time * 2.9 + 2) * 0.5;
        if (w > 0.002) {
            root.updateMatrixWorld(true);
            // a gust: he hikes out and pulls the rig over him; a lull: he comes back in over the board
            const hike = st.gust * 0.055 - 0.10 * slow * (windsurf ? 1 : 0);
            if (windsurf) rotate(rig, w * (-0.10 * bear + 0.075 * luff + 0.012 * wob * slow), w * (0.10 * st.reach - 0.05 * bear), w * (hike * 0.75 + 0.05 * luff));
            d.set(-hike * 0.9 - 0.03 * luff + 0.05 * bear, st.drop - 0.035 * Math.abs(st.turn) + 0.02 * slow, -0.06 * bear + 0.05 * luff).multiplyScalar(w);
            move(hips, d);
            // back and shoulders: open towards the turn, chest up against a gust
            const yaw = w * (-0.16 * st.turn + 0.02 * wob), lean = w * (0.10 * st.gust + 0.05 * luff);
            spine.forEach((b) => rotate(b, w * (0.03 * bear - 0.03 * luff) + st.drop * 0.25 * w, yaw / 3, lean / 3));
        }
        // eyes: where he is going, the inside of a turn, a glance at the sail now and then
        const glance = Math.max(0, Math.sin(s.time * 0.55) - 0.86) * 6;
        const look = sail ? -0.55 * st.turn - 0.35 * glance * (1 - Math.abs(st.turn)) : 0;
        st.look += (look - st.look) * k(4);
        rotate(neck || head, 0, st.look * 0.4 * Math.max(w, 0.2), 0); rotate(head, -0.12 * glance * w, st.look * 0.6 * Math.max(w, 0.2), 0);
        // blending two poses can leave a grip a few centimetres out of reach: lean the body in rather than stretch the arm
        root.updateMatrixWorld(true);
        for (const { upper, fore, hand, grip } of arms) {
            inRoot(root, upper, a); inRoot(root, fore, b); inRoot(root, hand, c); inRoot(root, grip, g);
            const over = d.subVectors(g, a).length() - (a.distanceTo(b) + b.distanceTo(c)) * 0.995;
            if (over > 0.001) { move(hips, d.normalize().multiplyScalar(Math.min(over, 0.10))); root.updateMatrixWorld(true); }
        }
        tracks.forEach((t) => t.end());

        // the sail: fuller in a gust, slack and shaking near the wind or while it changes sides, a fast shiver of the leech at speed
        const flapping = sail ? clamp((52 * D - twa) / (14 * D), 0, 1) : 0;
        st.power += (clamp(0.25 + 0.55 * st.gust + (s.planing ? 0.25 : -0.15) + 0.2 * (s.pumpT >= 0 ? 1 : 0) - flapping, -0.45, 1) - st.power) * k(4);
        st.phase += dt * (9 + s.speed * 0.9 + flapping * 10);
        for (const o of sails) {
            const dict = o.morphTargetDictionary, inf = o.morphTargetInfluences, flip = clamp(inf[dict.flip] ?? 0, 0, 1);
            const turning = 1 - Math.abs(1 - 2 * flip);                                     // half way through a tack or a jibe
            st.luff += (Math.max(flapping, turning) - st.luff) * k(8);
            const amp = 0.16 + 0.015 * s.speed + 1.1 * st.luff;
            inf[dict.power] = st.power * (1 - 2 * flip); inf[dict.flutter] = amp * Math.sin(st.phase); inf[dict.flutter2] = amp * Math.cos(st.phase);
        }
    };
};
