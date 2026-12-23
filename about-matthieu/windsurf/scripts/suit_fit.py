# One wetsuit from shoulder to wrist (exec'd by windsurf_build.py: arm, Avaturn avatars). The top stops above the elbow, over
# an arm painted in neoprene: its hem is drawn onto the arm, and the painted parts get the suit's own material (the skin
# next to them in the texture showed as a pale line along the seams).
def fit_suit():
    B = arm.data.bones; Ai = arm.matrix_world.inverted(); body = bpy.data.objects.get("Body_Mesh")
    top = max((o for o in bpy.data.objects if o.type == "MESH" and o.parent == arm and "_look_" in o.name),
              key=lambda o: max((o.matrix_world @ v.co).z for v in o.data.vertices), default=None)
    if not body or not top: return
    Mb, Mt = Ai @ body.matrix_world, Ai @ top.matrix_world; Mi = Mt.inverted()
    for sd in ("Left", "Right"):
        a, e = B[sd + "Arm"].head_local, B[sd + "ForeArm"].head_local; ax = (e - a).normalized(); L = (e - a).length
        u = ax.orthogonal().normalized(); w = ax.cross(u)
        def polar(p):
            d = p - a; t = d.dot(ax); r = d - ax * t; return t / L, r.length, math.atan2(r.dot(w), r.dot(u))
        names = {g.index: g.name for g in top.vertex_groups}
        mine = [v for v in top.data.vertices if sum(g.weight for g in v.groups if names[g.group].startswith((sd + "Arm", sd + "ForeArm"))) > 0.3]
        pt = {v.index: polar(Mt @ v.co) for v in mine}; end = max(p[0] for p in pt.values())
        ring = [q for q in (polar(Mb @ v.co) for v in body.data.vertices) if abs(q[0] - end) < 0.16 and q[1] < 0.12]
        if len(ring) < 6: print("suit: no arm under the hem", sd); continue
        def under(an):
            ws = [(math.exp(-((an - q[2] + math.pi) % (2 * math.pi) - math.pi) ** 2 / 0.12), q[1]) for q in ring]
            return sum(k * r for k, r in ws) / sum(k for k, _ in ws)
        for v in mine:
            t, r, an = pt[v.index]; k = min(1.0, max(0.0, (t - end + 0.55) / 0.50)); k = k * k * (3 - 2 * k)
            r2 = r + (min(r, under(an) + 0.0012) - r) * k; p = Mt @ v.co; c = a + ax * (t * L)
            if r > 1e-6: v.co = Mi @ (c + (p - c) * (r2 / r))
        print("suit", sd, "hem at", round(end, 2), "arm radius", round(sum(q[1] for q in ring) / len(ring), 3))
    # painted neoprene -> the suit's material
    img = next((n.image for m in body.data.materials for n in m.node_tree.nodes if n.type == "TEX_IMAGE" and
                any(l.to_socket.name == "Base Color" for l in n.outputs["Color"].links)), None)
    if img:
        W, H = img.size; px = np.empty(W * H * 4, np.float32); img.pixels.foreach_get(px); px = px.reshape(H, W, 4)
        m = bpy.data.materials.new("SuitArm"); m.use_nodes = True; pr = m.node_tree.nodes["Principled BSDF"]
        src = next(n for n in top.data.materials[0].node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        pr.inputs["Base Color"].default_value = src.inputs["Base Color"].default_value; pr.inputs["Roughness"].default_value = 0.62
        body.data.materials.append(m); idx = len(body.data.materials) - 1; uv = body.data.uv_layers.active.data; n = 0
        for f in body.data.polygons:
            us = [uv[i].uv for i in f.loop_indices]; c = sum(us, Vector((0, 0))) / len(us)
            pts = [c] + [c.lerp(q, 0.85) for q in us]
            lum = sorted(float(px[int(q.y * H) % H, int(q.x * W) % W, :3].max()) for q in pts)
            if lum[len(lum) // 2] < 0.16: f.material_index = idx; n += 1
        print("suit faces", n, "of", len(body.data.polygons))
if bpy.data.objects.get("Body_Mesh"): fit_suit()
