# 005 character generator (style: specs/005-own-characters/style-guide.md, values: style.json). Run: see scripts/characters/README.md
# Body and hair are signed distance fields (smooth unions of round cones and ellipsoids) meshed with marching cubes, so the
# surface is one seamless piece; the body is skinned with automatic weights to a 21-bone rig; eyes have eyeballs, irises,
# lids with a blink shape key; ambient occlusion is baked into vertex colours. Blender Z-up, front -Y, metres (x2 at export).
# Parts share the rig and are merged into one mesh at runtime (research R3): one file characters.glb holds the meshes body (body and
# face), hair-N (one per hair style) and the clips. Vertex colour R = slot index (style.json "slots", index * slotStep / 255),
# G = ambient occlusion term, B = pattern weight (blush on skin, sheen on hair). Colours are uniforms, so every look shares the files.
import bpy, bmesh, json, math, os, subprocess, sys
import numpy as np
from mathutils import Vector, Matrix, Euler
from skimage.measure import marching_cubes

OUTDIR = sys.argv[1]
UNITS = 2.0
TARGET_BODY_TRIS = int(os.environ.get('BODY_TRIS', 5200))
TARGET_HAIR_TRIS = int(os.environ.get('HAIR_TRIS', 1400))
STYLE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'style.json')))
SLOT = {n: i for i, n in enumerate(STYLE['slots'])}
def slot_r(name): return SLOT[name] * STYLE['slotStep'] / 255

# ---------------------------------------------------------------- proportions (3.3 heads, 1.55 m)
Z = STYLE['proportions']['z']
SH = np.array([STYLE['proportions']['shoulderWidth'] / 2, 0.0, Z['shoulder']])
ARM_DOWN = math.radians(STYLE['proportions']['arm']['downDeg'])  # A-pose below horizontal (clear of the torso for clean weights)
def arm_pt(side, dist):
    d = np.array([math.cos(ARM_DOWN) * side, 0.0, -math.sin(ARM_DOWN)])
    return SH * np.array([side, 1, 1]) + d * dist
UA, FA, HL = (STYLE['proportions']['arm'][k] for k in ('upper', 'fore', 'hand'))
HIPX = 0.085

# ---------------------------------------------------------------- SDF primitives (numpy, p: (N,3))
def sd_round_cone(p, a, b, ra, rb):
    a, b = np.asarray(a, float), np.asarray(b, float); ba = b - a; L2 = ba @ ba
    t = np.clip(((p - a) @ ba) / L2, 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ba), axis=1) - (ra + t * (rb - ra))
def sd_ellipsoid(p, c, r, rot=None):
    q = p - np.asarray(c, float)
    if rot is not None: q = q @ np.asarray(rot).T
    r = np.asarray(r, float); k0 = np.linalg.norm(q / r, axis=1); k1 = np.linalg.norm(q / (r * r), axis=1)
    return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
def sd_box(p, c, half, rr):
    q = np.abs(p - np.asarray(c, float)) - (np.asarray(half, float) - rr)
    return np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(np.max(q, axis=1), 0) - rr
def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
# Each primitive: (group, fn(p) -> d). Groups drive colour regions and the smooth-union blend width.
def body_prims():
    P = []
    add = lambda g, f: P.append((g, f))
    # head: skull, cheeks/jaw, nose, ears; neck
    add('head', lambda p: sd_ellipsoid(p, (0, 0.005, Z['head']), (0.168, 0.162, 0.185)))
    add('head', lambda p: sd_ellipsoid(p, (0, -0.03, Z['head'] - 0.085), (0.132, 0.118, 0.088)))
    for s in (1, -1):
        add('head', lambda p, s=s: sd_ellipsoid(p, (s * 0.075, -0.098, Z['head'] - 0.07), (0.06, 0.05, 0.05)))  # cheeks
    add('head', lambda p: sd_ellipsoid(p, (0, -0.16, Z['head'] - 0.055), (0.013, 0.016, 0.017)))
    for s in (1, -1):
        add('head', lambda p, s=s: sd_ellipsoid(p, (s * 0.163, 0.01, Z['head'] - 0.03), (0.022, 0.034, 0.046)))
    add('neck', lambda p: sd_round_cone(p, (0, 0.012, Z['neck'] - 0.03), (0, 0.0, Z['chin'] + 0.05), 0.07, 0.062))
    add('torso', lambda p: sd_ellipsoid(p, (0, 0.02, Z['shoulder'] + 0.005), (0.12, 0.07, 0.05)))  # trapezius
    # torso: chest (with a bit of pectoral width), belly, pelvis; deltoids
    add('torso', lambda p: sd_ellipsoid(p, (0, 0.0, Z['chest']), (0.155, 0.1, 0.12)))
    add('torso', lambda p: sd_ellipsoid(p, (0, 0.005, Z['waist']), (0.122, 0.088, 0.1)))
    add('pelvis', lambda p: sd_ellipsoid(p, (0, 0.005, Z['hip'] + 0.025), (0.135, 0.096, 0.085)))
    for s in (1, -1):
        add('torso', lambda p, s=s: sd_ellipsoid(p, (s * 0.148, 0.0, Z['shoulder'] - 0.01), (0.058, 0.06, 0.055)))
        # arms
        a0, a1, a2, a3 = arm_pt(s, 0.0), arm_pt(s, UA), arm_pt(s, UA + FA), arm_pt(s, UA + FA + HL)
        add(f'uarm{s}', lambda p, a0=a0, a1=a1: sd_round_cone(p, a0, a1, 0.05, 0.04))
        add(f'farm{s}', lambda p, a1=a1, a2=a2: sd_round_cone(p, a1, a2, 0.041, 0.034))
        # wrapped fist: a rounded block with a thumb ridge
        hc = (a2 + a3) / 2
        add(f'hand{s}', lambda p, hc=hc: sd_box(p, hc, (0.049, 0.044, 0.056), 0.032))
        add(f'hand{s}', lambda p, a2=a2, s=s: sd_round_cone(p, a2 + np.array([0, -0.03, -0.01]), a2 + np.array([0, -0.045, -0.055]), 0.017, 0.015))
        # legs
        h, k, an = np.array([s * HIPX, 0.0, Z['hip']]), np.array([s * 0.088, -0.008, Z['knee']]), np.array([s * 0.09, 0.005, Z['ankle']])
        add(f'thigh{s}', lambda p, h=h, k=k: sd_round_cone(p, h, k, 0.078, 0.056))
        add(f'shin{s}', lambda p, k=k, an=an: sd_round_cone(p, k, an, 0.054, 0.038))
        add(f'shin{s}', lambda p, k=k: sd_ellipsoid(p, k + np.array([0, 0.03, -0.09]), (0.045, 0.045, 0.08)))  # calf
        # chunky sneaker: toe box, heel, sole
        f0 = np.array([s * 0.09, 0.0, 0.0]); S_ = 1.22
        add(f'foot{s}', lambda p, f0=f0, S_=S_: sd_ellipsoid(p, f0 + np.array([0, -0.06, 0.05]) * S_, np.array((0.052, 0.085, 0.045)) * S_))
        add(f'foot{s}', lambda p, f0=f0, S_=S_: sd_ellipsoid(p, f0 + np.array([0, 0.035, 0.06]) * S_, np.array((0.048, 0.055, 0.05)) * S_))
        add(f'foot{s}', lambda p, f0=f0, S_=S_: sd_box(p, f0 + np.array([0, -0.025, 0.02]), np.array((0.058, 0.13, 0.02)) * S_, 0.018))
    return P

BLEND = dict(head=0.035, neck=0.05, torso=0.06, pelvis=0.06)
def blend_k(g):
    for k, v in BLEND.items():
        if g.startswith(k): return v
    if g.startswith('hand') or g.startswith('foot'): return 0.02
    return 0.035

def eye_socket(p):  # carve shallow sockets so the eyeballs sit in the face
    d = None
    for s in (1, -1):
        e = sd_ellipsoid(p, (s * 0.064, -0.128, Z['head'] - 0.012), (0.04, 0.026, 0.05))
        d = e if d is None else np.minimum(d, e)
    return d

def field_body(p, keep=False):
    prims = body_prims()
    d = None; dist = []
    for g, f in prims:
        di = f(p)
        if keep: dist.append(di)
        d = di if d is None else smin(d, di, blend_k(g))
    d = smax(d, -eye_socket(p), 0.012)
    return d, prims, (np.stack(dist, 1) if keep else None)

