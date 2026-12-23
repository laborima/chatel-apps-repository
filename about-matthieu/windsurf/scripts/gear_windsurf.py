# Windsurf gear (exec'd by windsurf_build.py): JP Magic Ride 119 board, Duotone E_Pace 6.2 rig
# ---------------------------------------------------------------- board (Magic Ride 119: 241 x 74 cm)
L, W = 2.41, 0.74
# Magic Ride deck outline measured on the maker's top view (half-width / max, nose -> tail, 41 stations)
MR = [0.092, 0.344, 0.448, 0.54, 0.613, 0.675, 0.73, 0.773, 0.822, 0.853, 0.877, 0.902, 0.926, 0.951, 0.969, 0.975, 0.982, 0.988, 0.994, 1.0,
      0.994, 0.988, 0.988, 0.982, 0.963, 0.951, 0.957, 0.933, 0.908, 0.877, 0.853, 0.828, 0.798, 0.761, 0.724, 0.693, 0.638, 0.571, 0.485, 0.374, 0.061]
MR = np.convolve(np.pad(MR, 1, mode="edge"), [0.25, 0.5, 0.25], "valid")      # light smoothing
def outline(y):          # half width vs position (y from tail -L/2 to nose +L/2)
    s_nose = 1 - (y + L / 2) / L
    return 0.37 * float(np.interp(s_nose, np.linspace(0, 1, len(MR)), MR))
def rocker(y):            # side view: flat run, nose kick from ~65 % (about 11 cm at the tip), tiny tail kick
    s = (y + L / 2) / L
    return 0.11 * max(0, (s - 0.64) / 0.36) ** 2.2 + 0.006 * max(0, (0.04 - s) / 0.04)
def thick(y):             # ~12 cm under the feet, thinner nose and tail
    s = (y + L / 2) / L
    return 0.045 + 0.075 * math.sin(math.pi * min(1, max(0, 0.08 + s * 0.9))) ** 0.7
def tex_mat(name, png, rough=0.5, normal=None, metal=0.0):
    """Material with a colour texture (and a normal map) from ../textures."""
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; pr = nt.nodes["Principled BSDF"]
    pr.inputs["Roughness"].default_value = rough; pr.inputs["Metallic"].default_value = metal
    def tex(f, data=False):
        img = bpy.data.images.load(f"{WS}/../textures/{f}"); img.pack()
        if data: img.colorspace_settings.name = "Non-Color"
        t = nt.nodes.new("ShaderNodeTexImage"); t.image = img; return t.outputs["Color"]
    nt.links.new(tex(png), pr.inputs["Base Color"])
    if normal:
        nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(tex(normal, True), nm.inputs["Color"]); nt.links.new(nm.outputs["Normal"], pr.inputs["Normal"])
    return m
def set_uv(ob, uv):
    """uv: one (u, v) per vertex, or a function (loop index, vertex index, polygon) -> (u, v)."""
    lay = ob.data.uv_layers.new(name="UVMap")
    for pl in ob.data.polygons:
        for li in pl.loop_indices:
            vi = ob.data.loops[li].vertex_index; lay.data[li].uv = uv(li, vi, pl) if callable(uv) else uv[vi]

RAIL = 0.40                                       # height of the rail line, as a part of the thickness
deck_z = lambda y: rocker(y) + thick(y)
def deck_at(x, y):
    """Deck height off the centre line: a slight dome that rolls over into the rails."""
    c = min(1.0, abs(x) / max(outline(y), 1e-3)) ** (1 / 0.60); t = thick(y)
    return rocker(y) + t * (RAIL + (1 - RAIL) * max(0.0, 1 - c * c) ** 0.36)
def section(y, a):
    """Point of the cross-section: domed deck, full rounded rails, tucked under, a flat run and hard edges at the tail."""
    hw, t, z0 = max(outline(y), 0.004), thick(y), rocker(y); cx, cz = math.cos(a), math.sin(a)
    x = hw * math.copysign(abs(cx) ** 0.60, cx)
    if cz >= 0: return (x, y, z0 + t * (RAIL + (1 - RAIL) * abs(cz) ** 0.72))
    tuck = 1 - 0.10 * abs(cz) * min(1, max(0, (y + 1.0) / 0.9))      # softer rail forward, square edge at the tail
    return (x * tuck, y, z0 + t * RAIL * (1 - abs(cz) ** 0.55))
