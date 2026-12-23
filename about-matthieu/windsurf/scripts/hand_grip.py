# Hands closed round a tube (exec'd by windsurf_build.py: bones, pb, HAND, BAR_R). Everything is worked out in the hand
# bone's own frame: Y towards the fingers, `palm` out of the palm, `side` towards the thumb. The tube always sits at the same
# place in the hand (BAR_AT, at the root of the fingers, a hook grip), so the wrist follows from the hold and never cuts the tube.
SKIN = 0.0085                                     # half the thickness of a finger
BAR_Y, BAR_Z = 0.084, 0.011 + BAR_R               # centre of the tube: along the hand, out of the palm

def _axes(sd):
    y = Vector((0, 1, 0)); p = HAND[sd]["palm"]; p = (p - y * p.dot(y)).normalized()
    s = HAND[sd]["thumb"]; s = (s - y * s.dot(y) - p * s.dot(p)).normalized()
    return y, p, s

def bar_in_hand(sd, extra=0.0):
    y, p, _ = _axes(sd); return y * BAR_Y + p * (BAR_Z + extra)

def _seg_dist(a, b, c, s):
    """Distance from the tube's axis (through c, along s) to the segment a-b."""
    f = lambda v: v - s * v.dot(s)
    a, b, c = f(a), f(b), f(c); d = b - a; t = min(1.0, max(0.0, (c - a).dot(d) / max(1e-9, d.dot(d)))); return (a + d * t - c).length

def _chain(sd, fg):
    Hi = bones[sd + "Hand"].matrix_local.inverted(); out = []
    for i in (1, 2, 3):
        b = bones.get(f"{sd}Hand{fg}{i}")
        if b is None: break
        out.append((b.name, Hi @ b.head_local, Hi @ b.tail_local, (Hi @ b.matrix_local).to_quaternion()))
    return out

def _fk(ch, rots):
    """Joint positions with rots[i] (rotations in the hand's frame) applied down the chain."""
    q = Quaternion(); p = ch[0][1].copy(); pts = [p.copy()]
    for (_, h, t, _b), r in zip(ch, rots):
        q = q @ r; p = p + q @ (t - h); pts.append(p.copy())
    return pts

def _wrap(sd, fg, press=0.003):
    """Each phalanx turns until it lies on the tube."""
    y, p, s = _axes(sd); c = bar_in_hand(sd); ch = _chain(sd, fg); ax = y.cross(p); rots = []
    for i, top in zip(range(len(ch)), (95, 105, 70)):
        a = 0
        while a < top:                                       # the first angle that touches
            if _seg_dist(*_fk(ch[:i + 1], rots + [Quaternion(ax, math.radians(a + 1))])[-2:], c, s) < BAR_R + SKIN - press: break
            a += 1
        rots.append(Quaternion(ax, math.radians(a)))
    # a tip that misses the tube keeps the natural curl of the joint before it
    return ch, rots

def _thumb(sd):
    """The thumb goes under the tube and meets the fingers: its tip on the far side, no phalanx inside the tube."""
    import random
    y, p, s = _axes(sd); c = bar_in_hand(sd); ch = _chain(sd, "Thumb"); rnd = random.Random(3)
    goal = c + p * (BAR_R + SKIN) + s * 0.022 + y * 0.006
    def rots(x): return [Quaternion(Vector(x[i:i + 3]).normalized(), Vector(x[i:i + 3]).length) if Vector(x[i:i + 3]).length > 1e-6 else Quaternion() for i in (0, 3, 6)]
    def cost(x):
        pts = _fk(ch, rots(x)); e = ((pts[-1] - goal).length / 0.01) ** 2
        for a, b in zip(pts, pts[1:]): e += (max(0.0, BAR_R + SKIN - _seg_dist(a, b, c, s)) / 0.002) ** 2
        return e + 0.25 * sum(v * v for v in x[:3]) + 0.5 * sum(v * v for v in x[3:])
    x = [0.0] * 9; best = cost(x); step = 0.3
    for k in range(6000):
        z = [v + rnd.gauss(0, step) * (rnd.random() < 0.4) for v in x]; e = cost(z)
        if e < best: x, best = z, e
        elif k % 60 == 59: step = max(0.004, step * 0.93)
    return ch, rots(x)

FIST = {sd: [_wrap(sd, fg) for fg in ("Index", "Middle", "Ring", "Pinky")] + [_thumb(sd)] for sd in ("Left", "Right")}
for ch_, r_ in FIST["Left"]: print("GRIP", ch_[0][0], [round(math.degrees(q.angle)) for q in r_])

def close_fingers(open_=()):
    for sd in ("Left", "Right"):
        k = 0.22 if sd in open_ else 1.0                     # a released hand stays relaxed, slightly curled
        for ch, rots in FIST[sd]:
            for (bn, _, _, B), r in zip(ch, rots):
                r = Quaternion().slerp(r, k)
                pb[bn].rotation_mode = "QUATERNION"; pb[bn].rotation_quaternion = B.inverted() @ r @ B

ARM_LEN = {sd: ((bones[sd + "Arm"].head_local - bones[sd + "ForeArm"].head_local).length,
                (bones[sd + "ForeArm"].head_local - bones[sd + "Hand"].head_local).length) for sd in ("Left", "Right")}
def forearm_dir(sd, sh, wrist):
    """Direction of the forearm, with the elbow where the game puts it (armIK.js: down towards the hip, a little outwards)."""
    la, lb = ARM_LEN[sd]; d = wrist - sh; L = min(max(d.length, 1e-4), (la + lb) * 0.999); u = d.normalized()
    hip = arm.matrix_world @ pb["Hips"].head; ch = arm.matrix_world @ pb["Spine2"].head
    out = sh - ch; out.z = 0
    pole = (hip - sh).normalized() + (out.normalized() * 0.45 if out.length > 1e-4 else Vector()); pole -= u * pole.dot(u)
    pole = pole.normalized() if pole.length > 1e-4 else Vector((0, 0, -1)); ca = min(1.0, max(-1.0, (la * la + L * L - lb * lb) / (2 * la * L)))
    return (wrist - (sh + u * la * ca + pole * la * math.sqrt(1 - ca * ca))).normalized()
