# 005 shipped character "Jelly" (젤리), since 2026-12-16 (precedent 2026-12-16-jelly-body): an original round jelly brawler built
# from code in headless Blender. One soft mochi body (a superellipse lathe, a little wider at the bottom), big eyes and a tiny
# smile, body-coloured tapered arms with round paws, short legs with round booties. Characters differ by outfit colour (the body is
# the top slot, booties are the trim set) and by a prop on top (the loader's hair-0..4: sprout, beanie, cap, headphones, bow).
# Writes OUTDIR/characters.glb for the loader (src/client/room/room3d/Character.tsx): meshes `body` and `hair-0..4`, one skin,
# no materials, vertex colour R = slot * slotStep / 255 (style.json "slots"), G = baked occlusion, B = blush (skin slot) or
# gloss (other slots); 2 units a metre, front +Z in glTF (Blender -Y). 14 clips; pose.ts `playable` covers the rest.
# Run: see README.md (generate.py runs this). JELLY_SHAPE=bean|drop|slim builds the earlier tries the operator compared it with.
import bpy, bmesh, math, os, subprocess, sys, json
import numpy as np
from mathutils import Vector, Matrix, Euler

OUTDIR = os.path.abspath(sys.argv[1]); os.makedirs(OUTDIR, exist_ok=True)
UNITS = 2.0

STYLE = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'style.json')))
SLOTS = STYLE['slots']
SLOT = {n: i for i, n in enumerate(SLOTS)}
SLOT_STEP = STYLE['slotStep']
# ---------------------------------------------------------------- the body surface (metres, Blender Z-up, front -Y)
SHAPE = os.environ.get('JELLY_SHAPE', 'cute')   # cute: the chosen round body (default since Dec 16); bean: the earlier tall body; drop: the water-drop try; slim: small body, long light limbs
SLIM = SHAPE == 'slim'
CUTE = SHAPE == 'cute'   # cute: a round mochi body, body-coloured tapered limbs with paws, booties, a tiny smile
if SHAPE == 'bean':
    CZ, HZ = 0.79, 0.59        # body from z 0.20 to 1.38
    RX, RY = 0.38, 0.33        # half width, half depth at the widest
elif CUTE:
    CZ, HZ = 0.78, 0.46        # a round mochi from z 0.32 to 1.24, nearly as wide as it is tall
    RX, RY = 0.415, 0.35
elif SLIM:
    CZ, HZ = 0.83, 0.35        # a small egg from z 0.48 to 1.18, up on long legs
    RX, RY = 0.29, 0.255
else:
    CZ, HZ = 0.725, 0.525      # body from z 0.20 to 1.25
    RX, RY = 0.43, 0.37
DZ = CZ + HZ - 1.38            # how much lower the top is than the bean's; face and props move with it
PDZ = -0.11 if SLIM else DZ     # props sit a little higher on the small head so hats clear the eyes
DROP_P = 0.72                  # taper toward the top: 1 = cone point, lower = rounder tip
PEXP = 2.3 if CUTE else 2.15 if SLIM else 2.35  # superellipse exponent of the side profile: 2 = egg, higher = flatter sides (bean)
SPLIT = 0.66 if SLIM else 0.47  # where the top colour meets the lower band
def prof(z):
    if SHAPE == 'drop':
        t = np.clip((np.asarray(z, float) - (CZ - HZ)) / (2 * HZ), 0, 1)
        tm = 0.5 / (0.5 + DROP_P); norm = (1 - tm) ** DROP_P * tm ** 0.5
        return (1 - t) ** DROP_P * np.sqrt(t) / norm
    s = np.clip((np.asarray(z, float) - CZ) / HZ, -1, 1)
    r = np.clip(1 - np.abs(s) ** PEXP, 0, 1) ** (1 / PEXP)
    return r * (1 - (0.08 if CUTE else 0.07) * s)  # a touch wider low down: a gumdrop, not a capsule
def radii(z): p = prof(z); return RX * p, RY * p
def surf(phi, z, off=0.0):
    # point on the body at height z and angle phi (0 = front, +pi/2 = +X), pushed `off` along the normal
    phi, z = np.broadcast_arrays(np.asarray(phi, float), np.asarray(z, float))
    rx, ry = radii(z)
    p = np.stack([rx * np.sin(phi), -ry * np.cos(phi), z], -1)
    return p + normal(p) * np.asarray(off, float)[..., None] if np.any(off) else p
def normal(p):
    p = np.asarray(p, float); x, y, z = p[..., 0], p[..., 1], p[..., 2]
    e = 1e-4
    def F(x, y, z): rx, ry = radii(z); return (x / np.maximum(rx, 1e-5)) ** 2 + (y / np.maximum(ry, 1e-5)) ** 2
    g = np.stack([(F(x + e, y, z) - F(x - e, y, z)), (F(x, y + e, z) - F(x, y - e, z)), (F(x, y, z + e) - F(x, y, z - e))], -1)
    n = np.linalg.norm(g, axis=-1, keepdims=True)
    up = np.zeros_like(g); up[..., 2] = np.sign(z - CZ)[...] if np.ndim(z) else math.copysign(1, z - CZ)
    return np.where(n > 1e-9, g / np.maximum(n, 1e-12), up)
def front_pt(x, z):
    # the front surface point at (x, z)
    rx, ry = radii(z); return np.array([x, -ry * math.sqrt(max(1e-6, 1 - (x / rx) ** 2)), z])
def to_surface(P, lift):
    # points near the front, moved onto the surface along Y (keeping x, z) then out along the normal by `lift`
    P = np.asarray(P, float).copy(); rx, ry = radii(P[:, 2])
    P[:, 1] = -ry * np.sqrt(np.clip(1 - (P[:, 0] / rx) ** 2, 1e-6, 1))
    return P + normal(P) * np.asarray(lift)[:, None]

# ---------------------------------------------------------------- rig
SHOULDER = np.array([0.33, 0.0, 0.72]) if CUTE else np.array([0.25, 0.0, 0.88]) if SLIM else np.array([0.33 if SHAPE == 'bean' else 0.37, 0.0, 0.76 + DZ * 0.4])
ARM_DOWN = math.radians(58 if CUTE else 74 if SLIM else 64)
def arm_pt(s, d): return SHOULDER * [s, 1, 1] + np.array([math.cos(ARM_DOWN) * s, 0, -math.sin(ARM_DOWN)]) * d
UA, FA, HL = (0.16, 0.16, 0.08) if CUTE else (0.17, 0.17, 0.065) if SLIM else (0.15, 0.15, 0.1)
HIPX = 0.135 if CUTE else 0.095 if SLIM else 0.16
Z = dict(ankle=0.07, knee=0.21, hip=0.40, waist=0.60, chest=0.82, neck=0.98, top=1.45) if CUTE else \
    dict(ankle=0.065, knee=0.28, hip=0.55, waist=0.72, chest=0.90, neck=1.0, top=1.45) if SLIM else \
    dict(ankle=0.075, knee=0.17, hip=0.30, waist=0.60, chest=0.86, neck=1.06, top=1.45)