NY, NC = 96, 40
verts, faces = [], []
_s = np.linspace(0, 1, NY); ys = -L / 2 + 0.004 + (L - 0.007) * (_s - 0.09 * np.sin(2 * np.pi * _s))      # stations closer at both ends
for y in ys: verts += [section(y, 2 * math.pi * (j + 0.5) / NC) for j in range(NC)]
for i in range(NY - 1):
    for j in range(NC):
        a, b = i * NC + j, i * NC + (j + 1) % NC; faces.append((a, b, b + NC, a + NC))
for idx in (0, NY - 1):
    c = len(verts); verts.append(tuple(np.mean(np.array(verts[idx * NC:(idx + 1) * NC]), 0)))
    for j in range(NC):
        f = (idx * NC + j, idx * NC + (j + 1) % NC, c); faces.append(f if idx else f[::-1])
board = mesh_obj("Board", verts, faces, [tex_mat("BoardPrint", "board_print.png", 0.36)])
def board_uv(li, vi, pl):
    x, y, _ = verts[vi]; top = (pl.index % NC) < NC // 2 if pl.index < (NY - 1) * NC else True
    return ((0.25 if top else 0.75) + 0.245 * x / 0.39, (y + L / 2) / L)
set_uv(board, board_uv)
# EVA pads: one under each pair of heels and a middle one, laid on the dome of the deck
def eva(name, y0, y1, edge, NX=14, NYP=18):
    """edge(y) -> (inner x, outer x). Corners rounded by pulling the end rows in."""
    v, f, uv = [], [], []
    for i in range(NYP + 1):
        k = i / NYP; y = y0 + (y1 - y0) * k; e = min(k, 1 - k) * (y1 - y0) / 0.05; pull = 0.05 * (1 - math.sqrt(max(0, 1 - max(0, 1 - e) ** 2)))
        xa, xb = edge(y); xa += pull; xb -= pull
        for j in range(NX + 1):
            x = xa + (xb - xa) * j / NX; rim = i in (0, NYP) or j in (0, NX)
            v.append((x, y, deck_at(x, y) + (0.0005 if rim else 0.0065))); uv.append((j / NX, k))
    for i in range(NYP):
        for j in range(NX):
            a = i * (NX + 1) + j; f.append((a, a + 1, a + NX + 2, a + NX + 1))
    o = mesh_obj(name, v, f, [M_EVA]); set_uv(o, uv); return o
M_EVA = tex_mat("DeckPad", "pad_print.png", 0.92)
eva("DeckPadR", -1.09, -0.20, lambda y: (0.035, outline(y) - 0.030))
eva("DeckPadL", -1.09, -0.20, lambda y: (-outline(y) + 0.030, -0.035))
# fin (freeride 38 cm): raked blade with a real foil section
fv, ff = [], []
NS, NF = 16, 14
for i in range(NS + 1):
    s_ = i / NS; chord = 0.128 * (1 - s_) ** 0.55 * (1 - 0.18 * s_) + 0.016; lead = -0.865 - 0.105 * s_ ** 1.7
    for j in range(NF):
        a = 2 * math.pi * j / NF; cx = 0.5 - 0.5 * math.cos(a)                       # 0 leading edge .. 1 trailing edge
        t = 0.30 * chord * (math.sqrt(max(cx, 0)) - cx) * 0.62
        fv.append((math.copysign(t, math.sin(a)) if 0 < cx < 1 else 0.0, lead - chord * cx, 0.03 - 0.41 * s_))
for i in range(NS):
    for j in range(NF): ff.append((i * NF + j, (i + 1) * NF + j, (i + 1) * NF + (j + 1) % NF, i * NF + (j + 1) % NF))
