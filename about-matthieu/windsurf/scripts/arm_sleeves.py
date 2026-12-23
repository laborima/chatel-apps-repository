# Sleeves and hands (exec'd by windsurf_build.py after suit_fit.py, Avaturn avatars). The avatar's arm has some eight points per
# ring: it folded like a broken pipe at the elbow and ended in a jagged step at the wrist. From the shoulder down, the arm and the
# top's own sleeve are replaced by one smooth sleeve lofted on them, bent over a longer stretch at the joints, with a clean cuff; the hands are rounded off.
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
SEG, RINGS = 24, 64
ELBOW, WRIST = (-0.065, 0.065), (-0.045, 0.03)     # where the skin passes from one bone to the next, along the arm (m)

def _ss(x, a, b):
    k = min(1.0, max(0.0, (x - a) / (b - a))); return k * k * (3 - 2 * k)

def build_sleeves():
    B = arm.data.bones; Ai = arm.matrix_world.inverted(); body = bpy.data.objects["Body_Mesh"]
    top = max((o for o in bpy.data.objects if o.type == "MESH" and o.parent == arm and "_look_" in o.name),
              key=lambda o: max((o.matrix_world @ v.co).z for v in o.data.vertices))
    suit = body.data.materials.find("SuitArm"); Mb = Ai @ body.matrix_world; gi = {g.index: g.name for g in body.vertex_groups}
    co = [Mb @ v.co for v in body.data.vertices]
    if suit < 0: return
    Mt = Ai @ top.matrix_world; names = {g.index: g.name for g in top.vertex_groups}; ct = [Mt @ v.co for v in top.data.vertices]
    V, F, W, drop, cuts, tuck = [], [], [], set(), [], {}
    for sd in ("Left", "Right"):
        a, e, w = (B[sd + n].head_local.copy() for n in ("Arm", "ForeArm", "Hand")); La, Lf = (e - a).length, (w - e).length
        limb = {v.index for v in body.data.vertices if sum(g.weight for g in v.groups if gi[g.group].startswith((sd + "Arm", sd + "ForeArm", sd + "Hand"))) > 0.5}
        faces = [f for f in body.data.polygons if all(i in limb for i in f.vertices)]
        sleeve = {v.index for v in top.data.vertices if sum(g.weight for g in v.groups if names[g.group].startswith((sd + "Arm", sd + "ForeArm"))) > 0.3}
        tfaces = [f for f in top.data.polygons if all(i in sleeve for i in f.vertices)]
        tree = BVHTree.FromPolygons(co + ct, [tuple(f.vertices) for f in faces] + [tuple(i + len(co) for i in f.vertices) for f in tfaces])
        ux, uf = (e - a) / La, (w - e) / Lf
        def s_of(p): return (p - e).dot(ux) if (p - e).dot((ux + uf).normalized()) < 0 else (p - e).dot(uf)      # signed distance to the elbow
        end = max(s_of(co[i]) for f in faces if f.material_index == suit for i in f.vertices) + 0.003              # past the last painted face
        start = 0.055 - La                                     # under the vest's armhole
        S = [start + (end - start) * i / (RINGS - 1) for i in range(RINGS)]
        axis = lambda s: e + (ux if s < 0 else uf) * s
        ref = Vector((0, 0, 1)); fr = []
        for s in S:
            d = ux.lerp(uf, _ss(s, -0.05, 0.05)).normalized(); u = (ref - d * ref.dot(d)).normalized(); fr.append((d, u, d.cross(u)))
        R = np.full((RINGS, SEG), np.nan); C = [axis(s) for s in S]
        for pas in range(2):                                   # first from the bone, then from the middle of the arm
            for i in range(RINGS):
                _, u, v = fr[i]; pts = []
                for j in range(SEG):
                    q = 2 * math.pi * j / SEG; dr = u * math.cos(q) + v * math.sin(q)
                    far = tree.ray_cast(C[i] + dr * 0.15, -dr, 0.15)[0]              # from outside: the outermost skin
                    if far is None or (far - C[i]).length > 0.075: R[i, j] = np.nan; continue
                    R[i, j] = (far - C[i]).length; pts.append(far)
                if pas == 0 and len(pts) > SEG // 2: C[i] = sum(pts, Vector()) / len(pts)
            if pas == 0:
                c = np.array([p[:] for p in C])
                for _ in range(4): c[1:-1] = (c[:-2] + 2 * c[1:-1] + c[2:]) / 4
                C = [Vector(p) for p in c]
        ok = ~np.isnan(R); med = np.array([np.nanmedian(r) if o.any() else np.nan for r, o in zip(R, ok)])
        idx = np.arange(RINGS); good = ~np.isnan(med); med = np.interp(idx, idx[good], med[good])
        R = np.where(ok, R, med[:, None]); raw = R.copy()
        for _ in range(3):
            R = (np.roll(R, 1, 1) + 2 * R + np.roll(R, -1, 1)) / 4
            P = np.vstack([R[:1], R, R[-1:]]); R = (P[:-2] + 2 * P[1:-1] + P[2:]) / 4
        cuff = np.array([_ss(s, end - 0.05, end) for s in S])[:, None]
        R = R * np.array([1 + 0.10 * math.exp(-(s / 0.045) ** 2) for s in S])[:, None] + 0.0012 + 0.0016 * cuff      # fuller at the elbow: bending pinches it
        R = np.maximum(R, (raw + 0.0008) * cuff)               # the cuff never cuts the wrist
        for _ in range(2): R = (np.roll(R, 1, 1) + 2 * R + np.roll(R, -1, 1)) / 4
        up = np.array([1 - _ss(s, -0.12, -0.06) for s in S])[:, None]
        R = np.maximum(R, (raw + 0.0015) * up); R = (np.roll(R, 1, 1) + 2 * R + np.roll(R, -1, 1)) / 4      # over the folds of the top
        for _ in range(3):                                     # no crease from the armpit
            Q = (np.roll(R, 1, 1) + 2 * R + np.roll(R, -1, 1)) / 4; Q = np.vstack([Q[:1], (Q[:-2] + 2 * Q[1:-1] + Q[2:]) / 4, Q[-1:]]); R = R * (1 - up) + np.minimum(Q, 0.062) * up
        R = R - 0.008 * np.array([1 - _ss(s, start, start + 0.02) for s in S])[:, None]      # rises from under the shoulder
        kd = KDTree(len(sleeve))
        for i in sleeve: kd.insert(ct[i], i)
        kd.balance()
        def shoulder(p):                                       # weights of the top around p: the shoulder's part in the upper sleeve
            out = {}; near = kd.find_n(p, 4); tot = sum(1 / (d + 1e-3) for _, _, d in near)
            for _, i, d in near:
                for g in top.data.vertices[i].groups: out[names[g.group]] = out.get(names[g.group], 0) + g.weight / (d + 1e-3) / tot
            return out
        base = len(V)
        rows = [(C[i], fr[i], R[i], S[i]) for i in range(RINGS)]
        rows += [(C[-1] + fr[-1][0] * 0.0012, fr[-1], R[-1] - 0.0012, end), (C[-1], fr[-1], R[-1] - 0.0045, end)]    # rolled edge
        for c_, (_, u, v), r, s in rows:
            for j in range(SEG):
                q = 2 * math.pi * j / SEG; V.append(c_ + (u * math.cos(q) + v * math.sin(q)) * float(r[j]))
                f1 = _ss(s, *ELBOW); h1 = _ss(s - Lf, *WRIST); ws = {sd + "Arm": 1 - f1, sd + "ForeArm": f1 * (1 - h1), sd + "Hand": f1 * h1}
                k = 1 - _ss(s, start + 0.04, start + 0.14)
                if k > 0:
                    up = shoulder(V[-1]); ws = {n: k * up.get(n, 0) + (1 - k) * ws.get(n, 0) for n in {*ws, *up}}
                W.append(ws)
        for i in range(len(rows) - 1):
            for j in range(SEG):
                p, q = base + i * SEG + j, base + i * SEG + (j + 1) % SEG; F.append((p, q, q + SEG, p + SEG))
        # the old arm goes; what is left at both ends is tucked in under the sleeve
        for f in faces:
            sv = [s_of(co[i]) for i in f.vertices]
            if min(sv) > start + 0.01 and max(sv) < end - 0.006: drop.add(f.index)
        row = round(0.022 / (end - start) * (RINGS - 1)) + 1
        cuts.append((axis(start + 0.022), ux, axis(start), C[row], fr[row], R[row].copy()))
        def inward(p, s, k):
            c = C[min(RINGS - 1, max(0, round((s - start) / (end - start) * (RINGS - 1))))]; ax = ux if s < 0 else uf
            d = p - c; d -= ax * d.dot(ax); return p - d * k
        for i in limb:
            s = s_of(co[i])
            if s < end - 0.001:
                tuck[i] = inward(co[i], s, 0.16)
        # the skin of the wrist follows the same rule as the cuff
        vg = body.vertex_groups
        for i in limb:
            s = s_of(co[i]) - Lf
            if -0.07 < s < 0.05:
                ws = {gi[g.group]: g.weight for g in body.data.vertices[i].groups}
                if sum(ws.get(sd + n, 0) for n in ("ForeArm", "Hand")) < 0.9: continue
                h1 = _ss(s, *WRIST); vg[sd + "ForeArm"].add([i], 1 - h1, "REPLACE"); vg[sd + "Hand"].add([i], h1, "REPLACE")
        print("line sleeve", sd, "from", round(start, 3), "cuff", round(end - Lf, 3), "radius", [round(float(r.mean()), 3) for r in R[::9]])
    # remove the old arm, round off the hands
    assert not body.data.shape_keys and not top.data.shape_keys
    Mi = Mb.inverted()
    for i, p in tuck.items(): body.data.vertices[i].co = Mi @ p
    bm = bmesh.new(); bm.from_mesh(top.data); bm.verts.ensure_lookup_table(); Mi = Mt.inverted(); R3 = Mi.to_3x3()
    for o_, n_, *_ in cuts:                                        # a clean cut round the arm, hidden inside the sleeve (the trunk lies wholly on the near side)
        bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=Mi @ o_, plane_no=(R3 @ n_).normalized(), dist=1e-6, clear_outer=True)
    for o_, n_, a_, c_, (_, u, v), r_ in cuts:                 # and nothing of the armpit's folds sticks out of it
        for x in bm.verts:
            p = Mt @ x.co; t = (p - a_).dot(n_)
            if t < -0.03 or (p - c_).length > 0.14: continue
            d = p - c_; d -= n_ * d.dot(n_); q = (math.atan2(d.dot(v), d.dot(u)) / (2 * math.pi) * SEG) % SEG; j = int(q)
            lim = r_[j % SEG] * (1 - q + j) + r_[(j + 1) % SEG] * (q - j) - 0.003
            if d.length > lim: x.co = Mi @ (p - d * (1 - lim / d.length) * _ss(t, -0.03, 0.008))
    bm.to_mesh(top.data); bm.free()
    bm = bmesh.new(); bm.from_mesh(body.data); bm.faces.ensure_lookup_table(); n0 = len(bm.faces)
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in drop], context="FACES")
    dl = bm.verts.layers.deform.active; hand = {g.index for g in body.vertex_groups if "Hand" in g.name}
    is_hand = lambda v: sum(k for g, k in v[dl].items() if g in hand) > 0.5
    bmesh.ops.remove_doubles(bm, verts=[v for v in bm.verts if is_hand(v)], dist=1e-5)
    es = [x for x in bm.edges if all(is_hand(v) for v in x.verts)]
    bm.normal_update(); bmesh.ops.subdivide_edges(bm, edges=es, cuts=1, use_grid_fill=True, smooth=0.0)
    for _ in range(2): bmesh.ops.smooth_vert(bm, verts=[v for v in bm.verts if is_hand(v) and not v.is_boundary], factor=0.4, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    for f in bm.faces: f.smooth = True
    bm.to_mesh(body.data); bm.free(); print("line body faces", n0, "->", len(body.data.polygons))
    # sleeves: one mesh, joined to the top
    me = bpy.data.meshes.new("Sleeves"); me.from_pydata(V, [], F); sm = body.data.materials[suit]; sm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8; me.materials.append(sm); me.update()
    uv = me.uv_layers.new(name=top.data.uv_layers.active.name)
    for l in me.loops: uv.data[l.index].uv = ((l.vertex_index % SEG) / SEG, (l.vertex_index // SEG) / RINGS)
    for f in me.polygons: f.use_smooth = True
    ob = bpy.data.objects.new("Sleeves", me); sc.collection.objects.link(ob); ob.matrix_world = arm.matrix_world
    for i, ws in enumerate(W):
        for n, k in ws.items():
            if k > 1e-4: (ob.vertex_groups.get(n) or ob.vertex_groups.new(name=n)).add([i], k, "REPLACE")
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); top.select_set(True); bpy.context.view_layer.objects.active = top
    bpy.ops.object.join()
if bpy.data.objects.get("Body_Mesh"): build_sleeves()