# hair: a cap over the skull, cut above the brow line, with swept spikes and a fringe
HAIR_C = np.array([0, 0.025, Z['head'] + 0.04])
RCAP = np.array([0.176, 0.174, 0.182])
def on_scalp(theta, phi, lift=0.0):
    n = np.array([math.sin(theta) * math.sin(phi), -math.sin(theta) * math.cos(phi), math.cos(theta)])
    return HAIR_C + n * (RCAP * 1.04 + lift)
def hair_locks(style):
    L = []
    def lock(t0, p0, t1, p1, r0, lift, rise=0.0):
        # a lock lying on the scalp from (t0, p0) to (t1, p1); its tip lifts off by `lift` (a flick)
        pts = [on_scalp(t0 + (t1 - t0) * t, p0 + (p1 - p0) * t, lift * t ** 2 + rise * math.sin(math.pi * t)) for t in (0, 0.35, 0.7, 1.0)]
        rs = [r0, r0 * 0.95, r0 * 0.7, 0.005]
        for i in range(3): L.append((pts[i], pts[i + 1], rs[i], rs[i + 1]))
    PI = math.pi
    def crown(scale=1.0):  # crown spikes, up and back: the silhouette signature every style keeps (style guide)
        for ph, t1, lf in ((-0.4, 0.95, 0.15), (0.35, 0.9, 0.16), (0.0, 1.15, 0.12), (-0.9, 1.2, 0.1), (0.85, 1.15, 0.1)):
            lock(0.1, PI + ph, t1, PI + ph * 1.4, 0.05, lf * scale, 0.025)
    if style == 'swept':  # v2: top to back fanned, sides behind the ears, a fringe swept to the side
        for i, ph in enumerate(np.linspace(-0.9, 0.9, 7)):
            lock(0.25, PI + ph * 0.4, 1.95 + 0.12 * (i % 2), PI + ph * 1.1, 0.052, 0.05 + 0.02 * (i % 3), 0.012)
        for sx in (1, -1):
            lock(0.6, sx * 1.1, 1.75, sx * 1.55, 0.045, 0.03, 0.01)
            lock(0.7, sx * 1.6, 1.85, sx * 2.0, 0.045, 0.04, 0.01)
            lock(0.5, sx * 2.1, 1.8, sx * 2.5, 0.05, 0.05, 0.012)
        for ph, t1 in ((-0.78, 1.38), (-0.5, 1.52), (-0.2, 1.44), (0.1, 1.56), (0.4, 1.42), (0.7, 1.5)):
            lock(0.3, ph * 0.45 - 0.35, t1, ph + 0.28, 0.032, 0.018, 0.022)
        crown()
    elif style == 'crop':  # short and close, a short upswept fringe
        for i, ph in enumerate(np.linspace(-0.9, 0.9, 7)):
            lock(0.3, PI + ph * 0.4, 1.7, PI + ph * 1.05, 0.05, 0.015, 0.008)
        for sx in (1, -1):
            lock(0.6, sx * 1.2, 1.55, sx * 1.6, 0.045, 0.01, 0.006)
            lock(0.6, sx * 2.0, 1.6, sx * 2.3, 0.045, 0.015, 0.006)
        for ph in (-0.5, -0.17, 0.17, 0.5):
            lock(0.5, ph * 0.8, 1.15, ph * 0.9, 0.034, 0.025, 0.008)
        crown(1.2)
    elif style == 'tail':  # pulled back tight into a high tail
        for i, ph in enumerate(np.linspace(-1.2, 1.2, 9)):
            lock(0.9, ph * 1.0, 1.25, PI + ph * 0.12, 0.045, 0.0, 0.004)
        for sx in (1, -1):
            lock(1.1, sx * 1.35, 1.35, sx * 2.6, 0.045, 0.0, 0.004)
        for ph, t1 in ((-0.45, 1.42), (0.45, 1.45)):  # two loose strands framing the face
            lock(0.6, ph, t1, ph * 1.5, 0.028, 0.02, 0.01)
        knot = on_scalp(1.25, PI, 0.02)
        L.append((knot, knot + np.array([0, 0.05, -0.01]), 0.05, 0.045))
        tail = [knot + np.array([0, 0.05, -0.01]), knot + np.array([0, 0.12, -0.08]), knot + np.array([0, 0.15, -0.2]), knot + np.array([0, 0.13, -0.3])]
        for (a, b), (ra, rb) in zip(zip(tail, tail[1:]), ((0.05, 0.055), (0.055, 0.04), (0.04, 0.008))):
            L.append((a, b, ra, rb))
        crown(0.6)
    elif style == 'spiky':  # tall spikes swept up and back
        for i, ph in enumerate(np.linspace(-1.0, 1.0, 6)):
            lock(0.3, PI + ph * 0.5, 1.45, PI + ph * 1.2, 0.055, 0.14 + 0.03 * (i % 2), 0.02)
        for sx in (1, -1):
            lock(0.6, sx * 1.3, 1.6, sx * 1.7, 0.05, 0.08, 0.012)
            lock(0.6, sx * 2.1, 1.6, sx * 2.5, 0.05, 0.1, 0.012)
        for ph, t1 in ((-0.55, 1.2), (-0.15, 1.3), (0.25, 1.22), (0.6, 1.3)):
            lock(0.4, ph * 0.5, t1, ph * 0.9, 0.04, 0.09, 0.015)
        crown(1.6)
    elif style == 'bob':  # rounded, down to the jaw, a full straight fringe
        for i, ph in enumerate(np.linspace(-1.0, 1.0, 8)):
            lock(0.25, PI + ph * 0.4, 2.15, PI + ph * 1.05, 0.058, 0.025, 0.018)
        for sx in (1, -1):
            lock(0.5, sx * 1.15, 2.2, sx * 1.35, 0.058, 0.03, 0.02)
            lock(0.5, sx * 1.7, 2.3, sx * 1.85, 0.058, 0.035, 0.02)
            lock(0.4, sx * 2.3, 2.25, sx * 2.5, 0.058, 0.03, 0.02)
        for ph in np.linspace(-0.75, 0.75, 7):
            lock(0.35, ph * 0.6, 1.5, ph * 1.05, 0.034, 0.012, 0.022)
        crown(0.7)
    else:
        raise ValueError(style)
    return L

def field_hair(p, style):
    H = Z['head']
    cap = sd_ellipsoid(p, HAIR_C, (0.178, 0.176, 0.184))
    hairline = (H + 0.075 - p[:, 2]) - 1.3 * np.clip(p[:, 1] + 0.02, 0, None)
    d = smax(cap, hairline, 0.03)
    for a, b, ra, rb in hair_locks(style):
        d = smin(d, sd_round_cone(p, a, b, ra, rb), 0.008)
    return d

def mesh_from_field(fn, lo, hi, step):
    xs, ys, zs = (np.arange(lo[i], hi[i], step) for i in range(3))
    G = np.stack(np.meshgrid(xs, ys, zs, indexing='ij'), -1).reshape(-1, 3)
    out = fn(G); d = out[0] if isinstance(out, tuple) else out
    vol = d.reshape(len(xs), len(ys), len(zs))
    v, f, n, _ = marching_cubes(vol, 0.0, spacing=(step, step, step))
    return v + np.array(lo), f

# ---------------------------------------------------------------- build
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
col = scene.collection

def to_object(name, v, f):
    me = bpy.data.meshes.new(name); me.from_pydata(v.tolist(), [], f[:, ::-1].tolist()); me.update()
    o = bpy.data.objects.new(name, me); col.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    return o

def select_only(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

def decimate(o, target):
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    select_only(o)
    m = o.modifiers.new('dec', 'DECIMATE'); m.ratio = min(1.0, target / max(tris, 1)); m.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier='dec')
    m = o.modifiers.new('cs', 'CORRECTIVE_SMOOTH'); m.iterations = 4; m.smooth_type = 'LENGTH_WEIGHTED'; m.use_only_smooth = True
    bpy.ops.object.modifier_apply(modifier='cs')

# body
bv, bf = mesh_from_field(field_body, (-0.52, -0.25, -0.01), (0.52, 0.2, 1.53), 0.006)  # above the skull top (head + 0.185), so the crown is closed
body = to_object('Body', bv, bf)
decimate(body, TARGET_BODY_TRIS)