ff.append(tuple(NS * NF + j for j in range(NF)))
mesh_obj("Fin", fv, ff, [M_FIN])
# footstraps: padded neoprene straps arched over the instep of each foot (stance of poses_windsurf: ankle
# position and foot angle), on both rails for the two tacks
M_STRAP = mat("StrapNeoprene", (0.022, 0.025, 0.030, 1), 0.75)
M_STRAPBAND = mat("StrapBand", (0.85, 0.09, 0.012, 1), 0.55)
M_SCREW = mat("StrapScrew", (0.7, 0.7, 0.72, 1), 0.3, metal=0.9)
STANCE = (("Front", -0.22, -0.47, 35.0), ("Back", -0.20, -0.95, 0.0))      # ankle x, y and toe angle (deg from +X)
def footstrap(name, ax, ay, a_deg):
    a_ = math.radians(a_deg); d = Vector((math.cos(a_), math.sin(a_), 0)); across = Vector((-d.y, d.x, 0))
    c = Vector((ax, ay, 0)) + d * 0.085                 # over the instep, 8.5 cm in front of the ankle
    span, h = 0.19, 0.088
    v, f, fm_ = [], [], []
    N, M = 24, 12
    for i in range(N + 1):
        t = i / N; s_ = (t - 0.5) * span; sn = math.sin(math.pi * t)
        p = c + across * s_
        p.z = deck_at(p.x, p.y) + h * sn ** 0.55 + 0.002
        tang = (across * span + Vector((0, 0, h * math.pi * math.cos(math.pi * t) * 0.55))).normalized()
        nrm = tang.cross(d).normalized()                # outward from the arch
        wd, th = 0.026 + 0.012 * sn, 0.006 + 0.007 * sn         # wide and padded over the foot, flat at the screws
        for j in range(M):
            ang = 2 * math.pi * j / M; ca, sa = math.cos(ang), math.sin(ang)
            v.append(p + d * (wd * math.copysign(abs(ca) ** 0.7, ca)) + nrm * (th * math.copysign(abs(sa) ** 0.8, sa) + th))
    for i in range(N):
        for j in range(M):
            f.append((i * M + j, i * M + (j + 1) % M, (i + 1) * M + (j + 1) % M, (i + 1) * M + j))
            fm_.append(1 if i in (6, 17) else 0)        # two coloured tabs
    mesh_obj(name, v, f, [M_STRAP, M_STRAPBAND], fm_)
    for k_, sgn in enumerate((-1, 1)):                  # the two screw plugs
        p = c + across * (sgn * span / 2)
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.012, depth=0.008, location=(p.x, p.y, deck_at(p.x, p.y) + 0.012))
        o = bpy.context.active_object; o.name = f"{name}Screw{k_}"; o.data.materials.append(M_SCREW)
for nm, ax, ay, ang in STANCE:
    footstrap(f"Strap{nm}", ax, ay, ang)
    footstrap(f"Strap{nm}2", -ax, ay, 180 - ang)        # starboard tack: mirrored
MAST_FOOT = Vector((0, 0.15, deck_z(0.15)))

# mast track and base plate
def lathe(name, prof, m_, n=20, at=(0, 0, 0)):
    """Solid of revolution about Z: prof = [(radius, z), ...]"""
    v = [(at[0] + r * math.cos(2 * math.pi * j / n), at[1] + r * math.sin(2 * math.pi * j / n), at[2] + z) for r, z in prof for j in range(n)]
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(prof) - 1) for j in range(n)]
    return mesh_obj(name, v, f, [m_])
tv = [(sx * 0.016, y, deck_at(0, y) + z) for y in (MAST_FOOT.y - 0.16, MAST_FOOT.y + 0.16) for sx, z in ((-1, -0.004), (-1, 0.004), (1, 0.004), (1, -0.004))]
mesh_obj("BoardTrack", tv, [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (0, 3, 2, 1), (4, 5, 6, 7)], [M_BLACK], smooth=False)
lathe("BoardMastPlate", [(0.001, 0.016), (0.050, 0.014), (0.056, 0.006), (0.056, -0.004)][::-1], M_GRIP, at=tuple(MAST_FOOT))

# ---------------------------------------------------------------- rig (E_Pace 6.2: luff 442, boom 190, 6 battens, mast 430)
LUFF, BOOM, BOOMH = 4.42, 1.90, 1.38
rig = bpy.data.objects.new("Rig", None); sc.collection.objects.link(rig); rig.location = MAST_FOOT
def mast_pt(z):   # mast bend: top bends aft (-Y local)
    s = z / 4.30; return Vector((0, -0.24 * max(0.0, s) ** 2.2, z))       # a downhauled sail bends the mast in a long curve
# mast tube
mv, mf = [], []
NZ, NR = 40, 14
for i in range(NZ + 1):
    z = 0.05 + 4.25 * i / NZ; c = mast_pt(z); r = 0.024 - 0.009 * i / NZ
    for j in range(NR):
        a = 2 * math.pi * j / NR; mv.append((c.x + r * math.cos(a), c.y + r * math.sin(a), c.z))