BONES = {
    'root': ((0, 0, 0), (0, 0, 0.1), None),
    'hips': ((0, 0, Z['hip']), (0, 0, Z['waist']), 'root'),
    'spine': ((0, 0, Z['waist']), (0, 0, Z['chest']), 'hips'),
    'chest': ((0, 0, Z['chest']), (0, 0, Z['neck']), 'spine'),
    'neck': ((0, 0, Z['neck']), (0, 0, 1.1), 'chest'),
    'head': ((0, 0, 1.1), (0, 0, Z['top']), 'neck'),
}
for side, s in (('L', 1), ('R', -1)):
    BONES[f'clavicle.{side}'] = ((s * 0.05, 0, SHOULDER[2]), tuple(SHOULDER * [s, 1, 1]), 'chest')
    BONES[f'upperarm.{side}'] = (tuple(arm_pt(s, 0)), tuple(arm_pt(s, UA)), f'clavicle.{side}')
    BONES[f'forearm.{side}'] = (tuple(arm_pt(s, UA)), tuple(arm_pt(s, UA + FA)), f'upperarm.{side}')
    BONES[f'hand.{side}'] = (tuple(arm_pt(s, UA + FA)), tuple(arm_pt(s, UA + FA + HL)), f'forearm.{side}')
    BONES[f'thigh.{side}'] = ((s * HIPX, 0, Z['hip']), (s * HIPX, -0.005, Z['knee']), 'hips')
    BONES[f'shin.{side}'] = ((s * HIPX, -0.005, Z['knee']), (s * HIPX, 0.0, Z['ankle']), f'thigh.{side}')
    BONES[f'foot.{side}'] = ((s * HIPX, 0.0, Z['ankle']), (s * HIPX, -0.08, 0.045), f'shin.{side}')
    BONES[f'toe.{side}'] = ((s * HIPX, -0.08, 0.045), (s * HIPX, -0.15, 0.04), f'foot.{side}')
PARENT = {n: v[2] for n, v in BONES.items()}

# ---------------------------------------------------------------- primitives
def unit(v): v = np.asarray(v, float); return v / np.linalg.norm(v)
def frame_for(axis):
    w = unit(axis); a = np.array([0, 0, 1.0]) if abs(w[2]) < 0.9 else np.array([1.0, 0, 0])
    u = unit(np.cross(a, w)); v = np.cross(w, u); return u, v, w
def sphere_grid(seg, rings):
    verts = [(0, 0, 1)]
    for i in range(1, rings):
        th = math.pi * i / rings
        for j in range(seg):
            ph = 2 * math.pi * j / seg
            verts.append((math.sin(th) * math.cos(ph), math.sin(th) * math.sin(ph), math.cos(th)))
    verts.append((0, 0, -1)); V = np.array(verts); S = len(V) - 1
    F = [(0, 1 + j, 1 + (j + 1) % seg) for j in range(seg)]
    for i in range(rings - 2):
        a, b = 1 + i * seg, 1 + (i + 1) * seg
        for j in range(seg): F.append((a + j, b + j, b + (j + 1) % seg, a + (j + 1) % seg))
    last = 1 + (rings - 2) * seg
    for j in range(seg): F.append((last + (j + 1) % seg, last + j, S))
    return V, F
PARTS = []
def add_part(v, f, slot, bone, pattern=None, tag=None, blink=None):
    PARTS.append(dict(v=np.asarray(v, float), f=f, slot=slot, bone=bone, pattern=pattern, tag=tag, blink=blink))
def ellipsoid(c, r, slot, bone, rot=None, seg=16, rings=8, keep=None, pattern=None):
    V, F = sphere_grid(seg, rings)
    p = V * np.asarray(r, float)
    if rot is not None: p = p @ np.asarray(rot).T
    p = p + np.asarray(c, float)
    if keep is not None:
        k = keep(p, V); F = [f for f in F if all(k[i] for i in f)]
    add_part(p, F, slot, bone, pattern)
def blob(a, b, r0, r1, slot, bone, flat=1.0, bend=(0, 0, 0), seg=12, rings=8, roll_ref=None, pattern=None):
    a, b = np.asarray(a, float), np.asarray(b, float)
    V, F = sphere_grid(seg, rings)
    u, v, w = frame_for(b - a)
    if roll_ref is not None:
        v = unit(np.asarray(roll_ref) - np.dot(roll_ref, w) * w); u = np.cross(v, w)
    t = (1 - V[:, 2]) / 2
    rad = r0 + (r1 - r0) * t
    p = a + np.outer(t, b - a) + np.outer(4 * t * (1 - t), bend) + (V[:, 0:1] * u + V[:, 1:2] * v * flat) * rad[:, None]
    add_part(p, F, slot, bone, pattern)
def tube(path, r, slot, bone, seg=10, side=(0, 1, 0), pattern=None, flat=1.0):
    # a smooth closed tube along `path` (points), radius r (a number or one per point), ends capped with poles
    path = np.asarray(path, float); n = len(path); r = np.broadcast_to(np.asarray(r, float), (n,))
    V, F = [], []
    for i in range(n):
        t = unit(path[min(i + 1, n - 1)] - path[max(i - 1, 0)])
        v = unit(np.asarray(side) - np.dot(side, t) * t); u = np.cross(v, t)
        for j in range(seg):
            a = 2 * math.pi * j / seg
            V.append(path[i] + (u * math.cos(a) + v * math.sin(a) * flat) * r[i])
    for i in range(n - 1):
        a, b = i * seg, (i + 1) * seg
        for j in range(seg): F.append((a + j, a + (j + 1) % seg, b + (j + 1) % seg, b + j))
    for end, sgn in ((0, -1), (n - 1, 1)):
        t = unit(path[end] - path[end - sgn]) if n > 1 else np.array([0, 0, 1.0])
        V.append(path[end] + t * r[end] * 0.6); c = len(V) - 1; base = end * seg
        for j in range(seg):
            F.append((base + j, base + (j + 1) % seg, c) if sgn > 0 else (base + (j + 1) % seg, base + j, c))
    add_part(np.array(V), F, slot, bone, pattern)
def oriented(n, up=(0, 0, 1)):
    w = unit(n); v = unit(np.asarray(up) - np.dot(up, w) * w); u = np.cross(v, w)
    return np.stack([u, v, w], 1)