# hems: cut the surface with exact planes first, so every colour edge is a clean line, then colour each face by its side of the cut
def unit(v): v = np.asarray(v, float); return v / np.linalg.norm(v)
CUTS = {}
for s_ in (1, -1):
    ad = unit(arm_pt(s_, 1) - arm_pt(s_, 0))
    CUTS[f'sleeve{s_}'] = (('uarm',), arm_pt(s_, 0.12), ad, s_)
    CUTS[f'wrap{s_}'] = (('farm',), arm_pt(s_, UA + FA - 0.055), ad, s_)
    th0, th1 = np.array([s_ * HIPX, 0, Z['hip']]), np.array([s_ * 0.088, -0.008, Z['knee']])
    CUTS[f'hem{s_}'] = (('thigh',), th1 + unit(th0 - th1) * 0.11, unit(th1 - th0), s_)
    CUTS[f'sock{s_}'] = (('shin',), np.array([s_ * 0.09, 0, Z['ankle'] + 0.06]), np.array([0, 0, 1.0]), s_)
    CUTS[f'shoe{s_}'] = (('shin', 'foot'), np.array([s_ * 0.09, 0, Z['ankle'] + 0.012]), unit([0, -0.35, 1.0]), s_)
    CUTS[f'sole{s_}'] = (('foot',), np.array([s_ * 0.09, 0, 0.038]), np.array([0, 0, 1.0]), s_)
    # neckline sides (rising toward the neck) and the armhole: straight edges where a nearest-part rule would leave steps
    CUTS[f'neck{s_}'] = (('torso', 'neck', 'uarm'), np.array([s_ * 0.10, 0, Z['neck'] - 0.012]), unit([-s_, 0, 1.4]), s_)
    CUTS[f'arm{s_}'] = (('torso', 'uarm'), np.array([s_ * 0.14, 0, Z['shoulder']]), unit([s_, 0, 0.3]), s_)
CUTS['waist'] = (('pelvis', 'torso'), np.array([0, 0, Z['waist'] - 0.035]), np.array([0, 0, 1.0]), 0)
CUTS['collar'] = (('torso', 'neck'), np.array([0, 0, Z['neck'] - 0.012]), unit([0, -0.35, 1.0]), 0)
CUTS['zipL'] = (('torso',), np.array([0.013, 0, 0]), np.array([1.0, 0, 0]), 0)
CUTS['zipR'] = (('torso',), np.array([-0.013, 0, 0]), np.array([1.0, 0, 0]), 0)
def side_of(c, key): _, pt, n, _ = CUTS[key]; return float((np.asarray(c) - pt) @ n)
def nearest_groups(me):
    cs = np.array([p.center[:] for p in me.polygons]); _, prims, D = field_body(cs, keep=True)
    return cs, [prims[i][0] for i in np.argmin(D, 1)]
me = body.data
for key, (prefixes, pt, n, sx) in CUTS.items():
    cs, groups = nearest_groups(me)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
    def ok(g, c):
        if key in ('collar', 'waist'): return c[2] > Z['hip'] - 0.05 and abs(c[0]) < 0.22  # whole torso band: no stepped edge between groups
        if sx and g in ('torso', 'neck') and (1 if c[0] > 0 else -1) != sx: return False
        if key.startswith('neck') and c[2] < Z['shoulder'] - 0.06: return False
        if key.startswith('arm') and c[2] < (Z['chest'] - 0.06 if g == 'torso' else Z['shoulder'] - 0.06): return False
        if not any(g.startswith(pf) for pf in prefixes): return False
        if sx and g not in ('torso', 'pelvis', 'neck') and (-1 if g.endswith('-1') else 1) != sx: return False  # 'thigh-1' also ends in '1'
        if key.startswith('zip') and not (c[1] < -0.06 and c[2] > Z['waist'] - 0.05): return False
        return True
    faces = [bm.faces[i] for i, (g, c) in enumerate(zip(groups, cs)) if ok(g, c)]
    geom = list({e for f in faces for e in f.edges}) + faces + list({v for f in faces for v in f.verts})
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=Vector(pt.tolist()), plane_no=Vector(n.tolist()), dist=0.0005)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(me); bm.free()
centers, nearest = nearest_groups(me)
def region(g, c):
    x, y, z = c; s_ = 1 if x > 0 else -1
    if g == 'head': return 'skin'
    if g in ('neck', 'torso') or g.startswith('uarm'):
        if side_of(c, 'collar') > 0 and side_of(c, 'neck1') > 0 and side_of(c, 'neck-1') > 0: return 'skin'
    if g == 'neck': return 'top'
    armhole = z > Z['chest'] - 0.06 and side_of(c, f'arm{s_}') > 0
    if g in ('torso', 'pelvis'):
        if side_of(c, 'waist') < 0: return 'bottom'
        if side_of(c, 'zipL') < 0 and side_of(c, 'zipR') > 0 and y < -0.06 and z > Z['waist'] - 0.05: return 'zip'
        return 'sleeveHi' if armhole else 'top'
    # sleeveHi, sleeveLo, forearm and zip are zones: the look's top shape picks their colour (style.json topShapes)
    if g.startswith('uarm'):  # the shoulder cap inside the armhole is the body of the top; the rest of the arm is sleeve or skin
        if z > Z['shoulder'] - 0.06 and side_of(c, f'arm{s_}') < 0: return 'top'
        return 'sleeveHi' if side_of(c, f'sleeve{s_}') < 0 else 'sleeveLo'
    if g.startswith('farm'): return 'glove' if side_of(c, f'wrap{s_}') > 0 else 'forearm'
    if g.startswith('hand'): return 'glove'
    if g.startswith('thigh'): return 'bottom' if side_of(c, f'hem{s_}') < 0 else 'skin'
    if g.startswith('shin') or g.startswith('foot'):
        if side_of(c, f'sole{s_}') < 0: return 'sole'
        if side_of(c, f'shoe{s_}') < 0: return 'shoe'
        return 'top2' if side_of(c, f'sock{s_}') < 0 else 'skin'
    return 'skin'
regions = [region(g, c) for g, c in zip(nearest, centers)]
# cloth sits a few millimetres proud of the skin, so hems read as an edge (only zones that are cloth in every top shape)
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bm.verts.ensure_lookup_table()
push = np.zeros(len(bm.verts))
for fi, r in enumerate(regions):
    if r in ('top', 'zip', 'bottom', 'glove'):
        for v in bm.faces[fi].verts: push[v.index] = 0.004
for v in bm.verts: v.co += v.normal * push[v.index]
bm.to_mesh(me); bm.free()

def paint(o, face_regions):
    # R: the slot, the same on every corner of a face (the exporter splits vertices only where it changes); G and B are set later per vertex
    m = o.data
    attr = m.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for fi, poly in enumerate(m.polygons):
        r = slot_r(face_regions[fi] if isinstance(face_regions, list) else face_regions)
        for li in poly.loop_indices:
            attr.data[li].color = (r, 1.0, 0.0, 1.0)
paint(body, regions)
def set_pattern(o, weight):  # B channel: weight(vertex) per vertex, so corners of one vertex agree
    m = o.data; col = m.color_attributes['Col']
    w = [weight(v) for v in m.vertices]
    for li, l in enumerate(m.loops):
        c = col.data[li].color; col.data[li].color = (c[0], c[1], w[l.vertex_index], 1.0)
skin_verts = {m_v for poly in body.data.polygons if regions[poly.index] == 'skin' for m_v in poly.vertices}
def blush(v):  # cheeks: a soft pink patch (the client blends toward the fixed blush colour by B)
    if v.index not in skin_verts: return 0.0
    co = np.array(v.co[:]); w = 0.0
    for s_ in (1, -1):
        cc = np.array([s_ * 0.078, -0.135, Z['head'] - 0.068])
        w = max(w, max(0.0, 1 - np.linalg.norm((co - cc) / np.array([0.035, 0.03, 0.022]))) ** 1.5 * 0.5)
    return w
set_pattern(body, blush)