for i in range(NZ):
    for j in range(NR): mf.append((i * NR + j, i * NR + (j + 1) % NR, (i + 1) * NR + (j + 1) % NR, (i + 1) * NR + j))
mast = mesh_obj("Mast", mv, mf, [M_MAST]); mast.parent = rig
# universal joint and extension: the mast stands on a rubber tendon, not on the deck
for nm, prof, m_ in (("Tendon", [(0.017, 0.010), (0.013, 0.030), (0.013, 0.044), (0.019, 0.058)], M_GRIP),
                     ("Extension", [(0.019, 0.056), (0.030, 0.062), (0.031, 0.105), (0.025, 0.115), (0.0245, 0.24)], M_MAST),
                     ("ExtensionCup", [(0.0315, 0.090), (0.040, 0.092), (0.040, 0.104), (0.0315, 0.106)], M_ORANGE)):
    lathe(nm, prof, m_).parent = rig
# sail outline in rig-local (x: camber side, y: aft is negative, z: up)
TACK = mast_pt(0.10); MTOP = mast_pt(LUFF - 0.02)
CLEW = Vector((0, -BOOM + 0.04, BOOMH + 0.10))
HEADC = Vector((0, MTOP.y - 0.62, LUFF - 0.14))           # wide, square head (the 2025 cut): ~62 cm
def luff_c(t): return mast_pt(0.10 + t * (LUFF - 0.12))
def head_c(t): return MTOP.lerp(HEADC, t) + Vector((0, 0, 0.03 * math.sin(math.pi * t)))
def leech_c(t):           # clew -> head corner, nearly straight with a little roach
    p = CLEW.lerp(HEADC, t); return p + Vector((0, -0.13 * math.sin(math.pi * t ** 0.85), 0))
def foot_c(t):            # tack -> clew, sweeping low to the deck
    p = TACK.lerp(CLEW, t); return p + Vector((0, -0.05 * math.sin(math.pi * t), -0.32 * math.sin(math.pi * t) * (1 - t) ** 0.3))
def sail_point(u, v):
    """Coons patch. u: 0 luff -> 1 leech, v: 0 foot -> 1 head"""
    p = ((1 - u) * luff_c(v) + u * leech_c(v) + (1 - v) * foot_c(u) + v * head_c(u)
         - ((1 - u) * (1 - v) * TACK + u * (1 - v) * CLEW + (1 - u) * v * MTOP + u * v * HEADC))
    p.z = max(p.z, 0.07)
    chord = (luff_c(v) - leech_c(v)).length
    return Vector((camber(u, v) * chord + twist(u, v), p.y, p.z))
def camber(u, v):         # part of the chord: draft at 35-40 % of it, deepest at the boom, flat and open at the head
    return 0.118 * (u ** 0.62 * (1 - u) ** 0.95 / 0.505) * (0.45 + 0.55 * math.sin(math.pi * min(1, 0.12 + v * 0.95)) ** 0.8) * (1 - 0.35 * v)
def twist(u, v): return 0.17 * v ** 1.8 * u ** 1.3        # the leech falls off to leeward up high
NU, NV = 30, 56
sv, sf, sm, suv = [], [], [], []
for i in range(NV + 1):
    for j in range(NU + 1): sv.append(sail_point(j / NU, i / NV)); suv.append((j / NU, i / NV))
for i in range(NV):
    for j in range(NU):
        a = i * (NU + 1) + j; sf.append((a, a + 1, a + NU + 2, a + NU + 1))
        v_ = (i + 0.5) / NV
        sm.append(0)

def sail_material():
    """The printed sail body: sail_print.png (made by sail_print.py), mapped on the sail's (u, v) coordinates."""
    img = bpy.data.images.load(f"{WS}/../textures/sail_print.png"); img.pack()
    m = bpy.data.materials.new("SailBody"); m.use_nodes = True; nt = m.node_tree; pr = nt.nodes["Principled BSDF"]
    tx = nt.nodes.new("ShaderNodeTexImage"); tx.image = img
    nt.links.new(tx.outputs["Color"], pr.inputs["Base Color"]); nt.links.new(tx.outputs["Alpha"], pr.inputs["Alpha"])
    pr.inputs["Roughness"].default_value = 0.32
    m.surface_render_method = "BLENDED"; m.use_backface_culling = False
    return m