def lathe(zs, seg, off, slot, bone, pattern=None, top_pole=False, bottom_pole=False):
    # rings of the body surface at heights zs (bottom to top), pushed out along the normal by off (a number or one per ring)
    zs = np.asarray(zs, float); off = np.broadcast_to(np.asarray(off, float), zs.shape)
    phi = 2 * math.pi * np.arange(seg) / seg
    V = [surf(phi, np.full(seg, z), np.full(seg, o)) for z, o in zip(zs, off)]
    V = np.concatenate(V); F = []
    for i in range(len(zs) - 1):
        a, b = i * seg, (i + 1) * seg
        for j in range(seg): F.append((a + j, a + (j + 1) % seg, b + (j + 1) % seg, b + j))
    if top_pole:
        V = np.vstack([V, [0, 0, CZ + HZ + off[-1]]]); t = len(V) - 1
        a = (len(zs) - 1) * seg
        for j in range(seg): F.append((a + j, a + (j + 1) % seg, t))
    if bottom_pole:
        V = np.vstack([V, [0, 0, CZ - HZ - off[0]]]); t = len(V) - 1
        for j in range(seg): F.append(((j + 1) % seg, j, t))
    add_part(V, F, slot, bone, pattern)
def body_rings(n, lo, hi):
    # superellipse-spaced heights between lo and hi (even arc length along the profile)
    t = np.linspace(0, math.pi, 4 * n + 1)
    s = -np.sign(np.cos(t)) * np.abs(np.cos(t)) ** (2 / PEXP)
    z = CZ + HZ * s
    zz = z[(z > lo + 1e-4) & (z < hi - 1e-4)]
    # thin to about n rings, evenly by arc
    pts = np.stack([radii(zz)[0], zz], 1)
    arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))])
    keep = np.searchsorted(arc, np.linspace(0, arc[-1], n))
    return np.unique(np.concatenate([[lo], zz[np.clip(keep, 0, len(zz) - 1)], [hi]]))

def body_weights(p):
    # smooth bend through hips, spine, chest, head: hat weights between bone centres
    z = p[:, 2]
    cs = [('hips', 0.46), ('spine', 0.64), ('chest', 0.84), ('head', 1.02)] if CUTE else \
         [('hips', 0.58), ('spine', 0.74), ('chest', 0.90), ('head', 1.06)] if SLIM else \
         [('hips', 0.40), ('spine', 0.70), ('chest', 0.96 + DZ * 0.5), ('head', 1.24 + DZ)]
    out = {}
    for i, (n, c) in enumerate(cs):
        lo = cs[i - 1][1] if i else -9; hi = cs[i + 1][1] if i + 1 < len(cs) else 9
        w = np.where(z < c, np.clip((z - lo) / (c - lo), 0, 1), np.clip((hi - z) / (hi - c), 0, 1))
        out[n] = w
    return out
def gloss(p):
    # a soft jelly highlight high on the front-left, plus a faint rim near the top
    d = np.linalg.norm((p - front_pt(-0.17, 1.22 + DZ)) / [0.09, 0.2, 0.11], axis=1)
    return np.clip(1.1 - d, 0, 1) ** 1.6 * 0.55

# ---- body: top colour above SPLIT, lower band below
SEG = 40
if CUTE:  # one colour all over
    lathe(body_rings(24, CZ - HZ + 0.03, CZ + HZ - 0.035), SEG, 0.0, 'top', body_weights, gloss, top_pole=True, bottom_pole=True)
else:
    lathe(body_rings(18, SPLIT, CZ + HZ - 0.035), SEG, 0.0, 'top', body_weights, gloss, top_pole=True)
    lathe(body_rings(7, CZ - HZ + 0.03, SPLIT), SEG, 0.0, 'bottom', body_weights, bottom_pole=True)

# ---- face: big eyes only (iris ring, iris, pupil, two sparkles) and blush
EYE_X, EYE_Z = (0.145, 0.86) if CUTE else (0.115, 0.95) if SLIM else (0.135, 0.99 + DZ * (1 if SHAPE == 'bean' else 0.62))
BLUSH_X = 0.215 if CUTE else 0.18 if SLIM else 0.225
ES = 1.12 if CUTE else 1.0   # eye scale
def decal(cx, cz, rx, rz, slot, layer, seg=20, rings=6, blink_to=None, pattern=None, dome=0.004, rot_deg=0.0):
    V, F = sphere_grid(seg, rings)
    F = [f for f in F if all(V[i, 2] > -0.01 for i in f)]
    a = math.radians(rot_deg)
    def place(V):
        X = V[:, 0] * rx; Y = V[:, 1] * rz
        X, Y = X * math.cos(a) - Y * math.sin(a), X * math.sin(a) + Y * math.cos(a)
        P = np.stack([cx + X, np.zeros_like(X), cz + Y], 1)
        r2 = np.clip(V[:, 0] ** 2 + V[:, 1] ** 2, 0, 1)
        return to_surface(P, 0.003 + layer * 0.0022 + V[:, 2] * 0.0009 + dome * (1 - r2))
    p = place(V); bl = None
    if blink_to is not None:  # closed: squash the plane coords up to the lid line
        Vb = V.copy(); Vb[:, 1] = blink_to + (V[:, 1] - blink_to) * 0.08
        bl = place(Vb)
    add_part(p, F, slot, body_weights, pattern, blink=bl)
for s in (1, -1):
    ex, ez = s * EYE_X, EYE_Z
    lid = 0.096 * ES # lid line above the eye centre
    def eye(dx, dz, rx, rz, slot, layer, seg=22, rings=6):
        dx, dz, rx, rz = dx * ES, dz * ES, rx * ES, rz * ES
        decal(ex + dx * s, ez + dz, rx, rz, slot, layer, seg=seg, rings=rings, blink_to=(lid - dz) / rz)
    eye(0, 0, 0.08, 0.1, 'irisdark', 1, seg=24, rings=8)
    eye(0, -0.014, 0.066, 0.08, 'eye', 2, seg=22, rings=8)
    eye(0, 0.0, 0.042, 0.055, 'ink', 3, seg=18, rings=6)
    eye(-0.022, 0.036, 0.026, 0.029, 'white', 4, seg=12, rings=4)
    eye(0.024, -0.036, 0.011, 0.011, 'white', 4, seg=8, rings=4)
    decal(s * BLUSH_X, EYE_Z - 0.105 * ES, 0.048, 0.026, 'skin', 1, seg=14, rings=5, pattern=lambda p: np.full(len(p), 0.92), dome=0.002)  # blush

if CUTE:  # a tiny smile under the eyes
    xs = np.linspace(-0.032, 0.032, 9)
    P = np.stack([xs, np.zeros_like(xs), EYE_Z - 0.115 + 0.012 * (1 - (xs / 0.032) ** 2) * -1 + 0.012], 1)
    tube(to_surface(P, np.full(len(xs), 0.004)), 0.0075, 'mouth', body_weights, seg=8, side=(0, -1, 0))