# hair, one object per style: B is the sheen band (blend toward white), the depth term darkens inner surfaces and is folded into G after the bake
hairs, hair_depth = {}, {}
for style in STYLE['hairStyles']:
    hv, hf = mesh_from_field(lambda p, style=style: field_hair(p, style), (-0.34, -0.34, Z['head'] - 0.42), (0.34, 0.5, Z['top'] + 0.2), 0.004)
    o = to_object(f'Hair-{style}', hv, hf)
    decimate(o, TARGET_HAIR_TRIS)
    paint(o, 'hair')
    def sheen(v):
        dz = v.co.z - (Z['head'] + 0.115)
        return max(0.0, 1 - abs(dz) / 0.022) * max(0.0, -v.normal.y * 0.6 + v.normal.z * 0.4) * 0.45
    set_pattern(o, sheen)
    hair_depth[o.name] = [0.78 + 0.3 * min(np.linalg.norm(np.array(v.co[:]) - HAIR_C) / 0.24, 1.0) for v in o.data.vertices]  # tips lighter
    hairs[style] = o

# eyes: eyeball (white), iris (colour), pupil (ink), highlight; brows; upper lid with lash line; mouth
parts = []
def prim_sphere(name, loc, r, scale, colr, seg=16, rings=10, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = scale
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    if FRONT_ONLY:  # the back half is inside the head
        bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > 1e-4], context='VERTS'); bm.to_mesh(o.data); bm.free()
    paint(o, colr); parts.append(o); return o
FRONT_ONLY = False
EZ = Z['head'] - 0.012
FRONT_ONLY = True
def mark(o, group): g = o.vertex_groups.new(name=group); g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
for s in (1, -1):
    ex = s * 0.064
    eye = []
    eye.append(prim_sphere(f'white{s}', (ex, -0.1440, EZ), 1.0, (0.036, 0.012, 0.046), 'white', seg=16, rings=10))
    eye.append(prim_sphere(f'irisrim{s}', (ex - s * 0.003, -0.1515, EZ - 0.004), 1.0, (0.0285, 0.006, 0.0365), 'irisdark', seg=14, rings=8))
    eye.append(prim_sphere(f'iris{s}', (ex - s * 0.003, -0.1525, EZ - 0.006), 1.0, (0.0235, 0.006, 0.030), 'eye', seg=14, rings=8))
    eye.append(prim_sphere(f'pupil{s}', (ex - s * 0.003, -0.1555, EZ - 0.006), 1.0, (0.011, 0.004, 0.016), 'ink', seg=12, rings=8))
    eye.append(prim_sphere(f'hl{s}', (ex + s * 0.007, -0.1585, EZ + 0.012), 1.0, (0.0085, 0.003, 0.0095), 'white', seg=10, rings=6))
    eye.append(prim_sphere(f'hl2{s}', (ex - s * 0.011, -0.1575, EZ - 0.02), 1.0, (0.004, 0.002, 0.004), 'white', seg=8, rings=5))
    # lash line: the upper arc of a torus hugging the eye, thick at the outer corner
    bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=0.13, location=(ex, -0.150, EZ), rotation=(math.radians(90), 0, 0), major_segments=28, minor_segments=5)
    lash = bpy.context.object; lash.name = f'lash{s}'
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
    bm = bmesh.new(); bm.from_mesh(lash.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < 0.25], context='VERTS')
    for v in bm.verts:  # flattened against the face
        v.co.y *= 0.25
    bm.to_mesh(lash.data); bm.free()
    lash.scale = (0.04, 1, 0.05); bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    paint(lash, 'lash'); parts.append(lash); eye.append(lash)
    for o in eye:
        mark(o, '_noao'); mark(o, f'_eye{s}')
    lash['eye_centre'] = (ex, -0.1440, EZ)
    # brow: a short tapered stroke, angled up and out
    bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.013, radius2=0.004, depth=0.064, location=(ex + s * 0.006, -0.1360, EZ + 0.074), rotation=(0, math.radians(90 - s * 8), 0))
    o = bpy.context.object; o.name = f'brow{s}'; o.scale = (1, 0.55, 1); bpy.ops.object.transform_apply(scale=True, rotation=True)
    paint(o, 'hair'); parts.append(o)
# mouth: a small curved stroke, set slightly into the face
bpy.ops.mesh.primitive_torus_add(major_radius=0.026, minor_radius=0.0045, location=(0, -0.149, Z['head'] - 0.108), rotation=(math.radians(90), 0, 0), major_segments=14, minor_segments=4)
mouth = bpy.context.object; mouth.name = 'mouth'
bm = bmesh.new(); bm.from_mesh(mouth.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > -0.006], context='VERTS'); bm.to_mesh(mouth.data); bm.free()
mouth.scale = (1, 1, 0.8); bpy.ops.object.transform_apply(scale=True)
paint(mouth, 'mouth'); parts.append(mouth)

# ---------------------------------------------------------------- final scale (the room shows avatars at 0.5)
for o in [body] + list(hairs.values()) + parts:
    select_only(o); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.transform(Matrix.Scale(UNITS, 4))
    if 'eye_centre' in o: o['eye_centre'] = [c * UNITS for c in o['eye_centre']]
# ---------------------------------------------------------------- rig
def v3(a): return Vector([float(x) * UNITS for x in a])
BONES = {
    'hips': ((0, 0, Z['hip'] + 0.02), (0, 0, Z['waist']), None),
    'spine': ((0, 0, Z['waist']), (0, 0, Z['chest'] - 0.04), 'hips'),
    'chest': ((0, 0, Z['chest'] - 0.04), (0, 0, Z['neck'] - 0.02), 'spine'),
    'neck': ((0, 0, Z['neck'] - 0.02), (0, -0.005, Z['chin'] + 0.04), 'chest'),
    'head': ((0, -0.005, Z['chin'] + 0.04), (0, -0.005, Z['top']), 'neck'),
}
for side, s in (('L', 1), ('R', -1)):
    BONES[f'clavicle.{side}'] = ((s * 0.03, -0.01, Z['shoulder'] + 0.015), tuple(SH * [s, 1, 1]), 'chest')
    BONES[f'upperarm.{side}'] = (tuple(arm_pt(s, 0)), tuple(arm_pt(s, UA)), f'clavicle.{side}')
    BONES[f'forearm.{side}'] = (tuple(arm_pt(s, UA)), tuple(arm_pt(s, UA + FA)), f'upperarm.{side}')
    BONES[f'hand.{side}'] = (tuple(arm_pt(s, UA + FA)), tuple(arm_pt(s, UA + FA + HL)), f'forearm.{side}')
    BONES[f'thigh.{side}'] = ((s * HIPX, 0, Z['hip']), (s * 0.088, -0.008, Z['knee']), 'hips')
    BONES[f'shin.{side}'] = ((s * 0.088, -0.008, Z['knee']), (s * 0.09, 0.005, Z['ankle']), f'thigh.{side}')
    BONES[f'foot.{side}'] = ((s * 0.09, 0.005, Z['ankle']), (s * 0.09, -0.07, 0.03), f'shin.{side}')
    BONES[f'toe.{side}'] = ((s * 0.09, -0.07, 0.03), (s * 0.09, -0.13, 0.025), f'foot.{side}')
assert len(BONES) == 21 or len(BONES) == 22, len(BONES)

bpy.ops.object.armature_add(location=(0, 0, 0)); arm = bpy.context.object; arm.name = 'Rig'
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones; eb.remove(eb[0])
for name, (h, t, par) in BONES.items():
    b = eb.new(name); b.head = v3(h); b.tail = v3(t); b.roll = 0
    if par: b.parent = eb[par]; b.use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')

# automatic (heat) weights on the fused body only
bpy.ops.object.select_all(action='DESELECT'); body.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
used = {x.group for v in body.data.vertices for x in v.groups if x.weight > 0.01}
empty = [g.name for g in body.vertex_groups if g.index not in used]
print('empty groups (sampled):', empty)

# the face follows the head rigidly and joins the body; each hair is its own part on the same rig, also rigid to the head
def rigid_to_head(o):
    g = o.vertex_groups.new(name='head'); g.add(list(range(len(o.data.vertices))), 1.0, 'REPLACE')
for o in parts: rigid_to_head(o)
bpy.ops.object.select_all(action='DESELECT')
for o in [body] + parts: o.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body = bpy.context.object; body.name = 'Body'
for o in hairs.values():
    rigid_to_head(o); o.parent = arm
    mod = o.modifiers.new('Armature', 'ARMATURE'); mod.object = arm
for o in [body] + list(hairs.values()):
    for p in o.data.polygons: p.use_smooth = True