M_SAILBODY = sail_material()
# luff sleeve: a tapered sock round the mast, faired into the film, cut out at the boom
M_SLEEVE = mat("LuffSleeve", (0.010, 0.33, 0.52, 1), 0.55)
M_SLEEVE2 = mat("LuffSleeveViolet", (0.055, 0.016, 0.42, 1), 0.55)
M_SLEEVE3 = mat("LuffSleeveDark", (0.012, 0.013, 0.018, 1), 0.7)
def sleeve(name, z0, z1, n):
    v, f, fm_ = [], [], []; K = 16
    for i in range(n + 1):
        z = z0 + (z1 - z0) * i / n; c = mast_pt(z); w = 1 - 0.35 * z / LUFF
        for j in range(K):
            a = 2 * math.pi * j / K; ca, sa = math.cos(a), math.sin(a)
            back = max(0.0, -ca)                                              # teardrop: round in front, drawn out aft
            v.append((c.x + 0.033 * w * sa * (1 - 0.80 * back ** 1.5), c.y + 0.033 * w * ca - 0.085 * w * back ** 1.4, c.z))
    for i in range(n):
        zz = z0 + (z1 - z0) * (i + .5) / n
        for j in range(K):
            f.append((i * K + j, i * K + (j + 1) % K, (i + 1) * K + (j + 1) % K, (i + 1) * K + j))
            fm_.append(2 if zz < 0.42 or i in (0, n - 1) else 1 if zz > 3.70 else 0)
    o = mesh_obj(name, v, f, [M_SLEEVE, M_SLEEVE2, M_SLEEVE3], fm_); o.parent = rig
sleeve("SleeveLow", 0.17, BOOMH - 0.13, 14); sleeve("SleeveHigh", BOOMH + 0.15, LUFF - 0.03, 40)
lathe("MastCap", [(0.026, -0.05), (0.024, 0.0), (0.010, 0.022), (0.001, 0.024)], M_GRIP, at=tuple(mast_pt(LUFF - 0.02))).parent = rig
sail = mesh_obj("Sail", sv, sf, [M_SAILBODY], sm); sail.parent = rig
uvl = sail.data.uv_layers.new(name="UVMap")
for lp in sail.data.loops: uvl.data[lp.index].uv = suv[lp.vertex_index]
# battens (5, as on the 6.2): violet tubes, the top ones shorter
bv, bf, buv = [], [], []
for vb, u1 in ((0.14, 1.0), (0.33, 1.0), (0.52, 1.0), (0.70, 1.0), (0.87, 1.0)):
    base = len(bv); n = 26; K = 6
    for j in range(n + 1):
        u_ = 0.03 + (u1 - 0.025) * j / n; p = sail_point(min(1, u_), vb); r = 0.0065 - 0.002 * j / n
        bv += [tuple(p + Vector((r * 1.1 * math.cos(2 * math.pi * k / K), 0, r * math.sin(2 * math.pi * k / K)))) for k in range(K)]; buv += [(min(1, u_), vb)] * K
    for j in range(n):
        for k in range(K): bf.append((base + j * K + k, base + j * K + (k + 1) % K, base + (j + 1) * K + (k + 1) % K, base + (j + 1) * K + k))