# ---- arms: long top-coloured arms that thicken toward the end, big mitten fists (glove)
for side, s in (('L', 1), ('R', -1)):
    a0, a1, a2 = (arm_pt(s, d) for d in (0, UA, UA + FA))
    d = unit(a2 - a0)
    def arm_w(p, a0=a0, a2=a2, side=side):
        t = np.clip(np.dot(p - a0, unit(a2 - a0)) / np.linalg.norm(a2 - a0), 0, 1)
        f = np.clip((t - 0.3) / 0.45, 0, 1)
        return {f'upperarm.{side}': 1 - f, f'forearm.{side}': f}
    if CUTE:  # a soft body-coloured arm that narrows a little, ending in a round paw ('top' like the body, so no top shape recolours it)
        ts = np.linspace(0, 1, 9)
        tube([a0 - d * 0.06 + (a2 - a0 + d * 0.08) * t for t in ts], 0.072 - 0.016 * ts, 'top', arm_w, seg=14)
    elif SLIM:  # a slim straight arm, a touch fuller toward the hand, and a small round mitt
        ts = np.linspace(0, 1, 9)
        tube([a0 - d * 0.03 + (a2 - a0 + d * 0.05) * t for t in ts], 0.044 + 0.007 * ts, 'sleeveHi', arm_w, seg=12)
    else:
        blob(a0 - d * 0.06, a2 + d * 0.02, 0.086, 0.104, 'sleeveHi', arm_w, seg=14, rings=10)
    hc = a2 + d * (0.06 if CUTE else 0.05 if SLIM else 0.085)
    ellipsoid(hc, (0.088, 0.08, 0.092) if CUTE else (0.068, 0.063, 0.072) if SLIM else (0.125, 0.115, 0.13), 'top' if CUTE else 'glove', f'hand.{side}', rot=oriented(d, up=(0, -1, 0)), seg=18, rings=10)

# ---- legs: short thick pillars and wide flat shoes (the toe end bends with the toe bone)
def shoe_w(p, side):
    f = np.clip((-p[:, 1] - 0.06) / 0.08, 0, 1)
    return {f'foot.{side}': 1 - f, f'toe.{side}': f}
for side, s in (('L', 1), ('R', -1)):
    hp = np.array([s * HIPX, 0, Z['hip']]); k = np.array([s * HIPX, -0.005, Z['knee']]); an = np.array([s * HIPX, 0.0, Z['ankle']])
    def leg_w(p, side=side):
        f = np.clip((Z['knee'] + 0.05 - p[:, 2]) / 0.1, 0, 1)
        return {f'thigh.{side}': 1 - f, f'shin.{side}': f}
    if CUTE:  # body-coloured legs, fuller at the top, into round booties
        ts = np.linspace(0, 1, 9)
        tube([hp + [0, 0, 0.04] + (an - hp - [0, 0, 0.04]) * t for t in ts], 0.1 - 0.028 * ts ** 0.8, 'top', leg_w, seg=14)
    elif SLIM:  # long light legs, one straight tube
        ts = np.linspace(0, 1, 9)
        tube([hp + [0, 0, 0.06] + (an - hp - [0, 0, 0.06]) * t for t in ts], 0.066 - 0.016 * ts ** 0.7, 'bottom', leg_w, seg=12)
    else:
        blob(hp + [0, 0, 0.05], an, 0.112, 0.108, 'bottom', leg_w, seg=12, rings=10)
    f0 = np.array([s * HIPX, 0, 0])
    shoe_c, shoe_r, sole_r = ((0, -0.045, 0.066), (0.1, 0.145, 0.064), (0.098, 0.143, 0.02)) if CUTE else ((0, -0.035, 0.05), (0.075, 0.12, 0.05), (0.08, 0.127, 0.021)) if SLIM else ((0, -0.05, 0.06), (0.13, 0.185, 0.062), (0.136, 0.193, 0.026))
    ellipsoid(f0 + shoe_c, shoe_r, 'shoe', lambda p, side=side: shoe_w(p, side), seg=20, rings=10)
    ellipsoid(f0 + [0, shoe_c[1] - 0.005, 0.02], sole_r, 'sole', lambda p, side=side: shoe_w(p, side), seg=18, rings=6, keep=lambda p, V: V[:, 2] < 0.3)

# ---------------------------------------------------------------- props on top (the loader's hair-0..4, hair colour + top2)
TOPZ = CZ + HZ
def sheen(p):  # light band on the prop's upper front
    return np.clip(1 - np.linalg.norm((p - [-0.08, -0.25, TOPZ + 0.02]) / [0.12, 0.25, 0.08], axis=1), 0, 1) * 0.35
def shell(z0, off, slot, top_off=None, rings=9, pattern=sheen, seg=SEG):
    # a cap that follows the body's top from z0 up, `off` out from the surface; its edge tucks inside the body
    zs = body_rings(rings, z0, TOPZ - 0.03)
    o = np.full(len(zs), off) if top_off is None else np.linspace(off, top_off, len(zs))
    zs = np.concatenate([[z0 - 0.005], zs]); o = np.concatenate([[-0.02], o])
    lathe(zs, seg, o, slot, body_weights, pattern, top_pole=True)
def band(z0, z1, off, slot, seg=SEG):
    zs = np.linspace(z0, z1, 4)
    zs2 = np.concatenate([[z0 - 0.004], zs, [z1 + 0.004]]); o = np.concatenate([[-0.02], np.full(len(zs), off), [-0.02]])
    lathe(zs2, seg, o, slot, body_weights)
HAIRS = {}
def prop(i, build):
    start = len(PARTS); build(); HAIRS[i] = (start, len(PARTS))
def p0():  # sprout: a short stem and two round leaves
    base = np.array([0.0, 0.0, TOPZ - 0.02])
    blob(base, base + [0.0, 0.0, 0.13], 0.02, 0.016, 'top2', body_weights, bend=(0.015, 0, 0), seg=8, rings=6)
    for s, ang in ((1, 0.55), (-1, 0.7)):
        tip = base + [0, 0, 0.12]
        d = np.array([s * math.cos(ang), 0.0, math.sin(ang)])
        ellipsoid(tip + d * 0.1, (0.105, 0.03, 0.06), 'hair', body_weights,
                  rot=np.stack([d, np.array([0, 1.0, 0]), np.cross(d, [0, 1.0, 0])], 1), seg=16, rings=8, pattern=sheen)
def p1():  # knit beanie with a folded cuff and a pompom
    shell(1.2 + PDZ, 0.03, 'hair', top_off=0.05)
    band(1.17 + PDZ, 1.25 + PDZ, 0.048, 'top2')
    ellipsoid((0, 0.0, TOPZ + 0.09), (0.075, 0.075, 0.07), 'top2', body_weights, seg=16, rings=10)