# ---------------------------------------------------------------- ambient occlusion into G, averaged per vertex
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 64
def bake_ao(o, others):
    # others: the parts that shade it (the body under the hair); the body is baked bare so every hair style fits it
    for x in [body] + list(hairs.values()): x.hide_render = x is not o and x not in others
    ao = o.data.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER')
    o.data.color_attributes.active_color = ao
    select_only(o)
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    n = len(o.data.vertices); s = np.zeros(n); c = np.zeros(n)
    for li, l in enumerate(o.data.loops): s[l.vertex_index] += ao.data[li].color[0]; c[l.vertex_index] += 1
    o.data.color_attributes.remove(o.data.color_attributes['AO'])
    o.data.color_attributes.active_color = o.data.color_attributes['Col']
    for x in [body] + list(hairs.values()): x.hide_render = False
    a = s / np.maximum(c, 1)
    edges = np.array([e.vertices[:] for e in o.data.edges])
    for _ in range(2):  # two neighbour-average passes: the bake's noise reads as streaks on light cloth
        acc = np.zeros(n); cnt = np.zeros(n)
        np.add.at(acc, edges[:, 0], a[edges[:, 1]]); np.add.at(acc, edges[:, 1], a[edges[:, 0]])
        np.add.at(cnt, edges[:, 0], 1); np.add.at(cnt, edges[:, 1], 1)
        a = 0.5 * a + 0.5 * acc / np.maximum(cnt, 1)
    return a
def set_g(o, g):
    col = o.data.color_attributes['Col']
    for li, l in enumerate(o.data.loops):
        cc = col.data[li].color; col.data[li].color = (cc[0], float(g[l.vertex_index]), cc[2], 1.0)
a = bake_ao(body, [])
noao = body.vertex_groups['_noao'].index
for v in body.data.vertices:
    if any(x.group == noao for x in v.groups): a[v.index] = 1.0  # eyes take no occlusion
set_g(body, a)
body.vertex_groups.remove(body.vertex_groups['_noao'])
for o in hairs.values():
    a = bake_ao(o, [body])
    # fold the depth term into the occlusion term: the client's k = 0.5 + 0.5 * G^0.8 (style guide), so solve G for k * depth
    k = np.minimum(1.0, (0.5 + 0.5 * a ** 0.8) * np.array(hair_depth[o.name]))
    set_g(o, np.clip((k - 0.5) / 0.5, 0, 1) ** (1 / 0.8))

# ---------------------------------------------------------------- blink shape key: squash each eye up into its lash line
body.shape_key_add(name='Basis')
blink = body.shape_key_add(name='Blink'); blink.value = 0.0
for sx in (1, -1):
    g = body.vertex_groups[f'_eye{sx}']
    cz = (EZ + 0.022) * UNITS
    for v in body.data.vertices:
        if any(x.group == g.index and x.weight > 0.5 for x in v.groups):
            co = v.co.copy(); co.z = cz + (co.z - cz) * 0.12; blink.data[v.index].co = co
    body.vertex_groups.remove(g)
for o in hairs.values():  # parts merge with the body at runtime, so they carry the same (still) morph target
    o.shape_key_add(name='Basis'); o.shape_key_add(name='Blink')

# ---------------------------------------------------------------- export: one file, every part on one skin, then the clips
# One file because meshopt bakes each file's position quantization into its skin; parts from different files would not line up.
# Clips keep only the channels that are keyed (every bone's rotation, the hips' location): sampling all of them tripled the JSON.
# Keep constant channels (keep_anim_armature): without them a bone that holds still in a clip keeps another clip's pose in three (a crouch with straight legs).
os.makedirs(OUTDIR, exist_ok=True)
def export(path, objs, animations=False):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_animations=animations, export_animation_mode='NLA_TRACKS',
                              export_texcoords=False, export_vertex_color='ACTIVE', export_yup=True, export_skins=True, export_morph=True,
                              export_morph_normal=False, export_materials='NONE', export_force_sampling=False, export_optimize_animation_size=True,
                              export_anim_single_armature=True, export_optimize_animation_keep_anim_armature=True,
                              export_def_bones=False)
body.name = 'body'
for i, o in enumerate(hairs.values()): o.name = f'hair-{i}'
tris = {o.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in [body] + list(hairs.values())}

# ---------------------------------------------------------------- poses and clips (world-space deltas per bone)
pb = arm.pose.bones
REST = {b.name: arm.data.bones[b.name].matrix_local.to_3x3() for b in pb}
PARENT = {n: v[2] for n, v in BONES.items()}
def world_rot(spec):  # spec: bone -> (x, y, z) degrees, world-axis rotation of that bone relative to its rest pose
    return {n: Euler([math.radians(a) for a in spec.get(n, (0, 0, 0))], 'XYZ').to_matrix() for n in BONES}
def apply_pose(spec, lift=0.0):
    W = world_rot(spec)
    # a bone's world delta composes its parent's; spec values are absolute world deltas, so remove the parent's part
    for n in BONES:
        par = PARENT[n]
        Wp = W[par] if par else Matrix.Identity(3)
        local = REST[n].inverted() @ Wp.inverted() @ W[n] @ REST[n]
        pb[n].rotation_mode = 'QUATERNION'; pb[n].rotation_quaternion = local.to_quaternion()
    pb['hips'].location = REST['hips'].inverted() @ Vector((0, 0, lift * UNITS))
def cumulative(spec):
    # convenience: write poses as local bends; this turns them into absolute world deltas down the chain
    out = {}
    def get(n):
        if n in out: return out[n]
        par = PARENT[n]
        Wp = get(par) if par else Matrix.Identity(3)
        v = spec.get(n, (0, 0, 0))
        if isinstance(v, tuple) and len(v) == 2 and v[0] == 'aim':  # absolute world direction for this bone
            rest_dir = (Vector(BONES[n][1]) - Vector(BONES[n][0])).normalized()
            cur = Wp @ rest_dir
            out[n] = cur.rotation_difference(Vector(v[1]).normalized()).to_matrix() @ Wp
        else:
            out[n] = Wp @ Euler([math.radians(a) for a in v], 'XYZ').to_matrix()
        return out[n]
    for n in BONES: get(n)
    return {n: tuple(math.degrees(a) for a in m.to_euler('XYZ')) for n, m in out.items()}

def clip(name, keys, fps=30):
    arm.animation_data_create()
    act = bpy.data.actions.new(name); arm.animation_data.action = act
    for f, spec, lift in keys:
        apply_pose(cumulative(spec), lift)
        for n in BONES:
            pb[n].keyframe_insert('rotation_quaternion', frame=f)
        pb['hips'].keyframe_insert('location', frame=f)
    tr = arm.animation_data.nla_tracks.new(); tr.name = name; tr.strips.new(name, 1, act)
    arm.animation_data.action = None

relax = {'upperarm.L': (0, 30, 0), 'upperarm.R': (0, -30, 0), 'forearm.L': (-14, 0, 0), 'forearm.R': (-14, 0, 0)}
def P(**kw):
    out = dict(relax)
    for k, v in kw.items(): out[k.replace('_', '.')] = v
    return out
def mirror(spec):
    out = {}
    for k, v in spec.items():
        k2 = k.replace('.L', '.X').replace('.R', '.L').replace('.X', '.R')
        out[k2] = ('aim', (-v[1][0], v[1][1], v[1][2])) if (isinstance(v, tuple) and v[0] == 'aim') else (v[0], -v[1], -v[2])
    return out
AIM = lambda x, y, z: ('aim', (x, y, z))
# Idle: breathing, a slow weight shift
idle0 = P(spine=(2, 0, 0), head=(-2, 0, 0), hips=(0, 2, 0))
idle1 = P(spine=(-1, 0, 0), chest=(-2, 0, 1), head=(2, 0, 3), hips=(0, -2, 0), upperarm_L=(0, 33, 0), upperarm_R=(0, -33, 0))
clip('Idle', [(1, idle0, 0), (40, idle1, -0.006), (80, idle0, 0)])
# Walk: contact, passing, contact, passing; arms opposite; chest counter-twists the hips
w_contact = P(hips=(0, 0, 6), chest=(0, 0, -10), spine=(3, 0, 0),
              thigh_L=(-26, 0, 0), shin_L=(6, 0, 0), foot_L=(14, 0, 0), thigh_R=(20, 0, 0), shin_R=(14, 0, 0), foot_R=(-12, 0, 0),
              upperarm_L=(22, 30, 0), forearm_L=(-14, 0, 0), upperarm_R=(-24, -30, 0), forearm_R=(-30, 0, 0))