batt = mesh_obj("Battens", bv, bf, [M_BATTEN]); batt.parent = rig
# battens joined into the sail so the shape keys move them too
bpy.ops.object.select_all(action="DESELECT"); batt.select_set(True); sail.select_set(True)
bpy.context.view_layer.objects.active = sail; bpy.ops.object.join()
# shape keys: "flutter" / "flutter2" (a leech ripple in two phases a quarter wave apart: together they make it travel),
# "power" (a gust: fuller, the head twisting off to leeward) and "flip" (camber on the other side, after a tack or a jibe)
sail.shape_key_add(name="Basis"); keys_ = {k: sail.shape_key_add(name=k) for k in ("flutter", "flip", "flutter2", "power")}
for k, v in enumerate(sail.data.vertices):
    co = v.co.copy(); keys_["flip"].data[k].co = Vector((-co.x, co.y, co.z))
    u_, v_ = (k % (NU + 1)) / NU, (k // (NU + 1)) / NV
    if k >= len(sv): u_, v_ = buv[k - len(sv)]        # battens follow the film they sit on
    amp = 0.034 * u_ ** 3.5 * (0.35 + 0.65 * v_)
    chord = (luff_c(v_) - leech_c(v_)).length
    keys_["flutter"].data[k].co = co + Vector((amp * math.sin(v_ * 24 - u_ * 3), 0, 0))
    keys_["flutter2"].data[k].co = co + Vector((amp * math.cos(v_ * 24 - u_ * 3), 0, 0))
    keys_["power"].data[k].co = co + Vector((0.35 * camber(u_, v_) * chord + 0.9 * twist(u_, v_), 0.02 * v_ ** 2 * u_, 0))
# boom (wishbone): two arms from the mast at BOOMH to the clew, spread 0.26
BAR_R = 0.0155                                   # what the hands close on
def boom_pt(t, side):
    p = mast_pt(BOOMH).lerp(Vector((0, -BOOM, BOOMH + 0.08)), t)
    return p + Vector((side * 0.27 * math.sin(math.pi * t) ** 0.75, 0, 0.02 * math.sin(math.pi * t)))
for side, nm in ((-1, "BoomWindward"), (1, "BoomLeeward")):
    bv2, bf2, bm2 = [], [], []
    N, K = 44, 10
    for i in range(N + 1):
        c = boom_pt(i / N, side); R = BAR_R if i / N < 0.70 else 0.0135          # EVA grip in front, bare tube aft
        for j in range(K):
            a = 2 * math.pi * j / K; bv2.append((c.x + R * math.cos(a), c.y, c.z + R * math.sin(a)))
    for i in range(N):
        for j in range(K):
            bf2.append((i * K + j, i * K + (j + 1) % K, (i + 1) * K + (j + 1) % K, (i + 1) * K + j)); bm2.append(0 if (i + .5) / N < 0.70 else 1)
    ob = mesh_obj(nm, bv2, bf2, [M_GRIP, M_BOOM], bm2); ob.parent = rig
# boom head + harness lines
def tube(name, a, b, r, m_):
    a, b = Vector(a), Vector(b); d = b - a; q = d.to_track_quat("Z", "Y")
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=r, depth=d.length, location=(a + b) / 2, rotation=q.to_euler())
    o = bpy.context.active_object; o.name = name; o.data.materials.append(m_); return o
bp = mast_pt(BOOMH); be = boom_pt(1, 1)
for nm, a, b, r, m_ in (("BoomHead", bp + Vector((0, 0.045, 0)), bp + Vector((0, -0.075, 0.004)), 0.036, M_GRIP),
                        ("BoomLever", bp + Vector((0.030, 0.03, 0.012)), bp + Vector((0.040, -0.09, 0.012)), 0.009, M_ORANGE),
                        ("BoomTail", be + Vector((-0.035, 0.0, 0)), be + Vector((0.035, 0.0, 0)), 0.018, M_GRIP),
                        ("Outhaul", be, sail_point(1, 0.012), 0.004, M_WHITE)):
    o = tube(nm, a, b, r, m_); o.parent = rig
# harness line anchors on the windward wishbone arm: the game draws the line to the rider's hook (or hanging)
HARNESS = True
for nm, t0 in (("LineFwd", 0.29), ("LineAft", 0.43)):
    e = bpy.data.objects.new(nm, None); sc.collection.objects.link(e); e.parent = rig; e.location = boom_pt(t0, -1); e.empty_display_size = 0.03

def rig_matrix(lean, rake, sheet):
    return Matrix.Translation(MAST_FOOT) @ Matrix.Rotation(lean, 4, "Y") @ Matrix.Rotation(rake, 4, "X") @ Matrix.Rotation(sheet, 4, "Z")



def rig_pose_matrix(a, b, w, g):
    return rig_matrix(math.radians(g("rlean")), math.radians(g("rake")), math.radians(g("sheet")))

RIG_GIVE = 0.5                                   # half the reach comes from the rig, pulled to windward
def give_rig(d):
    """Tilt the rig round the mast foot so the boom moves about d (board frame) across the board."""
    th = d.x / BOOMH
    rig.matrix_basis = Matrix.Translation(MAST_FOOT) @ Matrix.Rotation(th, 4, "Y") @ Matrix.Translation(-MAST_FOOT) @ rig.matrix_basis

def grip_local(h):
    """Hand hold in rig space: (point, bar/pole direction, kind)."""
    if h[0] == "boom":
        return boom_pt(h[1], h[2]), boom_pt(min(1, h[1] + 0.01), h[2]) - boom_pt(max(0, h[1] - 0.01), h[2]), "bar"
    return mast_pt(h[1]) + Vector((0, 0.03, 0)), Vector((0, 0, 1)), "pole"