def p2():  # cap with a round visor and a button
    shell(1.24 + PDZ, 0.022, 'hair', top_off=0.035)
    rx, ry = radii(1.255 + PDZ)
    c = np.array([0, -ry - 0.08, 1.265 + PDZ])
    ellipsoid(c, (0.24, 0.16, 0.018), 'hair', body_weights, rot=Matrix.Rotation(math.radians(-10), 3, 'X'), seg=24, rings=8,
              keep=lambda p, V: p[:, 1] < -ry * 0.55, pattern=sheen)
    ellipsoid((0, 0.0, TOPZ + 0.035), (0.03, 0.03, 0.018), 'top2', body_weights, seg=10, rings=6)
def p3():  # headphones: a band over the top, round cups on the sides
    # the band follows the body's silhouette in the X-Z plane, a little out
    zs = np.linspace(1.08 + PDZ, TOPZ, 14)
    side = [(radii(z)[0], z) for z in zs[:-1]]
    curve = [np.array([-x, 0.0, z]) for x, z in side] + [np.array([0.0, 0.0, TOPZ])] + [np.array([x, 0.0, z]) for x, z in reversed(side)]
    tube([c + normal(c) * 0.034 for c in curve], 0.026, 'hair', body_weights, seg=10, side=(0, 1, 0), flat=1.5, pattern=sheen)
    for s in (1, -1):
        p = np.array([s * radii(1.08 + PDZ)[0], 0.0, 1.08 + PDZ])
        n = normal(p)
        ellipsoid(p + n * 0.03, (0.085, 0.085, 0.045), 'hair', body_weights, rot=oriented(n), seg=18, rings=8, pattern=sheen)
        ellipsoid(p + n * 0.068, (0.06, 0.06, 0.018), 'top2', body_weights, rot=oriented(n), seg=14, rings=6)
def p4():  # a big bow, set a little to one side
    rx, ry = radii(1.33 + PDZ)
    c = np.array([0.12, -0.03, TOPZ + 0.0])
    for s in (1, -1):
        blob(c, c + [s * 0.24, 0, 0.08], 0.045, 0.12, 'hair', body_weights, flat=0.45, seg=14, rings=10, roll_ref=(0, 1, 0), pattern=sheen)
        blob(c, c + [s * 0.09, -0.02, -0.12], 0.035, 0.045, 'hair', body_weights, flat=0.4, seg=10, rings=6, roll_ref=(0, 1, 0), pattern=sheen)
    ellipsoid(c + [0, -0.01, 0], (0.05, 0.045, 0.05), 'top2', body_weights, seg=12, rings=8)
BODY_END = len(PARTS)
for i, b in enumerate((p0, p1, p2, p3, p4)): prop(i, b)

# ---------------------------------------------------------------- build Blender meshes
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene; col = scene.collection
scene.render.fps = 30
BLINKPOS = {}
def build(name, parts):
    V, F, slot, pat, bones, BL = [], [], [], [], [], []
    off = 0
    for pr in parts:
        v = pr['v']; V.append(v); BL.append(pr['blink'] if pr['blink'] is not None else v)
        F += [tuple(i + off for i in f) for f in pr['f']]
        slot += [SLOT[pr['slot']]] * len(v)
        pat.append(pr['pattern'](v) if pr['pattern'] else np.zeros(len(v)))
        bones.append((pr['bone'], off, len(v), v)); off += len(v)
    V = np.concatenate(V)
    used = np.zeros(len(V), bool)
    for f in F: used[list(f)] = True
    remap = -np.ones(len(V), int); remap[used] = np.arange(used.sum())
    F = [tuple(int(remap[i]) for i in f) for f in F]
    me = bpy.data.meshes.new(name); me.from_pydata((V[used] * UNITS).tolist(), [], F); me.update()
    o = bpy.data.objects.new(name, me); col.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    for b, o0, n, v in bones:
        ws = b(v) if callable(b) else {b: np.ones(n)}
        for bn, w in ws.items():
            g = o.vertex_groups.get(bn) or o.vertex_groups.new(name=bn)
            for k in range(n):
                if used[o0 + k] and w[k] > 1e-4: g.add([int(remap[o0 + k])], float(w[k]), 'REPLACE')
    o['slot'] = np.array(slot)[used].tolist(); o['pat'] = np.concatenate(pat)[used].tolist()
    BLINKPOS[name] = np.concatenate(BL)[used] * UNITS
    return o
body = build('body', PARTS[:BODY_END])
hairs = [build(f'hair-{i}', PARTS[a:b]) for i, (a, b) in HAIRS.items()]
tri = lambda o: sum(len(p.vertices) - 2 for p in o.data.polygons)
TRIS = dict(body=tri(body), **{h.name: tri(h) for h in hairs})
print('tris', TRIS)

def v3(a): return Vector([float(x) * UNITS for x in a])
bpy.ops.object.armature_add(location=(0, 0, 0)); arm = bpy.context.object; arm.name = 'Rig'
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones; eb.remove(eb[0])
for name, (h, t, par) in BONES.items():
    b = eb.new(name); b.head = v3(h); b.tail = v3(t); b.roll = 0
    if par: b.parent = eb[par]; b.use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')
for o in [body] + hairs:
    o.parent = arm; m = o.modifiers.new('Armature', 'ARMATURE'); m.object = arm
    for bn in BONES:
        if bn not in o.vertex_groups: o.vertex_groups.new(name=bn)