w_pass = P(hips=(0, 0, 0), spine=(3, 0, 0), thigh_L=(4, 0, 0), shin_L=(4, 0, 0), thigh_R=(-14, 0, 0), shin_R=(52, 0, 0), foot_R=(-18, 0, 0),
           upperarm_L=(2, 30, 0), upperarm_R=(-2, -30, 0), forearm_L=(-18, 0, 0), forearm_R=(-18, 0, 0))
clip('Walk', [(1, w_contact, -0.01), (9, w_pass, 0.012), (17, mirror(w_contact), -0.01), (25, mirror(w_pass), 0.012), (33, w_contact, -0.01)])
# Run: forward lean, high knees, pumping bent arms
r_contact = P(hips=(0, 0, 10), chest=(0, 0, -16), spine=(14, 0, 0), head=(-10, 0, 0),
              thigh_L=(-48, 0, 0), shin_L=(22, 0, 0), foot_L=(10, 0, 0), thigh_R=(30, 0, 0), shin_R=(60, 0, 0), foot_R=(-20, 0, 0),
              upperarm_L=(40, 40, 0), forearm_L=(-75, 0, 0), upperarm_R=(-50, -40, 0), forearm_R=(-85, 0, 0))
r_air = P(hips=(0, 0, 0), spine=(14, 0, 0), head=(-10, 0, 0), thigh_L=(-15, 0, 0), shin_L=(40, 0, 0), thigh_R=(-30, 0, 0), shin_R=(105, 0, 0),
          upperarm_L=(5, 40, 0), forearm_L=(-80, 0, 0), upperarm_R=(-10, -40, 0), forearm_R=(-80, 0, 0))
clip('Run', [(1, r_contact, -0.02), (6, r_air, 0.05), (11, mirror(r_contact), -0.02), (16, mirror(r_air), 0.05), (21, r_contact, -0.02)])
# Jump: anticipation crouch, launch, tuck, hold, land
j_crouch = P(spine=(18, 0, 0), head=(-12, 0, 0), thigh_L=(-55, 0, 0), shin_L=(95, 0, 0), foot_L=(-30, 0, 0), thigh_R=(-55, 0, 0), shin_R=(95, 0, 0), foot_R=(-30, 0, 0),
             upperarm_L=(35, 15, 0), upperarm_R=(35, -15, 0))
j_launch = P(spine=(-8, 0, 0), head=(-6, 0, 0), thigh_L=(5, 0, 0), shin_L=(5, 0, 0), foot_L=(30, 0, 0), thigh_R=(5, 0, 0), shin_R=(5, 0, 0), foot_R=(30, 0, 0),
             upperarm_L=AIM(0.35, -0.3, 0.9), upperarm_R=AIM(-0.35, -0.3, 0.9), forearm_L=(-10, 0, 0), forearm_R=(-10, 0, 0))
j_tuck = P(spine=(6, 0, 0), thigh_L=(-70, 0, 0), shin_L=(100, 0, 0), thigh_R=(-35, 0, 0), shin_R=(70, 0, 0),
           upperarm_L=AIM(0.8, -0.2, 0.3), upperarm_R=AIM(-0.8, -0.2, 0.3), forearm_L=(-40, 0, 0), forearm_R=(-40, 0, 0))
# 005 FR-013 jump: take-off 0.1 s (JumpUp), the air loop (Air), landing 0.15 s (Land); the clips play by pose.ts progress
j_tuck2 = dict(j_tuck); j_tuck2['spine'] = (9, 0, 0); j_tuck2['thigh.R'] = (-42, 0, 0)
clip('JumpUp', [(1, j_crouch, -0.12), (4, j_launch, 0.0)])
clip('Air', [(1, j_tuck, 0.0), (15, j_tuck2, 0.01), (30, j_tuck, 0.0)])
clip('Land', [(1, j_crouch, -0.1), (5, P(), 0)])
# Guard stance (arena idle): side-on, fists up
stance = P(hips=(0, 0, 18), chest=(4, 0, 12), spine=(6, 0, 0), head=(-6, 0, -22),
           thigh_L=(-24, 0, -8), shin_L=(26, 0, 0), thigh_R=(16, 0, 10), shin_R=(30, 0, 0), foot_R=(-10, 0, 0),
           upperarm_L=AIM(0.25, -0.45, -0.85), forearm_L=AIM(-0.05, -0.55, 0.85), upperarm_R=AIM(-0.35, -0.15, -0.92), forearm_R=AIM(0.05, -0.6, 0.8))
stance2 = dict(stance); stance2['spine'] = (8, 0, 0); stance2['head'] = (-4, 0, -22)
clip('Stance', [(1, stance, -0.04), (20, stance2, -0.055), (40, stance, -0.04)])
# Jab: active on the first frame (judgement is instant, research R6); held through hitstop, then back to guard
jab = dict(stance); jab.update({'hips': (0, 0, 28), 'chest': (8, 0, 34), 'spine': (10, 0, 0), 'head': (-4, 0, -30),
                                'upperarm.R': AIM(0.05, -1.0, 0.08), 'forearm.R': AIM(0.03, -1.0, 0.1), 'hand.R': AIM(0.0, -1.0, 0.12),
                                'upperarm.L': AIM(0.3, -0.35, -0.88), 'forearm.L': AIM(-0.1, -0.45, 0.9)})
def S(**kw):  # the arena stance with some bones changed (names as in P: upperarm_R -> upperarm.R)
    out = dict(stance)
    for k, v in kw.items(): out[k.replace('_', '.')] = v
    return out
def follow(pose, **kw):  # the same pose, carried a little further (the held active frames)
    out = dict(pose)
    for k, v in kw.items(): out[k.replace('_', '.')] = v
    return out
def attack(name, act, lift=-0.05, after=None, end=12):
    # active on frame 1 (research R6), a short follow-through, then back to the stance; pose.ts stretches the recovery to readyAt
    clip(name, [(1, act, lift), (3, after or act, lift), (end, stance, -0.04)])
def windup(name, pose, lift=-0.05, end=8):  # stance -> pose; pose.ts sets the progress (charge held, guard coming up)
    clip(name, [(1, stance, -0.04), (end, pose, lift)])
def once(name, keys):  # a one-shot whose progress pose.ts sets from a tuning length
    clip(name, keys)

GUARD_ARMS = dict(upperarm_L=AIM(0.3, -0.75, -0.3), forearm_L=AIM(-0.35, -0.25, 0.9), upperarm_R=AIM(-0.3, -0.75, -0.3), forearm_R=AIM(0.35, -0.25, 0.9))
crouch = P(spine=(22, 0, 0), head=(-16, 0, 0), thigh_L=(-62, 0, -6), shin_L=(112, 0, 0), foot_L=(-42, 0, 0), thigh_R=(-58, 0, 6), shin_R=(108, 0, 0), foot_R=(-40, 0, 0),
           upperarm_L=AIM(0.25, -0.5, -0.8), forearm_L=AIM(-0.05, -0.6, 0.8), upperarm_R=AIM(-0.25, -0.5, -0.8), forearm_R=AIM(0.05, -0.6, 0.8))
crouch2 = follow(crouch, spine=(24, 0, 0))
clip('Crouch', [(1, crouch, -0.16), (30, crouch2, -0.17), (60, crouch, -0.16)])
windup('CrouchGuard', follow(crouch, **GUARD_ARMS, head=(-4, 0, 0)), -0.16, 4)
windup('Guard', S(spine=(14, 0, 0), head=(8, 0, -12), **GUARD_ARMS), -0.06, 4)

# 004 attacks. Jab 1 right straight, 2 left straight, 3 the biggest: a step and a full turn behind the right hand
jab2 = S(hips=(0, 0, 4), chest=(6, 0, -14), spine=(10, 0, 0), head=(-4, 0, -10),
         upperarm_L=AIM(0.0, -1.0, 0.1), forearm_L=AIM(-0.02, -1.0, 0.12), hand_L=AIM(0.0, -1.0, 0.14), upperarm_R=AIM(-0.3, -0.4, -0.86), forearm_R=AIM(0.1, -0.45, 0.9))
jab3 = S(hips=(0, 0, 42), chest=(14, 0, 46), spine=(16, 0, 0), head=(-6, 0, -38), thigh_L=(-44, 0, -6), shin_L=(30, 0, 0), thigh_R=(28, 0, 10), shin_R=(16, 0, 0),
         upperarm_R=AIM(0.02, -1.0, 0.16), forearm_R=AIM(0.0, -1.0, 0.18), hand_R=AIM(0.0, -1.0, 0.2), upperarm_L=AIM(0.4, -0.2, -0.9), forearm_L=AIM(-0.2, -0.3, 0.93))
attack('Jab1', jab, after=follow(jab, chest=(10, 0, 38), upperarm_R=AIM(0.08, -1.0, 0.0)))
attack('Jab2', jab2, after=follow(jab2, chest=(8, 0, -18)))
attack('Jab3', jab3, -0.08, follow(jab3, chest=(16, 0, 52)), 14)
# smash: the charge pulls the whole body back (deeper with the time held); the release lunges past the jab 3
charge = S(hips=(0, 0, -6), chest=(-8, 0, -34), spine=(-6, 0, 0), head=(-8, 0, -6), thigh_R=(22, 0, 10), shin_R=(40, 0, 0), thigh_L=(-30, 0, -8), shin_L=(40, 0, 0),
           upperarm_R=AIM(-0.45, 0.65, -0.25), forearm_R=AIM(0.1, -0.2, 0.95), upperarm_L=AIM(0.5, -0.6, -0.3), forearm_L=AIM(-0.3, -0.6, 0.6))
smash = S(hips=(0, 0, 48), chest=(22, 0, 50), spine=(24, 0, 0), head=(-14, 0, -40), thigh_L=(-58, 0, -6), shin_L=(42, 0, 0), thigh_R=(34, 0, 10), shin_R=(10, 0, 0), foot_R=(20, 0, 0),
          upperarm_R=AIM(0.0, -1.0, 0.05), forearm_R=AIM(0.0, -1.0, 0.06), hand_R=AIM(0.0, -1.0, 0.08), upperarm_L=AIM(0.5, 0.3, -0.8), forearm_L=AIM(0.0, 0.4, 0.9))
windup('SmashCharge', charge, -0.09, 10)
attack('Smash', smash, -0.11, follow(smash, chest=(24, 0, 56)), 16)
# throw: both hands grab ahead, then the turn that throws
grab = S(hips=(0, 0, 10), spine=(18, 0, 0), head=(-10, 0, -8), upperarm_L=AIM(0.25, -0.9, 0.2), forearm_L=AIM(-0.1, -1.0, 0.1), upperarm_R=AIM(-0.25, -0.9, 0.2), forearm_R=AIM(0.1, -1.0, 0.1))
toss = S(hips=(0, 0, 50), chest=(0, 0, 55), spine=(10, 0, 0), head=(0, 0, -30), upperarm_L=AIM(0.9, 0.2, 0.3), forearm_L=AIM(0.9, 0.3, 0.2), upperarm_R=AIM(-0.6, -0.7, 0.4), forearm_R=AIM(-0.5, -0.8, 0.3))
once('Throw', [(1, grab, -0.06), (5, toss, -0.06), (14, stance, -0.04)])
# roll: a forward tuck for the invulnerable time; sidestep: a quick lean and back
roll = follow(crouch, spine=(70, 0, 0), head=(30, 0, 0), upperarm_L=AIM(0.3, -0.4, -0.85), upperarm_R=AIM(-0.3, -0.4, -0.85))
once('Roll', [(1, stance, -0.04), (3, roll, -0.3), (8, follow(roll, spine=(85, 0, 0)), -0.36), (12, stance, -0.04)])
once('Sidestep', [(1, stance, -0.04), (3, S(spine=(6, 14, 0), thigh_L=(-24, -12, -8), thigh_R=(16, 10, 10)), -0.08), (6, stance, -0.04)])
# Hurt: snapped back by the hit, then recover
hurt = P(spine=(-18, 0, 6), chest=(-12, 0, 0), head=(-25, 0, 10), thigh_L=(-10, 0, 0), shin_L=(20, 0, 0),
         upperarm_L=AIM(0.8, 0.2, 0.2), upperarm_R=AIM(-0.7, 0.3, 0.3), forearm_L=(-30, 0, 0), forearm_R=(-40, 0, 0))
once('HurtHeavy', [(1, hurt, -0.02), (5, hurt, -0.03), (12, stance, -0.04)])
hurt_l = S(spine=(-8, 0, 4), chest=(-6, 0, 6), head=(-14, 0, -12))
once('HurtLight', [(1, hurt_l, -0.05), (6, stance, -0.04)])
air_hurt = follow(j_tuck, spine=(-22, 0, 0), head=(-26, 0, 8), upperarm_L=AIM(0.8, 0.3, 0.4), upperarm_R=AIM(-0.8, 0.3, 0.4))
once('AirHurt', [(1, air_hurt, 0.0), (8, j_tuck, 0.0)])
# flying (FR-013 "몸이 뒤집힌다"): arched back, tumbling one backward turn a loop around the hips
fly = P(spine=(-28, 0, 10), chest=(-14, 0, 0), head=(-28, 0, 0), upperarm_L=AIM(0.75, 0.3, 0.55), upperarm_R=AIM(-0.75, 0.3, 0.55),
        forearm_L=(-20, 0, 0), forearm_R=(-30, 0, 0), thigh_L=(18, 0, 0), shin_L=(40, 0, 0), thigh_R=(-30, 0, 0), shin_R=(64, 0, 0))
clip('Fly', [(f, follow(fly, hips=(-120 * i, 0, 0)), 0.0) for i, f in enumerate((1, 9, 17, 25))])
bounce = P(spine=(26, 0, 0), head=(20, 0, 0), upperarm_L=AIM(0.9, 0.0, -0.3), upperarm_R=AIM(-0.9, 0.0, -0.3), thigh_L=(-40, 0, 0), shin_L=(60, 0, 0), thigh_R=(-30, 0, 0), shin_R=(50, 0, 0))
once('Bounce', [(1, bounce, -0.1), (4, fly, 0.0)])
tech = follow(crouch, spine=(10, 0, 0), upperarm_L=AIM(0.2, -0.8, 0.5), forearm_L=AIM(0.0, -0.9, 0.4), upperarm_R=AIM(-0.2, -0.8, 0.5), forearm_R=AIM(0.0, -0.9, 0.4))
once('Tech', [(1, tech, -0.12), (9, stance, -0.04)])
ko = follow(fly, upperarm_L=AIM(0.6, 0.0, 0.8), upperarm_R=AIM(-0.6, 0.0, 0.8))
clip('KO', [(1, ko, 0.0), (8, follow(ko, upperarm_L=AIM(0.8, 0.0, 0.5), upperarm_R=AIM(-0.5, 0.0, 0.9), thigh_L=(-20, 0, 0)), 0.0), (16, ko, 0.0)])
kneel = P(spine=(20, 0, 0), head=(-10, 0, 0), thigh_L=(-90, 0, 0), shin_L=(92, 0, 0), thigh_R=(10, 0, 0), shin_R=(104, 0, 0), foot_R=(30, 0, 0))
once('GetUp', [(1, kneel, -0.26), (7, follow(kneel, thigh_R=(-20, 0, 0), shin_R=(60, 0, 0)), -0.14), (12, stance, -0.04)])
place = S(spine=(30, 0, 0), head=(-12, 0, 0), upperarm_R=AIM(-0.05, -0.75, -0.65), forearm_R=AIM(0.0, -0.8, -0.55))
once('Place', [(1, stance, -0.04), (4, place, -0.1), (8, stance, -0.04)])
# 006 light moves
low_kick = S(hips=(0, 0, 22), spine=(-4, 0, 0), thigh_R=(-62, 0, 6), shin_R=(8, 0, 0), foot_R=(24, 0, 0), thigh_L=(-6, 0, -8), shin_L=(22, 0, 0))
attack('LowKick', low_kick, -0.06, follow(low_kick, thigh_R=(-66, 0, 6)))
air_jab = follow(j_tuck, upperarm_R=AIM(0.05, -1.0, 0.0), forearm_R=AIM(0.03, -1.0, 0.02), chest=(6, 0, 30), upperarm_L=AIM(0.4, -0.3, -0.85))
once('AirJab', [(1, air_jab, 0.0), (3, air_jab, 0.0), (10, j_tuck, 0.0)])
push = S(hips=(0, 0, 0), chest=(14, 0, 0), spine=(14, 0, 0), thigh_L=(-42, 0, -6), shin_L=(30, 0, 0), thigh_R=(26, 0, 6),
         upperarm_L=AIM(0.15, -1.0, 0.12), forearm_L=AIM(0.1, -1.0, 0.15), upperarm_R=AIM(-0.15, -1.0, 0.12), forearm_R=AIM(-0.1, -1.0, 0.15))