# ---------------------------------------------------------------- occlusion bake (G), colours
scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'; scene.cycles.samples = 48
def select_only(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
def bake_ao(o, others):
    for x in [body] + hairs: x.hide_render = not (x is o or x in others)
    ao = o.data.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER'); o.data.color_attributes.active_color = ao
    select_only(o); bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    n = len(o.data.vertices); s = np.zeros(n); c = np.zeros(n)
    for li, l in enumerate(o.data.loops): s[l.vertex_index] += ao.data[li].color[0]; c[l.vertex_index] += 1
    o.data.color_attributes.remove(o.data.color_attributes['AO'])
    for x in [body] + hairs: x.hide_render = False
    a = s / np.maximum(c, 1)
    edges = np.array([e.vertices[:] for e in o.data.edges])
    for _ in range(3):
        acc = np.zeros(n); cnt = np.zeros(n)
        np.add.at(acc, edges[:, 0], a[edges[:, 1]]); np.add.at(acc, edges[:, 1], a[edges[:, 0]])
        np.add.at(cnt, edges[:, 0], 1); np.add.at(cnt, edges[:, 1], 1)
        a = 0.5 * a + 0.5 * acc / np.maximum(cnt, 1)
    return np.clip(0.35 + 0.65 * a, 0, 1)  # a jelly is lit through: keep occlusion soft
AO = {body.name: bake_ao(body, [])}
print('ao body', np.percentile(AO['body'], [1, 50, 99]))
for h in hairs: AO[h.name] = bake_ao(h, [body])
NOAO = {SLOT[s] for s in ('irisdark', 'eye', 'ink', 'white')}
for o in [body] + hairs:
    slot = np.array(o['slot']); pat = np.array(o['pat']); g = AO[o.name].copy(); g[np.isin(slot, list(NOAO))] = 1.0
    o['g'] = g.tolist()
    colattr = o.data.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for li, l in enumerate(o.data.loops):
        i = l.vertex_index
        colattr.data[li].color = (slot[i] * SLOT_STEP / 255, float(g[i]), float(pat[i]), 1.0)

body.shape_key_add(name='Basis'); blink = body.shape_key_add(name='Blink')
for v in body.data.vertices: blink.data[v.index].co = Vector(BLINKPOS['body'][v.index])
blink.value = 0.0
for h in hairs: h.shape_key_add(name='Basis'); h.shape_key_add(name='Blink').value = 0.0

# ---------------------------------------------------------------- poses and clips
pb = arm.pose.bones
REST = {b.name: arm.data.bones[b.name].matrix_local.to_3x3() for b in pb}
AIM = lambda x, y, z: ('aim', (x, y, z))
def cumulative(spec):
    out = {}
    def get(n):
        if n in out: return out[n]
        par = PARENT[n]; Wp = get(par) if par else Matrix.Identity(3)
        v = spec.get(n, (0, 0, 0))
        if isinstance(v, tuple) and len(v) == 2 and v[0] == 'aim':
            rest_dir = (Vector(BONES[n][1]) - Vector(BONES[n][0])).normalized()
            out[n] = (Wp @ rest_dir).rotation_difference(Vector(v[1]).normalized()).to_matrix() @ Wp
        else:
            out[n] = Wp @ Euler([math.radians(a) for a in v], 'XYZ').to_matrix()
        return out[n]
    for n in BONES: get(n)
    return out
SCALED = ['root', 'spine', 'head', 'hand.L', 'hand.R']
def apply_pose(spec):
    W = cumulative(spec)
    for n in BONES:
        par = PARENT[n]; Wp = W[par] if par else Matrix.Identity(3)
        local = REST[n].inverted() @ Wp.inverted() @ W[n] @ REST[n]
        pb[n].rotation_mode = 'QUATERNION'; pb[n].rotation_quaternion = local.to_quaternion(); pb[n].scale = (1, 1, 1)
    move = spec.get('_move', (0, 0, 0))
    pb['root'].location = REST['root'].inverted() @ Vector([m * UNITS for m in move])
    sx, sy, sz = spec.get('_sq', (1, 1, 1))
    pb['root'].scale = (sx, sz, sy)  # bone axes: X = world X, Y = world Z, Z = world -Y
    # jelly belly: the middle bulges sideways while the top lags (a second wobble on top of the whole-body squash)
    j = spec.get('_jig', 1.0); pb['spine'].scale = (j, 1 / j ** 0.5, j)
    hs = spec.get('_head', 1.0); pb['head'].scale = (hs, hs, hs)
    for side in 'LR':
        f = spec.get('_fist' + side, 1.0); pb[f'hand.{side}'].scale = (f, f, f)
def lowest():
    # evaluate the pose as set, with no action or NLA strip overriding it
    ad = arm.animation_data; act = ad.action if ad else None
    if ad:
        ad.action = None
        for t in ad.nla_tracks: t.mute = True
    bpy.context.view_layer.update()
    ev = body.evaluated_get(bpy.context.evaluated_depsgraph_get()); me = ev.to_mesh()
    co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co); ev.to_mesh_clear()
    if ad:
        ad.action = act
        for t in ad.nla_tracks: t.mute = False
    return (np.array(arm.matrix_world) @ np.c_[co.reshape(-1, 3), np.ones(len(co) // 3)].T)[2].min()
def lift_to_floor():
    # a pose never sinks the shoes into the floor: raise the root by whatever went below it
    z = lowest()
    if z < 0: pb['root'].location = pb['root'].location + REST['root'].inverted() @ Vector((0, 0, -z))
CLIPS = {}
def clip(name, keys):
    arm.animation_data_create()
    act = bpy.data.actions.new(name); arm.animation_data.action = act
    for f, spec in keys:
        apply_pose(spec)
        lift_to_floor()
        for n in BONES: pb[n].keyframe_insert('rotation_quaternion', frame=f)
        pb['root'].keyframe_insert('location', frame=f)
        for n in SCALED: pb[n].keyframe_insert('scale', frame=f)
    tr = arm.animation_data.nla_tracks.new(); tr.name = name; tr.strips.new(name, 1, act)
    arm.animation_data.action = None
    CLIPS[name] = (act, keys[-1][0])
relax = {'upperarm.L': (0, 12, 0), 'upperarm.R': (0, -12, 0)}
def P(base=None, **kw):
    out = dict(relax if base is None else base)
    for k, v in kw.items(): out[k if k.startswith('_') else k.replace('_', '.')] = v
    return out
def mirror(spec):
    out = {}
    for k, v in spec.items():
        if k.startswith('_'):
            out[{'_fistL': '_fistR', '_fistR': '_fistL'}.get(k, k)] = (-v[0], v[1], v[2]) if k == '_move' else v
            continue
        k2 = k.replace('.L', '.X').replace('.R', '.L').replace('.X', '.R')
        out[k2] = ('aim', (-v[1][0], v[1][1], v[1][2])) if (isinstance(v, tuple) and v[0] == 'aim') else (v[0], -v[1], -v[2])
    return out
def wobble(base, sq0, n=3, start=1, gap=4, decay=0.5):
    # jelly settle after a squash: overshoot back and forth, each smaller
    sx, sy, sz = sq0; out = []
    for i in range(n):
        k = (-decay) ** (i + 1)
        out.append((start + gap * (i + 1), P(base, _sq=(1 + (sx - 1) * k, 1 + (sy - 1) * k, 1 + (sz - 1) * k), _jig=1 + 0.06 * k)))
    return out

# Idle: a jelly breath, the top sways a beat behind
idle0 = P(_sq=(1, 1, 1))
idle1 = P(_sq=(1.035, 1.035, 0.955), _jig=1.03, spine=(2, 0, 0), head=(3, 0, 3), upperarm_L=(0, 20, 0), upperarm_R=(0, -20, 0))
idle2 = P(_sq=(0.985, 0.985, 1.02), _jig=0.99, spine=(-1, 0, 0), head=(-2, 0, -3))
clip('Idle', [(1, idle0), (18, idle1), (34, idle2), (48, idle0)])
# Walk: a waddle, side sway and a squash on each step
w_contact = P(hips=(0, 5, 6), chest=(0, -5, -8), head=(0, 4, 4), _move=(0, 0, -0.015), _sq=(1.06, 1.06, 0.94), _jig=1.03,
              thigh_L=(-32, 0, 0), foot_L=(18, 0, 0), thigh_R=(26, 0, 0), shin_R=(12, 0, 0), foot_R=(-14, 0, 0),
              upperarm_L=(35, 18, 0), upperarm_R=(-35, -18, 0))
w_pass = P(hips=(0, -2, 0), _move=(0, 0, 0.025), _sq=(0.97, 0.97, 1.04), thigh_L=(4, 0, 0), thigh_R=(-28, 0, 0), shin_R=(55, 0, 0), foot_R=(-20, 0, 0),
           upperarm_L=(5, 18, 0), upperarm_R=(-5, -18, 0))
clip('Walk', [(1, w_contact), (9, w_pass), (17, mirror(w_contact)), (25, mirror(w_pass)), (33, w_contact)])
# Run: lean in, arm pumps, a stretched airborne beat, a squash on contact
r_contact = P(hips=(0, 0, 10), chest=(0, 0, -14), spine=(14, 0, 0), head=(-6, 0, 0), _move=(0, 0, 0.0), _sq=(1.09, 1.09, 0.9), _jig=1.04,
              thigh_L=(-60, 0, 0), shin_L=(30, 0, 0), thigh_R=(38, 0, 0), shin_R=(60, 0, 0), foot_R=(-20, 0, 0),
              upperarm_L=(60, 25, 0), forearm_L=(-60, 0, 0), upperarm_R=(-60, -25, 0), forearm_R=(-50, 0, 0))
r_air = P(spine=(14, 0, 0), head=(-6, 0, 0), _move=(0, 0, 0.09), _sq=(0.93, 0.93, 1.1), _jig=0.97, thigh_L=(-20, 0, 0), shin_L=(45, 0, 0),
          thigh_R=(-35, 0, 0), shin_R=(100, 0, 0), upperarm_L=(10, 25, 0), forearm_L=(-60, 0, 0), upperarm_R=(-15, -25, 0), forearm_R=(-60, 0, 0))
clip('Run', [(1, r_contact), (6, r_air), (11, mirror(r_contact)), (16, mirror(r_air)), (21, r_contact)])
# Jump: deep squash, long stretch on launch, round tuck, big landing splat that wobbles out
j_crouch = P(spine=(16, 0, 0), head=(-10, 0, 0), _move=(0, 0, 0.0), _sq=(1.24, 1.24, 0.76), _jig=1.06, thigh_L=(-50, 0, 0), shin_L=(90, 0, 0), foot_L=(-35, 0, 0),
             thigh_R=(-50, 0, 0), shin_R=(90, 0, 0), foot_R=(-35, 0, 0), upperarm_L=(40, 10, 0), upperarm_R=(40, -10, 0))
j_launch = P(spine=(-6, 0, 0), _sq=(0.8, 0.8, 1.3), _jig=0.94, foot_L=(35, 0, 0), foot_R=(35, 0, 0),
             upperarm_L=AIM(0.35, -0.2, 0.92), upperarm_R=AIM(-0.35, -0.2, 0.92))
j_tuck = P(spine=(8, 0, 0), _sq=(1.02, 1.02, 0.98), thigh_L=(-75, 0, 0), shin_L=(100, 0, 0), thigh_R=(-45, 0, 0), shin_R=(80, 0, 0),
           upperarm_L=AIM(0.9, -0.2, 0.3), upperarm_R=AIM(-0.9, -0.2, 0.3))
j_land = P(j_crouch, _sq=(1.32, 1.32, 0.7), _jig=1.08)
clip('Jump', [(1, j_crouch), (5, j_launch), (11, j_tuck), (22, j_tuck), (25, j_land)] + wobble(P(), (1.32, 1.32, 0.7), start=25, gap=4) + [(41, P())])
clip('JumpUp', [(1, j_crouch), (5, j_launch), (10, j_tuck)])
clip('Air', [(1, j_tuck), (10, P(j_tuck, spine=(4, 0, 0), _sq=(0.98, 0.98, 1.03))), (20, j_tuck)])
clip('Land', [(1, j_land)] + wobble(P(), (1.32, 1.32, 0.7), start=1, gap=4) + [(17, P())])
# Stance (arena idle): left side forward, mitts up, a springy bounce
stance = P(hips=(0, 0, -10), chest=(4, 0, -4), spine=(6, 0, 0), head=(-4, 0, 8), _move=(0, 0, 0.0), _sq=(1.05, 1.05, 0.95),
           thigh_L=(-26, 0, -6), shin_L=(20, 0, 0), thigh_R=(18, 0, 8), shin_R=(26, 0, 0), foot_R=(-12, 0, 0),
           upperarm_L=AIM(0.45, -0.75, 0.3), forearm_L=AIM(0.0, -0.75, 0.66), upperarm_R=AIM(-0.55, -0.6, 0.2), forearm_R=AIM(0.1, -0.7, 0.7))
stance_dn = P(stance, _move=(0, 0, 0.0), _sq=(1.09, 1.09, 0.91), _jig=1.04, spine=(8, 0, 0))
clip('Stance', [(1, stance), (12, stance_dn), (24, stance)])
# Jab1: active on its first frame (roomboard judges on the press): the body stretches into the punch, the mitt pops big
jab = P(stance, hips=(0, 0, 6), chest=(8, 0, 14), spine=(10, 0, 0), head=(-4, 0, -6), _move=(0, -0.06, 0.0), _sq=(0.94, 1.12, 1.0), _jig=0.96,
        upperarm_R=AIM(0.06, -1.0, 0.08), forearm_R=AIM(0.03, -1.0, 0.08), hand_R=AIM(0.0, -1.0, 0.08), _fistR=1.6,
        upperarm_L=AIM(0.5, -0.6, 0.35), forearm_L=AIM(0.0, -0.7, 0.7), thigh_L=(-32, 0, -6), thigh_R=(24, 0, 8))
clip('Jab1', [(1, jab), (4, P(jab, chest=(8, 0, 16), _fistR=1.45)), (7, P(jab, _fistR=1.15, _sq=(1.04, 0.98, 0.98))), (13, stance)])
# SmashCharge: wind-up - squash down, twist away, mitt cocked back and swelling, shiver at full charge
charge = P(stance, hips=(0, 0, -10), chest=(-4, 0, -18), spine=(12, 0, 0), head=(-8, 0, 12), _move=(0, 0.05, 0.0), _sq=(1.16, 1.16, 0.84), _jig=1.06,
           thigh_L=(-40, 0, -6), shin_L=(50, 0, 0), thigh_R=(-10, 0, 8), shin_R=(55, 0, 0),
           upperarm_R=AIM(-0.6, 0.75, 0.2), forearm_R=AIM(-0.3, 0.6, 0.7), _fistR=1.3,
           upperarm_L=AIM(0.6, -0.75, 0.1), forearm_L=AIM(0.1, -0.9, 0.4))
charge_full = P(charge, _sq=(1.22, 1.22, 0.78), _move=(0, 0.06, 0.0), _fistR=1.5, _jig=1.08)
charge_shiver = P(charge_full, chest=(-4, 0, -21), _move=(0.012, 0.06, 0.0), _sq=(1.2, 1.24, 0.79))
clip('SmashCharge', [(1, stance), (6, charge), (14, charge_full), (16, charge_shiver), (18, charge_full), (20, charge_shiver), (22, charge_full)])
# Smash: active first frame - the whole jelly stretches forward, giant mitt; hold through hitstop; follow-through; splat; settle
smash = P(stance, hips=(0, 0, 10), chest=(16, 0, 20), spine=(18, 0, 0), head=(-10, 0, -10), _move=(0, -0.16, 0.0), _sq=(0.84, 1.2, 1.1), _jig=0.92,
          thigh_L=(-55, 0, -6), shin_L=(30, 0, 0), thigh_R=(30, 0, 8), foot_R=(20, 0, 0),
          upperarm_R=AIM(0.04, -1.0, 0.1), forearm_R=AIM(0.02, -1.0, 0.1), hand_R=AIM(0.0, -1.0, 0.1), _fistR=2.0,
          upperarm_L=AIM(0.7, 0.6, 0.0), forearm_L=AIM(0.5, 0.4, 0.7))
smash_follow = P(smash, chest=(20, 0, 26), _sq=(0.9, 1.1, 1.05), _fistR=1.6, _move=(0, -0.18, 0.0))
smash_settle = P(stance, _move=(0, -0.07, 0.0), _sq=(1.14, 1.14, 0.86), _jig=1.06, chest=(10, 0, 10), spine=(14, 0, 0))
clip('Smash', [(1, smash), (5, smash), (9, smash_follow), (15, smash_settle), (19, P(stance, _move=(0, -0.05, 0.0), _sq=(0.96, 0.96, 1.05))), (24, stance)])
# HurtLight: the top snaps back, the body dents in on contact and springs back
hl0 = P(stance, spine=(-14, 0, 6), chest=(-12, 0, 0), head=(-22, 0, 10), _head=0.9, _move=(0, 0.03, -0.015), _sq=(1.14, 1.14, 0.86), _jig=1.08,
        upperarm_L=AIM(0.8, 0.1, 0.3), upperarm_R=AIM(-0.8, 0.2, 0.35))
hl1 = P(hl0, _sq=(0.94, 0.94, 1.08), _jig=0.96, _head=1.06, head=(-14, 0, 6))
clip('HurtLight', [(1, hl0), (4, hl1), (8, P(hl0, _sq=(1.03, 1.03, 0.97), _jig=1.0, _head=1.0, head=(-6, 0, 3))), (14, stance)])
# HurtHeavy: folded by the blow, skids back, a big splat then a wobbling rebound
hh0 = P(stance, spine=(16, 0, 0), chest=(8, 0, 0), head=(-4, 0, 0), _head=0.88, _move=(0, 0.1, 0.0), _sq=(1.3, 1.3, 0.72), _jig=1.1,
        thigh_L=(-30, 0, 0), shin_L=(40, 0, 0), thigh_R=(-20, 0, 0), shin_R=(40, 0, 0),
        upperarm_L=AIM(0.8, 0.4, 0.5), upperarm_R=AIM(-0.8, 0.4, 0.5))
hh1 = P(hh0, spine=(-8, 0, 0), chest=(-10, 0, 0), head=(-16, 0, 0), _head=1.1, _move=(0, 0.2, 0.0), _sq=(0.84, 0.84, 1.2), _jig=0.94)
hh2 = P(hh1, spine=(6, 0, 0), chest=(4, 0, 0), head=(-6, 0, 0), _head=1.0, _move=(0, 0.24, 0.0), _sq=(1.1, 1.1, 0.9), _jig=1.04)
hh3 = P(stance, _move=(0, 0.24, 0.0), _sq=(0.97, 0.97, 1.04))
clip('HurtHeavy', [(1, hh0), (5, hh1), (10, hh2), (15, hh3), (20, P(stance, _move=(0, 0.24, 0.0))), (24, P(stance, _move=(0, 0.24, 0.0)))])
# Fly (launched): stretched along the flight, limbs trailing, the stretch pulses
fly = P(spine=(-28, 0, 0), chest=(-20, 0, 0), head=(-18, 0, 0), _sq=(0.82, 0.82, 1.24), _jig=0.94, thigh_L=(-40, 0, 0), shin_L=(60, 0, 0),
        thigh_R=(-10, 0, 0), shin_R=(80, 0, 0), upperarm_L=AIM(0.6, -0.5, 0.6), upperarm_R=AIM(-0.6, -0.5, 0.6))
clip('Fly', [(1, fly), (8, P(fly, _sq=(0.88, 0.88, 1.16), upperarm_L=AIM(0.75, -0.3, 0.6), upperarm_R=AIM(-0.75, -0.3, 0.6))), (16, fly)])
scene.frame_start, scene.frame_end = 1, 48

# ---------------------------------------------------------------- export
def export(path, objs, color_attr, materials):
    for o in objs:
        if o.type == 'MESH':
            o.data.color_attributes.active_color = o.data.color_attributes[color_attr]
            o.data.color_attributes.render_color_index = o.data.color_attributes.active_color_index
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    kw = dict(filepath=path, export_format='GLB', use_selection=True, export_animations=True, export_animation_mode='NLA_TRACKS',
              export_texcoords=False, export_yup=True, export_skins=True, export_morph=True, export_morph_normal=False,
              export_materials='EXPORT' if materials else 'NONE', export_force_sampling=False, export_optimize_animation_size=True,
              export_anim_single_armature=True, export_optimize_animation_keep_anim_armature=True, export_def_bones=False)
    try:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE', export_all_vertex_colors=False)
    except TypeError:
        bpy.ops.export_scene.gltf(**kw, export_vertex_color='ACTIVE')
out = os.path.join(OUTDIR, 'characters.glb')
export(out, [body, arm] + hairs, 'Col', False)
# same compression as generate.py: scene-wide quantization, so every part lines up on the one skin (precedent 2026-12-01)
subprocess.run(['npx', '-y', '@gltf-transform/cli@4.5.1', 'meshopt', '--quantization-volume', 'scene', out, out], check=True, stdout=subprocess.DEVNULL)
print('clips', list(CLIPS), 'bones', len(BONES))
assert TRIS['body'] + max(v for k, v in TRIS.items() if k != 'body') <= 10000, TRIS
assert len(BONES) <= 24