attack('Push', push, -0.07, follow(push, chest=(18, 0, 0)), 14)
rise = S(hips=(0, 0, 30), chest=(-8, 0, 36), spine=(-10, 0, 0), head=(-20, 0, -20), thigh_R=(-14, 0, 6), shin_R=(10, 0, 0),
         upperarm_R=AIM(-0.05, -0.45, 0.9), forearm_R=AIM(0.0, -0.2, 1.0), upperarm_L=AIM(0.4, -0.3, -0.85))
attack('Rise', rise, 0.0, follow(rise, spine=(-14, 0, 0)), 14)
low_sweep = follow(crouch, hips=(0, 0, 70), chest=(10, 0, 20), thigh_R=(-30, 0, 75), shin_R=(10, 0, 0), upperarm_L=AIM(0.7, -0.2, -0.65), upperarm_R=AIM(-0.7, -0.2, -0.65))
attack('LowSweep', low_sweep, -0.2, follow(low_sweep, hips=(0, 0, 90)), 14)
# 006 strong moves: bigger than the light ones, launchers up, the spike down
launcher = follow(rise, spine=(-16, 0, 0), thigh_L=(10, 0, -8), shin_L=(6, 0, 0), foot_L=(30, 0, 0), upperarm_R=AIM(-0.02, -0.25, 1.0), forearm_R=AIM(0.0, -0.05, 1.0))
attack('Launcher', launcher, 0.06, follow(launcher, head=(-30, 0, -20)), 16)
sweep = follow(low_sweep, hips=(0, 0, 100), thigh_R=(-20, 0, 85), spine=(28, 0, 0))
attack('Sweep', sweep, -0.22, follow(sweep, hips=(0, 0, 130)), 16)
air_smash = follow(j_tuck, chest=(18, 0, 44), spine=(18, 0, 0), upperarm_R=AIM(0.0, -1.0, -0.15), forearm_R=AIM(0.0, -1.0, -0.15), thigh_L=(-20, 0, 0), shin_L=(30, 0, 0))
once('AirSmash', [(1, air_smash, 0.0), (4, air_smash, 0.0), (14, j_tuck, 0.0)])
air_launcher = follow(j_tuck, spine=(-24, 0, 0), head=(-20, 0, 0), thigh_R=(-150, 0, 0), shin_R=(10, 0, 0), upperarm_L=AIM(0.8, 0.3, -0.4), upperarm_R=AIM(-0.8, 0.3, -0.4))
once('AirLauncher', [(1, air_launcher, 0.0), (4, air_launcher, 0.0), (14, j_tuck, 0.0)])
spike = follow(j_tuck, spine=(36, 0, 0), head=(20, 0, 0), upperarm_L=AIM(0.1, -0.55, -0.83), forearm_L=AIM(0.05, -0.5, -0.86), upperarm_R=AIM(-0.1, -0.55, -0.83), forearm_R=AIM(-0.05, -0.5, -0.86))
once('Spike', [(1, spike, 0.0), (4, spike, 0.0), (14, j_tuck, 0.0)])
# 006 gauge moves
dash = S(hips=(0, 0, 20), chest=(30, 0, 30), spine=(40, 0, 0), head=(-30, 0, -20), thigh_L=(-50, 0, -6), shin_L=(50, 0, 0), thigh_R=(44, 0, 6), shin_R=(30, 0, 0),
         upperarm_R=AIM(0.0, -1.0, 0.0), forearm_R=AIM(0.0, -1.0, 0.0), upperarm_L=AIM(0.5, 0.6, -0.6))
attack('Dash', dash, -0.12, follow(dash, chest=(32, 0, 34)), 16)
quake = follow(crouch, spine=(44, 0, 0), head=(10, 0, 0), upperarm_L=AIM(0.15, -0.5, -0.85), forearm_L=AIM(0.0, -0.3, -0.95), upperarm_R=AIM(-0.15, -0.5, -0.85), forearm_R=AIM(0.0, -0.3, -0.95))
attack('Quake', quake, -0.28, follow(quake, spine=(48, 0, 0)), 18)
attack('GuardPush', follow(push, **{k.replace('_', '.'): v for k, v in GUARD_ARMS.items()}, spine=(18, 0, 0)), -0.07, push, 12)
burst = P(spine=(-12, 0, 0), head=(-16, 0, 0), upperarm_L=AIM(1.0, 0.0, 0.35), forearm_L=AIM(1.0, 0.0, 0.4), upperarm_R=AIM(-1.0, 0.0, 0.35), forearm_R=AIM(-1.0, 0.0, 0.4),
          thigh_L=(0, -22, 0), thigh_R=(0, 22, 0))
attack('Burst', burst, 0.0, follow(burst, spine=(-16, 0, 0)), 14)
# air jump and recovery: one-shots over pose.airJumpMs (a forward tuck; the recovery reaches up and climbs)
air_tuck = follow(j_tuck, spine=(32, 0, 0), head=(14, 0, 0), thigh_L=(-92, 0, 0), shin_L=(122, 0, 0), thigh_R=(-80, 0, 0), shin_R=(118, 0, 0))
once('AirJump', [(1, j_launch, 0.0), (5, air_tuck, 0.0), (12, j_tuck, 0.0)])
rec = P(spine=(-10, 0, 0), head=(-16, 0, 0), upperarm_L=AIM(0.3, -0.2, 1.0), upperarm_R=AIM(-0.3, -0.2, 1.0), forearm_L=(-6, 0, 0), forearm_R=(-6, 0, 0),
        thigh_L=(-44, 0, 0), shin_L=(64, 0, 0), thigh_R=(10, 0, 0), shin_R=(24, 0, 0))
once('Recover', [(1, j_tuck, 0.0), (5, rec, 0.0), (12, follow(rec, thigh_L=(-20, 0, 0), thigh_R=(-30, 0, 0), shin_R=(70, 0, 0)), 0.0)])
test = P(chest=(0, 0, 25), upperarm_L=(-90, 0, 0), forearm_L=(-90, 0, 0), upperarm_R=(0, 70, 0), forearm_R=(-90, 0, 0),
         thigh_L=(-90, 0, 0), shin_L=(90, 0, 0), thigh_R=(20, 0, 0), shin_R=(80, 0, 0))
if os.environ.get('TEST_POSE'):  # rig check only (elbows and knees at 90 deg); never in a shipped file
    clip('TestPose', [(1, test, 0), (2, test, 0)])

scene.frame_start, scene.frame_end = 1, 80
out = os.path.join(OUTDIR, 'characters-testpose.glb' if os.environ.get('TEST_POSE') else 'characters.glb')  # the rig check never overwrites the shipped file
export(out, [body, arm] + list(hairs.values()), animations=True)
def rotations_only(path):
    # The exporter keeps every bone's translation and scale too (keep_anim_armature); the clips only turn bones and move the hips.
    # Drop the rest from the JSON; prune then removes the data nothing points to.
    import struct
    data = open(path, 'rb').read()
    jlen = struct.unpack_from('<I', data, 12)[0]
    gltf = json.loads(data[20:20 + jlen]); rest = data[20 + jlen:]
    names = [n.get('name') for n in gltf['nodes']]
    for a in gltf['animations']:
        keep = [c for c in a['channels'] if c['target']['path'] == 'rotation' or (c['target']['path'] == 'translation' and names[c['target']['node']] == 'hips')]
        used = sorted({c['sampler'] for c in keep})
        a['samplers'] = [a['samplers'][i] for i in used]
        for c in keep: c['sampler'] = used.index(c['sampler'])
        a['channels'] = keep
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    head = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + len(rest)) + struct.pack('<II', len(js), 0x4E4F534A)
    open(path, 'wb').write(head + js + rest)
rotations_only(out)
gt = ['npx', '-y', '@gltf-transform/cli@4.5.1']
subprocess.run(gt + ['prune', out, out], check=True, stdout=subprocess.DEVNULL)
subprocess.run(gt + ['meshopt', '--quantization-volume', 'scene', out, out], check=True, stdout=subprocess.DEVNULL)
# budget self-check (the full check is check.mjs): one person's LOD0 triangles, the rig, the slot range
assert tris['body'] + max(v for k, v in tris.items() if k.startswith('hair')) <= 10000, tris
assert len(BONES) == 21, len(BONES)
print('tris', tris, 'bones', len(BONES))
