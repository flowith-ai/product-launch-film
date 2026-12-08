# tonearm80.py - a product-design-grade straight tonearm for the Tonnari launch film, built at 80x real scale.
# Original design (no real product copied). Everything is modelled in real millimetres and converted with S (1 mm real
# = 0.08 m in the film world). Turned parts are lathed from filleted 2D profiles (with support loops so smooth shading
# never smears across flat faces), plates are bevelled 2D extrusions, the knurls are real pyramid geometry.
#
#   import tonearm80
#   arm = tonearm80.build(pivot_xy=(14.0, 10.2), stylus_xy=(8.46, -7.34), spindle_xy=(0, 0),
#                         plinth_z=0.0, record_top_z=1.02, collection=None, lift_angle_deg=0.0)
#
# Returns a dict with keys: root, yaw, lift (empties: root on the plinth at the pivot; yaw at the bearing axle; lift
# rotates about the horizontal axle - keyframe lift.rotation_euler.y = -angle to cue), stylus_tip (Vector, world),
# cartridge, headshell, counterweight, armtube, diamond (objects), objects (list), materials (dict name -> material),
# focus_points (dict of world Vectors: tip, cartridge, headshell, pivot, counterweight, lift_lever), effective_length (m),
# offset_angle_deg (cartridge axis vs. the pivot->stylus line), tube_offset_deg (cartridge axis vs. the tube), overhang (m),
# stylus_xy, yaw_deg, collection. Optional kwarg record_radius=12.0 places the arm rest / cue bar outside the record.
# Assumes the record turns clockwise seen from above (the cartridge faces the groove motion).
#
# Material values: base colours / IOR from Physically Based (physicallybased.info, CC0):
#   Aluminium (0.916, 0.923, 0.924) metallic, Stainless steel (0.669, 0.639, 0.598) metallic,
#   Chromium (0.654, 0.685, 0.701) metallic, Diamond IOR 2.4168. Roughness is chosen per finish.
# No external textures: all materials are procedural nodes.
import bpy, bmesh, math
from mathutils import Vector, Matrix

S = 0.08                      # metres per real millimetre (80x)
TAU = 2.0 * math.pi
DEG = math.pi / 180.0

ALU = (0.916, 0.923, 0.924)     # physicallybased.info Aluminium
STAINLESS = (0.669, 0.639, 0.598)
CHROMIUM = (0.654, 0.685, 0.701)
DIAMOND_IOR = 2.4168

# ----------------------------------------------------------------------------------------- arm design (real mm)
Z_ARM = 26.2          # tube axis above the record surface (parallel to the record)
X_KNEE = -30.0        # headshell knee on the cartridge axis, behind the stylus
NECK = 7.0            # knee -> socket front face, along the tube
SOCKET_LEN = 11.0
CW_X = -60.0          # counterweight centre behind the pivot
HOLES = (-11.4, -24.1)  # cartridge mounting holes (half-inch spacing) on the cartridge axis, from the tip


# ========================================================================================= small math helpers
def _v(*a):
    return Vector(a)


def _frame(origin, zaxis, xhint=(1, 0, 0)):
    """4x4 matrix with local Z = zaxis, local X as close as possible to xhint (both in parent space)."""
    z = Vector(zaxis).normalized()
    x = Vector(xhint)
    x = (x - z * x.dot(z))
    if x.length < 1e-6:
        x = Vector((0, 1, 0)) if abs(z.y) < 0.9 else Vector((1, 0, 0))
        x = (x - z * x.dot(z))
    x.normalize()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


def _rot2(v, ang):
    c, s = math.cos(ang), math.sin(ang)
    return Vector((v.x * c - v.y * s, v.x * s + v.y * c))


def _smooth01(x):
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def _fillet(pts, closed=False, seg90=6, sup=0.06):
    """pts: [(x, y, fillet_r, mat)]; returns [(x, y, mat)] with circular fillets and support points."""
    n = len(pts)
    P = [Vector((p[0], p[1])) for p in pts]
    F = [p[2] if len(p) > 2 else 0.0 for p in pts]
    M = [p[3] if len(p) > 3 else 0 for p in pts]
    out = []
    for i in range(n):
        if not closed and (i == 0 or i == n - 1):
            out.append((P[i].x, P[i].y, M[i]))
            continue
        a, b, c = P[i - 1], P[i], P[(i + 1) % n]
        m_in, m_out = M[i - 1], M[i]
        d1, d2 = b - a, c - b
        if d1.length < 1e-9 or d2.length < 1e-9 or F[i] <= 0:
            out.append((b.x, b.y, m_out))
            continue
        l1, l2 = d1.length, d2.length
        d1.normalize(); d2.normalize()
        turn = math.acos(max(-1.0, min(1.0, d1.dot(d2))))
        if turn < 1e-3:
            out.append((b.x, b.y, m_out))
            continue
        f = F[i]
        td = f * math.tan(turn / 2)
        lim = 0.49 * min(l1, l2)
        if td > lim:
            td = lim
            f = td / math.tan(turn / 2)
        A = b - d1 * td
        cr = d1.x * d2.y - d1.y * d2.x
        nrm = Vector((-d1.y, d1.x)) if cr > 0 else Vector((d1.y, -d1.x))
        C = A + nrm * f
        k = max(2, int(math.ceil(turn / (math.pi / 2) * seg90)))
        a0 = math.atan2(A.y - C.y, A.x - C.x)
        sg = 1 if cr > 0 else -1
        for j in range(k + 1):
            ang = a0 + sg * turn * j / k
            out.append((C.x + f * math.cos(ang), C.y + f * math.sin(ang), m_in if j < k / 2 else m_out))
    if sup > 0:
        res = []
        cnt = len(out)
        for i in range(cnt):
            res.append(out[i])
            if not closed and i == cnt - 1:
                break
            p, q = Vector(out[i][:2]), Vector(out[(i + 1) % cnt][:2])
            L = (q - p).length
            if L > 6 * sup:
                d = (q - p) / L
                m = out[i][2]
                res.append(((p + d * sup).x, (p + d * sup).y, m))
                res.append(((q - d * sup).x, (q - d * sup).y, m))
        out = res
    return out


def _ring_bm(rings, segs, closed=False, sharp_deg=38.0, flat=(), bm=None, phase=0.0):
    """Loft of rings around local Z. rings: [(r, z, mat)], r = float, list of `segs` radii, or 0/None (pole).
    Units: mm (converted to metres). Profile convention: bottom axis -> outward -> up -> inward (outward normals)."""
    own = bm is None
    if own:
        bm = bmesh.new()
    angs = [phase + TAU * j / segs for j in range(segs)]
    cs = [(math.cos(a), math.sin(a)) for a in angs]
    V = []
    prof = []
    for (r, z, m) in rings:
        if r is None or (not isinstance(r, (list, tuple)) and r < 1e-7):
            V.append([bm.verts.new((0.0, 0.0, z * S))])
            prof.append((0.0, z))
        else:
            rr = r if isinstance(r, (list, tuple)) else [r] * segs
            V.append([bm.verts.new((rr[j] * S * cs[j][0], rr[j] * S * cs[j][1], z * S)) for j in range(segs)])
            prof.append((sum(rr) / segs, z))
    nr = len(rings)
    nb = nr if closed else nr - 1
    for i in range(nb):
        A, B = V[i], V[(i + 1) % nr]
        m = rings[i][2]
        if len(A) == 1 and len(B) == 1:
            continue
        for j in range(segs):
            j1 = (j + 1) % segs
            if len(A) == 1:
                vs = (A[0], B[j1], B[j])
            elif len(B) == 1:
                vs = (A[j], A[j1], B[0])
            else:
                vs = (A[j], A[j1], B[j1], B[j])
            try:
                f = bm.faces.new(vs)
            except ValueError:
                continue
            f.material_index = m
            f.smooth = i not in flat
    # sharp rings where the profile turns hard
    for i in range(nr):
        if not closed and (i == 0 or i == nr - 1):
            continue
        if len(V[i]) == 1:
            continue
        p0, p1, p2 = (Vector(prof[(i - 1) % nr]), Vector(prof[i]), Vector(prof[(i + 1) % nr]))
        d1, d2 = p1 - p0, p2 - p1
        if d1.length < 1e-9 or d2.length < 1e-9:
            continue
        ang = d1.angle(d2)
        if ang > sharp_deg * DEG:
            for j in range(segs):
                e = bm.edges.get((V[i][j], V[i][(j + 1) % segs]))
                if e:
                    e.smooth = False
    return bm


def _lathe_bm(pts, segs=128, closed=False, seg90=6, sup=0.06, flat=()):
    prof = _fillet(pts, closed=closed, seg90=seg90, sup=sup)
    return _ring_bm([(p[0], p[1], p[2]) for p in prof], segs, closed=closed, flat=flat)


def _poly_area(pts):
    n = len(pts)
    return 0.5 * sum(pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y for i in range(n))


def _offset_poly(pts, d):
    """Offset a CCW polygon outward by d (negative = inward), mitred."""
    n = len(pts)
    out = []
    for i in range(n):
        p0, p1, p2 = pts[i - 1], pts[i], pts[(i + 1) % n]
        e1 = (p1 - p0).normalized()
        e2 = (p2 - p1).normalized()
        n1 = Vector((e1.y, -e1.x))
        n2 = Vector((e2.y, -e2.x))
        m = n1 + n2
        m = m.normalized() if m.length > 1e-6 else n1
        out.append(p1 + m * (d / max(0.3, m.dot(n1))))
    return out


def _plate_bm(outer, holes, thick, ch=0.45, rr=0.18, strip=0.35):
    """Machined plate: outline (+ holes) in local XY (mm), z 0..thick, 45 deg chamfers with rounded transitions
    on both faces. Material 0 = faces/walls, 1 = the (diamond-cut) chamfers. Caps are flat-shaded."""
    prof = _fillet([(-ch - strip, 0.0, 0.0, 0), (-ch, 0.0, rr, 1), (0.0, ch, rr, 0), (0.0, thick - ch, rr, 1),
                    (-ch, thick, rr, 0), (-ch - strip, thick, 0.0, 0)], closed=False, seg90=5, sup=0.04)
    bm = bmesh.new()

    def ccw(pts):
        v = [Vector((p[0], p[1])) for p in pts]
        return v if _poly_area(v) > 0 else v[::-1]
    loops = [(ccw(outer), 1.0)] + [(ccw(hh), -1.0) for hh in holes]
    caps = ([], [])
    for poly, sgn in loops:
        n = len(poly)
        rings = []
        for (off, z, m) in prof:
            pts = _offset_poly(poly, off * sgn)
            rings.append([bm.verts.new((q.x * S, q.y * S, z * S)) for q in pts])
        for i in range(len(rings) - 1):
            A, Bq = rings[i], rings[i + 1]
            for j in range(n):
                j1 = (j + 1) % n
                f = bm.faces.new((A[j], A[j1], Bq[j1], Bq[j]))
                f.smooth = True
                f.material_index = prof[i][2]
        for k, R in ((0, rings[0]), (1, rings[-1])):
            for j in range(n):
                caps[k].append(bm.edges.get((R[j], R[(j + 1) % n])))
    for k in (0, 1):
        res = bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=caps[k], normal=(0, 0, 1))
        for g in res["geom"]:
            if isinstance(g, bmesh.types.BMFace):
                g.smooth = False
                g.material_index = 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def _sharpen(bm, deg):
    """All faces smooth, edges sharper than `deg` marked sharp."""
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0.0) > deg * DEG:
            e.smooth = False
    return bm


def _hexr(theta, af):
    a = af / 2.0
    t = ((theta / DEG + 30.0) % 60.0) - 30.0
    return a / math.cos(t * DEG)


def _catmull(ctrl, per=10):
    P = [Vector(c) for c in ctrl]
    P = [P[0] * 2 - P[1]] + P + [P[-1] * 2 - P[-2]]
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for k in range(per):
            t = k / per
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2].copy())
    return out


def _sweep_bm(path, radius, segs=40, rfun=None):
    """Tube along a path of mm Vectors (parallel-transport frames). rfun(u in 0..1) -> radius multiplier."""
    bm = bmesh.new()
    n = len(path)
    T = []
    for i in range(n):
        a = path[max(0, i - 1)]
        b = path[min(n - 1, i + 1)]
        T.append((b - a).normalized())
    ref = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    N = (ref - T[0] * ref.dot(T[0])).normalized()
    rings = []
    L = [0.0]
    for i in range(1, n):
        L.append(L[-1] + (path[i] - path[i - 1]).length)
    for i in range(n):
        if i > 0:
            N = (N - T[i] * N.dot(T[i])).normalized()
        B = T[i].cross(N)
        r = radius * (rfun(L[i] / L[-1]) if rfun else 1.0)
        ring = []
        for j in range(segs):
            a = TAU * j / segs
            p = path[i] + (N * math.cos(a) + B * math.sin(a)) * r
            ring.append(bm.verts.new(p * S))
        rings.append(ring)
    for i in range(n - 1):
        A, Bq = rings[i], rings[i + 1]
        for j in range(segs):
            j1 = (j + 1) % segs
            f = bm.faces.new((A[j], A[j1], Bq[j1], Bq[j]))
            f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return bm


def _knurl_bm(R, z0, z1, pitch, depth, flat=True):
    """Diamond knurl band around local Z: real square pyramids (crest R, roots R-depth); edge rows at root radius."""
    bm = bmesh.new()
    nc = 2 * max(8, int(round(math.pi * R / pitch)))
    nrow = max(2, int(round((z1 - z0) / (pitch / 2.0))))
    dz = (z1 - z0) / nrow
    V = []
    for j in range(nrow + 1):
        row = []
        for i in range(nc):
            crest = ((i + j) % 2 == 0) and 0 < j < nrow
            r = R if crest else R - depth
            a = TAU * i / nc
            row.append(bm.verts.new((r * S * math.cos(a), r * S * math.sin(a), (z0 + j * dz) * S)))
        V.append(row)
    for j in range(nrow + 1):
        for i in range(nc):
            if (i + j) % 2:
                continue
            c = V[j][i]
            E = V[j][(i + 1) % nc]
            W = V[j][(i - 1) % nc]
            Nn = V[j + 1][i] if j < nrow else None
            Ss = V[j - 1][i] if j > 0 else None
            for (p, q) in ((E, Nn), (Nn, W), (W, Ss), (Ss, E)):
                if p is None or q is None:
                    continue
                f = bm.faces.new((c, p, q))
                f.smooth = not flat
    return bm


# ========================================================================================= material helpers
def _link(nt, a, b):
    nt.links.new(a, b)


def _math(nt, op, a, b=None, c=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for i, v in enumerate((a, b, c)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0]


def _vmath(nt, op, a, b=None):
    n = nt.nodes.new("ShaderNodeVectorMath")
    n.operation = op
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (tuple, list, Vector)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n.outputs[0] if op not in ("LENGTH", "DOT_PRODUCT", "DISTANCE") else n.outputs["Value"]


def _objxyz(nt):
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sx = nt.nodes.new("ShaderNodeSeparateXYZ")
    _link(nt, tc.outputs["Object"], sx.inputs[0])
    return tc.outputs["Object"], sx.outputs[0], sx.outputs[1], sx.outputs[2]


def _combine(nt, x, y, z):
    n = nt.nodes.new("ShaderNodeCombineXYZ")
    for i, v in enumerate((x, y, z)):
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            _link(nt, v, n.inputs[i])
    return n.outputs[0]


def _mixf(nt, fac, a, b):
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = 'FLOAT'
    for sock, v in ((n.inputs[0], fac), (n.inputs[2], a), (n.inputs[3], b)):
        if isinstance(v, (int, float)):
            sock.default_value = v
        else:
            _link(nt, v, sock)
    return n.outputs[0]


def _mixc(nt, fac, a, b):
    n = nt.nodes.new("ShaderNodeMix")
    n.data_type = 'RGBA'
    _link(nt, fac, n.inputs[0]) if not isinstance(fac, (int, float)) else None
    for sock, v in ((n.inputs[6], a), (n.inputs[7], b)):
        if isinstance(v, (tuple, list)):
            sock.default_value = (*v, 1.0) if len(v) == 3 else v
        else:
            _link(nt, v, sock)
    return n.outputs[2]


def _noise(nt, vec, scale, detail=2.0, rough=0.5):
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["Roughness"].default_value = rough
    if vec is not None:
        _link(nt, vec, n.inputs["Vector"])
    return n.outputs[0]


def _new_mat(name, color, metal, rough, **kw):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    p = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    p.inputs["Base Color"].default_value = (*color, 1.0)
    p.inputs["Metallic"].default_value = metal
    p.inputs["Roughness"].default_value = rough
    names = {"aniso": "Anisotropic", "ior": "IOR", "trans": "Transmission Weight", "coat": "Coat Weight",
             "coat_rough": "Coat Roughness", "spec": "Specular IOR Level", "sheen": "Sheen Weight",
             "sheen_rough": "Sheen Roughness", "abbe": "Transmission Dispersion Abbe Number",
             "disp": "Transmission Dispersion Scale"}
    for k, v in kw.items():
        if names.get(k) in p.inputs:
            p.inputs[names[k]].default_value = v
    m.diffuse_color = (*color, 1.0)
    return m, nt, p


def _tangent(nt, p, kind):
    """kind: 'circ' = around object Z (axial brushing on a tube: grooves along Z, highlight wraps around);
    'merid' = along the lathe meridian (turned finish: concentric grooves); 'objy' = object Y (plate brushed along X)."""
    if kind == 'circ':
        t = nt.nodes.new("ShaderNodeTangent")
        t.direction_type = 'RADIAL'
        t.axis = 'Z'
        _link(nt, t.outputs[0], p.inputs["Tangent"])
        return
    vt = nt.nodes.new("ShaderNodeVectorTransform")
    vt.vector_type = 'VECTOR'
    vt.convert_from = 'OBJECT'
    vt.convert_to = 'WORLD'
    if kind == 'objy':
        vt.inputs["Vector"].default_value = (0.0, 1.0, 0.0)
    else:
        co, x, y, z = _objxyz(nt)
        rad = _vmath(nt, 'NORMALIZE', _combine(nt, x, y, 0.0))
        _link(nt, _vmath(nt, 'ADD', rad, (0.0, 0.0, 1.0)), vt.inputs["Vector"])
    _link(nt, vt.outputs[0], p.inputs["Tangent"])


def _rough_lines(nt, p, rough, amp, vec, scale, bump=0.0, bdist=0.0004):
    """Roughness variation (and optional micro bump) from a noise sampled on `vec`."""
    nz = _noise(nt, vec, scale, 3.0, 0.6)
    r = _math(nt, 'ADD', _math(nt, 'MULTIPLY', _math(nt, 'SUBTRACT', nz, 0.5), amp), rough, clamp=True)
    _link(nt, r, p.inputs["Roughness"])
    if bump > 0:
        b = nt.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = bump
        b.inputs["Distance"].default_value = bdist
        _link(nt, nz, b.inputs["Height"])
        _link(nt, b.outputs[0], p.inputs["Normal"])
    return nz


def _tick_mask(nt, mode, prm):
    """Procedural engraved scale marks in object space (metres). Returns a 0/1 mask socket."""
    co, x, y, z = _objxyz(nt)
    ang = _math(nt, 'ARCTAN2', y, x)                              # radians, -pi..pi
    if mode == 'vscale':                                           # ticks stacked along Z on a cylinder
        zz = _math(nt, 'DIVIDE', _math(nt, 'SUBTRACT', z, prm['z0']), prm['dz'])
        idx = _math(nt, 'ROUND', zz)
        dist = _math(nt, 'MULTIPLY', _math(nt, 'ABSOLUTE', _math(nt, 'SUBTRACT', zz, idx)), prm['dz'])
        line = _math(nt, 'LESS_THAN', dist, prm['hw'])
        u = _math(nt, 'MULTIPLY', ang, prm['R'])
        along = u
    else:                                                          # angular ticks
        deg = _math(nt, 'MULTIPLY', ang, 180.0 / math.pi)
        rel = _math(nt, 'MODULO', _math(nt, 'ADD', deg, 720.0 - prm['a0']), 360.0)
        t = _math(nt, 'DIVIDE', rel, prm['step'])
        idx = _math(nt, 'ROUND', t)
        darc = _math(nt, 'MULTIPLY', _math(nt, 'ABSOLUTE', _math(nt, 'SUBTRACT', t, idx)), prm['step'] * DEG * prm['R'])
        line = _math(nt, 'LESS_THAN', darc, prm['hw'])
        if mode == 'ring':
            along = _math(nt, 'MULTIPLY', _math(nt, 'SUBTRACT', z, prm['z_edge']), prm['sign'])
        else:  # disc: measured inward from the outer radius, only on the top face
            r = _vmath(nt, 'LENGTH', _combine(nt, x, y, 0.0))
            along = _math(nt, 'SUBTRACT', prm['R'], r)
    in_range = _math(nt, 'MULTIPLY', _math(nt, 'GREATER_THAN', idx, -0.5), _math(nt, 'LESS_THAN', idx, prm['n'] + 0.5))
    lng = _math(nt, 'LESS_THAN', _math(nt, 'MODULO', _math(nt, 'ADD', idx, 1000.0 * prm['long_every']), prm['long_every']), 0.5)
    med = _math(nt, 'LESS_THAN', _math(nt, 'MODULO', _math(nt, 'ADD', idx, 1000.0 * prm.get('med_every', 1e6)), prm.get('med_every', 1e6)), 0.5)
    L = _math(nt, 'ADD', prm['short'], _math(nt, 'MULTIPLY', med, prm.get('med', prm['short']) - prm['short']))
    L = _mixf(nt, lng, L, prm['long'])
    seg = _math(nt, 'MULTIPLY', _math(nt, 'GREATER_THAN', along, prm.get('start', 0.0)), _math(nt, 'LESS_THAN', along, L))
    mask = _math(nt, 'MULTIPLY', _math(nt, 'MULTIPLY', line, in_range), seg)
    if mode == 'disc':
        mask = _math(nt, 'MULTIPLY', mask, _math(nt, 'GREATER_THAN', z, prm['ztop']))
    return mask


def _apply_ticks(nt, p, mask, base_col, base_rough, base_metal, tick_col, tick_rough, bump=0.6, bdist=0.0015):
    _link(nt, _mixc(nt, mask, base_col, tick_col), p.inputs["Base Color"])
    rin = p.inputs["Roughness"].links[0].from_socket if p.inputs["Roughness"].is_linked else base_rough
    _link(nt, _mixf(nt, mask, rin, tick_rough), p.inputs["Roughness"])
    _link(nt, _mixf(nt, mask, base_metal, 0.0), p.inputs["Metallic"])
    if bump > 0:
        b = nt.nodes.new("ShaderNodeBump")
        b.invert = True
        b.inputs["Strength"].default_value = bump
        b.inputs["Distance"].default_value = bdist
        _link(nt, mask, b.inputs["Height"])
        _link(nt, b.outputs[0], p.inputs["Normal"])


def _make_materials():
    M = {}
    # brushed aluminium tube: grooves run along the tube (object Z), so the anisotropic tangent wraps around it
    m, nt, p = _new_mat("ta_alu_brushed", ALU, 1.0, 0.22, aniso=0.75)
    _tangent(nt, p, 'circ')
    co, x, y, z = _objxyz(nt)
    _rough_lines(nt, p, 0.22, 0.10, _vmath(nt, 'MULTIPLY', co, (900.0, 900.0, 3.0)), 1.0, bump=0.04, bdist=0.0003)
    M['alu_brushed'] = m
    # brushed headshell plate: brushed along the cartridge axis (object X)
    m, nt, p = _new_mat("ta_alu_plate", ALU, 1.0, 0.24, aniso=0.7)
    _tangent(nt, p, 'objy')
    co, x, y, z = _objxyz(nt)
    _rough_lines(nt, p, 0.24, 0.10, _vmath(nt, 'MULTIPLY', co, (3.0, 900.0, 900.0)), 1.0, bump=0.04, bdist=0.0003)
    M['alu_plate'] = m
    # turned aluminium (concentric lathe finish)
    for key, rough, an in (('alu_turned', 0.16, 0.55), ('alu_polished', 0.06, 0.35)):
        m, nt, p = _new_mat("ta_" + key, ALU, 1.0, rough, aniso=an)
        _tangent(nt, p, 'merid')
        co, x, y, z = _objxyz(nt)
        r = _vmath(nt, 'LENGTH', _combine(nt, x, y, 0.0))
        _rough_lines(nt, p, rough, 0.06, _combine(nt, _math(nt, 'MULTIPLY', r, 700.0), _math(nt, 'MULTIPLY', z, 700.0), 0.0), 1.0, bump=0.02, bdist=0.0002)
        M[key] = m
    # bead-blasted satin aluminium
    m, nt, p = _new_mat("ta_alu_satin", ALU, 1.0, 0.36)
    co, x, y, z = _objxyz(nt)
    _rough_lines(nt, p, 0.36, 0.08, co, 400.0, bump=0.05, bdist=0.0002)
    M['alu_satin'] = m
    # black anodised (sealed): dark dielectric with a thin clear layer
    m, nt, p = _new_mat("ta_black_anod", (0.016, 0.016, 0.018), 0.0, 0.34, coat=0.25, coat_rough=0.22, spec=0.55)
    co, x, y, z = _objxyz(nt)
    _rough_lines(nt, p, 0.34, 0.08, co, 300.0, bump=0.03, bdist=0.0002)
    M['black_anod'] = m
    # matte graphite cartridge body
    m, nt, p = _new_mat("ta_graphite", (0.014, 0.0145, 0.016), 0.0, 0.42, spec=0.38)
    co, x, y, z = _objxyz(nt)
    _rough_lines(nt, p, 0.42, 0.10, co, 500.0, bump=0.06, bdist=0.0002)
    M['graphite'] = m
    # stainless steel: turned drum and knurl
    m, nt, p = _new_mat("ta_stainless", STAINLESS, 1.0, 0.13, aniso=0.5)
    _tangent(nt, p, 'merid')
    co, x, y, z = _objxyz(nt)
    r = _vmath(nt, 'LENGTH', _combine(nt, x, y, 0.0))
    _rough_lines(nt, p, 0.13, 0.05, _combine(nt, _math(nt, 'MULTIPLY', r, 700.0), _math(nt, 'MULTIPLY', z, 700.0), 0.0), 1.0, bump=0.02, bdist=0.0002)
    M['stainless'] = m
    M['alu_cant'] = _new_mat("ta_alu_cantilever", ALU, 1.0, 0.24)[0]
    m, nt, p = _new_mat("ta_stainless_knurl", STAINLESS, 1.0, 0.24)
    M['stainless_knurl'] = m
    m, nt, p = _new_mat("ta_alu_knurl", ALU, 1.0, 0.26)
    M['alu_knurl'] = m
    M['chrome'] = _new_mat("ta_chrome", CHROMIUM, 1.0, 0.07)[0]
    M['black_oxide'] = _new_mat("ta_black_oxide", (0.07, 0.07, 0.075), 0.85, 0.30)[0]
    M['rubber'] = _new_mat("ta_rubber", (0.014, 0.014, 0.015), 0.0, 0.78, sheen=0.25, sheen_rough=0.6, spec=0.4)[0]
    M['cable'] = _new_mat("ta_cable", (0.018, 0.018, 0.019), 0.0, 0.48, spec=0.5)[0]
    M['mark_bright'] = _new_mat("ta_mark_bright", (0.62, 0.63, 0.64), 0.0, 0.55)[0]
    M['mark_dark'] = _new_mat("ta_mark_dark", (0.012, 0.012, 0.013), 0.0, 0.6)[0]
    # diamond: physicallybased.info IOR 2.4168, dispersion from its Abbe number (~55)
    M['diamond'] = _new_mat("ta_diamond", (1.0, 1.0, 1.0), 0.0, 0.0, ior=DIAMOND_IOR, trans=1.0, disp=1.0, abbe=55.3)[0]
    return M


def _scale_material(name, base, mode, prm, tick_col, tick_rough=0.55):
    """base: (color, metal, rough, tangent kind or None)."""
    col, metal, rough, tan = base
    m, nt, p = _new_mat(name, col, metal, rough, aniso=0.45 if tan else 0.0, coat=0.0 if metal else 0.2)
    if tan:
        _tangent(nt, p, tan)
    co, x, y, z = _objxyz(nt)
    _rough_lines(nt, p, rough, 0.06, co, 400.0)
    mask = _tick_mask(nt, mode, prm)
    _apply_ticks(nt, p, mask, col, rough, metal, tick_col, tick_rough)
    return m


# ========================================================================================= builder
class _Builder:
    def __init__(self, coll):
        self.coll = coll
        self.objects = []

    def empty(self, name, parent, M, size=0.5):
        o = bpy.data.objects.new("ta_" + name, None)
        o.empty_display_type = 'PLAIN_AXES'
        o.empty_display_size = size
        self.coll.objects.link(o)
        o.parent = parent
        o.matrix_basis = M
        self.objects.append(o)
        return o

    def obj(self, name, data, mats, parent, M):
        if isinstance(data, bmesh.types.BMesh):
            me = bpy.data.meshes.new("ta_" + name)
            data.to_mesh(me)
            data.free()
        else:
            me = data
            me.name = "ta_" + name
        me.materials.clear()
        for m in (mats if isinstance(mats, (list, tuple)) else [mats]):
            me.materials.append(m)
        o = bpy.data.objects.new("ta_" + name, me)
        self.coll.objects.link(o)
        o.parent = parent
        o.matrix_basis = M
        self.objects.append(o)
        return o

    def _eval_mesh(self, data):
        o = bpy.data.objects.new("ta_tmp", data)
        bpy.context.scene.collection.objects.link(o)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        bpy.data.objects.remove(o)
        return me

    def extrude(self, outlines, thick, bevel, res=4):
        """2D outlines (mm, first = outer, rest = holes) in local XY, extruded symmetric along local Z, round bevel."""
        cu = bpy.data.curves.new("ta_tmp", 'CURVE')
        cu.dimensions = '2D'
        cu.fill_mode = 'BOTH'
        for pts in outlines:
            sp = cu.splines.new('POLY')
            sp.points.add(len(pts) - 1)
            for i, p in enumerate(pts):
                sp.points[i].co = (p[0] * S, p[1] * S, 0.0, 1.0)
            sp.use_cyclic_u = True
            sp.use_smooth = True
        cu.extrude = max(thick / 2.0 - bevel, 0.0) * S
        cu.bevel_depth = bevel * S
        cu.bevel_resolution = res
        me = self._eval_mesh(cu)
        bpy.data.curves.remove(cu)
        return me

    def text(self, s, size, depth, wrapR=None, align='CENTER'):
        cu = bpy.data.curves.new("ta_tmp", 'FONT')
        cu.body = s
        cu.size = size * S
        cu.extrude = depth * S / 2.0
        cu.align_x = align
        cu.align_y = 'CENTER'
        cu.resolution_u = 6
        cu.space_character = 1.08
        me = self._eval_mesh(cu)
        bpy.data.curves.remove(cu)
        if wrapR:
            R = wrapR * S
            for v in me.vertices:
                u, vv, w = v.co
                a = u / R
                v.co = ((R + w) * math.cos(a), (R + w) * math.sin(a), vv)
        for p in me.polygons:
            p.use_smooth = False
        return me


def _rrect(cx, cy, w, h, r):
    return _fillet([(cx - w / 2, cy - h / 2, r), (cx + w / 2, cy - h / 2, r), (cx + w / 2, cy + h / 2, r),
                    (cx - w / 2, cy + h / 2, r)], closed=True, seg90=8, sup=0)


def _stadium(cx, cy, length, w, n=12):
    r = w / 2.0
    hl = length / 2.0 - r
    pts = []
    for k in range(n + 1):
        a = -math.pi / 2 + math.pi * k / n
        pts.append((cx + hl + r * math.cos(a), cy + r * math.sin(a)))
    for k in range(n + 1):
        a = math.pi / 2 + math.pi * k / n
        pts.append((cx - hl + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def _socket_screw_bm(head_d, head_h, af, depth, segs=120, shank_r=None, shank_len=0.0):
    """DIN 912-style socket head: chamfered head with a real hex recess and a drill-point floor. Base at z=0."""
    R = head_d / 2.0
    hexs = [_hexr(TAU * j / segs, af) for j in range(segs)]
    hexin = [h * 0.985 for h in hexs]
    cone = af / 2.0 * math.tan(31 * DEG)
    rings = []
    if shank_r:
        rings += [(0.0, -shank_len, 0), (shank_r * 0.8, -shank_len, 0), (shank_r, -shank_len + 0.2, 0),
                  (shank_r, -0.02, 0), (R - 0.25, 0.0, 0)]
    else:
        rings += [(0.0, 0.0, 0), (R - 0.25, 0.0, 0)]
    rings += [(R - 0.02, 0.18, 0), (R, 0.26, 0), (R, 0.34, 0), (R, head_h - 0.42, 0), (R, head_h - 0.34, 0),
              (R - 0.04, head_h - 0.22, 0), (R - 0.18, head_h - 0.06, 0), (R - 0.32, head_h, 0), (R - 0.4, head_h, 0),
              (hexs, head_h, 0), (hexin, head_h - 0.12, 0), (hexin, head_h - depth, 0), (0.0, head_h - depth - cone, 0)]
    n0 = len(rings)
    flat = {n0 - 6, n0 - 5, n0 - 4, n0 - 3}   # top annulus and hex walls flat
    return _ring_bm(rings, segs, flat=flat)


def _hex_nut_bm(af, h, bore, segs=120):
    a = af / 2.0
    r0 = 0.95 * a
    zc = (a / math.cos(30 * DEG) - r0) * math.tan(30 * DEG)

    def ring(z):
        zz = min(z, h - z)
        rc = r0 + zz / math.tan(30 * DEG)
        return [min(_hexr(TAU * j / segs, af), rc) for j in range(segs)]
    rings = [(bore + 0.15, 0.0, 0), (r0, 0.0, 0)]
    for k in range(1, 7):
        rings.append((ring(zc * k / 6), zc * k / 6, 0))
    for k in range(6, 0, -1):
        rings.append((ring(h - zc * k / 6), h - zc * k / 6, 0))
    rings += [(r0, h, 0), (bore + 0.15, h, 0), (bore, h - 0.15, 0), (bore, 0.15, 0)]
    bm = _ring_bm(rings, segs, closed=True, sharp_deg=24)
    return bm


def _setscrew_bm(r, h, af, depth, segs=96):
    hexs = [_hexr(TAU * j / segs, af) for j in range(segs)]
    cone = af / 2 * math.tan(31 * DEG)
    rings = [(0.0, 0.0, 0), (r, 0.0, 0), (r, h - 0.1, 0), (r - 0.1, h, 0), (hexs, h, 0), (hexs, h - depth, 0),
             (0.0, h - depth - cone, 0)]
    return _ring_bm(rings, segs, flat={3, 4})


def _thread_tip_bm(r, length, pitch=0.45, segs=64):
    """Screw end poking out of a nut: thread crests (rings) and a chamfered end; from z=+0.3 down to z=-length."""
    rings = [(0.0, -length, 0), (r * 0.7, -length, 0)]
    z, k = -length + 0.16, 0
    while z < 0.25:
        rings.append((r if k % 2 == 0 else r * 0.84, z, 0))
        z += pitch / 2
        k += 1
    rings += [(r * 0.84, 0.3, 0), (0.0, 0.3, 0)]
    return _ring_bm(rings, segs, sharp_deg=50)


# ========================================================================================= main entry
def build(pivot_xy=(14.0, 10.2), stylus_xy=None, spindle_xy=(0.0, 0.0), plinth_z=0.0, record_top_z=1.02,
          collection=None, lift_angle_deg=0.0, record_radius=12.0):
    scene = bpy.context.scene
    if collection is None:
        collection = bpy.data.collections.new("ta_tonearm")
        scene.collection.children.link(collection)
    B = _Builder(collection)
    MAT = _make_materials()

    P = Vector(pivot_xy)
    O = Vector(spindle_xy)
    if stylus_xy is None:      # default: radius 11.2 m with a 230 mm (18.4 m) effective length
        d0 = (P - O).length
        r, L0 = 11.2, 18.4
        c = (d0 * d0 + r * r - L0 * L0) / (2 * d0 * r)
        a = math.atan2(P.y - O.y, P.x - O.x) - math.acos(max(-1.0, min(1.0, c)))
        stylus_xy = (O.x + r * math.cos(a), O.y + r * math.sin(a))
    Sxy = Vector(stylus_xy)
    zr = (record_top_z - plinth_z) / S          # record surface above the plinth, in real mm
    za = zr + Z_ARM                             # bearing axle / tube axis height above plinth (mm)

    # --- geometry solve (plan, metres relative to the pivot) ---
    rs = Sxy - O
    h = Vector((rs.y, -rs.x)).normalized()      # groove tangent at the stylus, record turning clockwise from above
    T = Sxy - P                                 # stylus relative to pivot
    C1 = T + h * (X_KNEE * S)                   # headshell knee: the tube axis passes through the pivot and the knee
    yaw = math.atan2(C1.y, C1.x)
    t_dir = Vector((math.cos(yaw), math.sin(yaw)))
    psi = math.atan2(h.y, h.x) - yaw            # cartridge axis vs. tube axis
    psi = (psi + math.pi) % TAU - math.pi
    eff_len = T.length
    offset_ang = math.atan2(h.y, h.x) - math.atan2(T.y, T.x)
    offset_ang = (offset_ang + math.pi) % TAU - math.pi
    overhang = eff_len - (P - O).length
    knee_dist = C1.length / S                   # pivot -> knee, mm
    x_sock_front = knee_dist - NECK
    x_sock_rear = x_sock_front - SOCKET_LEN
    lift = lift_angle_deg * DEG

    # --- hierarchy: root (pivot on plinth) -> yaw (bearing axle) -> lift (rotates about the horizontal axle) ---
    root = B.empty("root", None, Matrix.Translation((P.x, P.y, plinth_z)), size=2.0)
    m_yaw = Matrix.Translation((0, 0, za * S)) @ Matrix.Rotation(yaw, 4, 'Z')
    yawe = B.empty("arm_yaw", root, m_yaw, size=1.0)
    lifte = B.empty("arm_lift", yawe, Matrix.Rotation(-lift, 4, 'Y'), size=1.0)

    # stylus tip and the headshell frame H in yaw coordinates (x along the cartridge, z up, origin at the tip)
    Ty = _rot2(T, -yaw)
    hy = _rot2(h, -yaw)
    MH = Matrix.Translation((Ty.x, Ty.y, -Z_ARM * S)) @ Matrix.Rotation(math.atan2(hy.y, hy.x), 4, 'Z')

    def H(x, y, z):
        return Vector((x * S, y * S, z * S))

    def MHf(origin_mm, zaxis, xhint=(1, 0, 0)):
        return MH @ _frame(Vector(origin_mm) * S, zaxis, xhint)

    def Yf(origin_mm, zaxis, xhint=(1, 0, 0)):
        return _frame(Vector(origin_mm) * S, zaxis, xhint)

    al_t, al_p, al_s = MAT['alu_turned'], MAT['alu_polished'], MAT['alu_satin']
    blk, rub = MAT['black_anod'], MAT['rubber']

    # ===================================================================================== cartridge (H frame)
    cart_mats = [MAT['graphite']]
    b = 0.45
    side = _fillet([(1.0 - b, 20.8 - b, 0.7), (-27.0 + b, 20.8 - b, 1.2), (-27.0 + b, 3.8 + b, 1.2),
                    (-2.4 + b * 0.4, 3.8 + b, 0.6), (1.0 - b, 7.2 - b * 0.4, 0.6)], closed=True, seg90=8, sup=0)
    me = B.extrude([[(p[0], p[1]) for p in side]], 18.0, b, res=4)
    M_side = MH @ Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # curve XY -> cart XZ, extrude -> Y
    cart = B.obj("cartridge", me, cart_mats, lifte, M_side)
    # aluminium front plate
    M_front = MH @ Matrix(((0, 0, 1, 1.0 * S), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    B.obj("cart_faceplate", _plate_bm(_rrect(0.0, 14.0, 17.0, 12.6, 1.2), [], 1.2, ch=0.3, rr=0.1, strip=0.25),
          [MAT['alu_plate'], al_p], lifte, M_front)
    # front plate engraving (paint filled) and laser marks on the body sides
    me = B.text("TONNARI", 1.9, 0.04)
    B.obj("cart_mark_front", me, [MAT['mark_dark']], lifte,
          MH @ Matrix(((0, 0, 1, 2.2 * S), (1, 0, 0, 0), (0, 1, 0, 16.6 * S), (0, 0, 0, 1))))
    me = B.extrude([_rrect(0.0, 0.0, 9.0, 0.16, 0.07)], 0.04, 0.0, res=1)
    B.obj("cart_mark_line", me, [MAT['mark_dark']], lifte,
          MH @ Matrix(((0, 0, 1, 2.2 * S), (1, 0, 0, 0), (0, 1, 0, 14.6 * S), (0, 0, 0, 1))))
    me = B.text("MC  ·  T-1", 1.15, 0.04)
    B.obj("cart_mark_front2", me, [MAT['mark_dark']], lifte,
          MH @ Matrix(((0, 0, 1, 2.2 * S), (1, 0, 0, 0), (0, 1, 0, 12.7 * S), (0, 0, 0, 1))))
    me = B.text("TONNARI", 1.6, 0.04)
    B.obj("cart_mark_side_l", me, [MAT['mark_bright']], lifte,
          MH @ Matrix(((-1, 0, 0, -9.0 * S), (0, 0, 1, 9.02 * S), (0, 1, 0, 17.6 * S), (0, 0, 0, 1))))
    me = B.extrude([_rrect(0.0, 0.0, 22.0, 0.12, 0.05)], 0.04, 0.0, res=1)
    B.obj("cart_mark_side_line", me, [MAT['mark_bright']], lifte,
          MH @ Matrix(((-1, 0, 0, -13.0 * S), (0, 0, 1, 9.02 * S), (0, 1, 0, 16.2 * S), (0, 0, 0, 1))))
    me = B.text("MC  T-1", 1.2, 0.04)
    B.obj("cart_mark_side_r", me, [MAT['mark_bright']], lifte,
          MH @ Matrix(((1, 0, 0, -16.0 * S), (0, 0, -1, -9.02 * S), (0, 1, 0, 17.6 * S), (0, 0, 0, 1))))
    # stylus nose (generator housing) under the front of the body
    nose = _fillet([(-7.9, 1.65, 0.3), (-5.3, 1.65, 0.3), (-5.3, 4.3, 0.1), (-7.9, 4.3, 0.1)], closed=True, seg90=8, sup=0)
    me = B.extrude([[(p[0], p[1]) for p in nose]], 5.8, 0.3, res=4)
    B.obj("cart_nose", me, [al_s], lifte, M_side)
    # cantilever: tapered aluminium tube, 6 mm, 20 deg down, ending at the diamond
    c_end = Vector((0.0, 0.0, 0.45))
    c_dir = Vector((math.cos(20 * DEG), 0.0, -math.sin(20 * DEG)))
    c_root = c_end - c_dir * 6.0
    c_start = c_root - c_dir * 0.6
    clen = (c_end - c_start).length + 0.16
    prof = [(0.0, 0.0, 0.0), (0.30, 0.0, 0.05), (0.18, clen - 0.12, 0.0)]
    prof = _fillet(prof, seg90=4, sup=0.0)
    for k in range(1, 9):
        a_ = math.pi / 2 * k / 8
        prof.append((0.18 * math.cos(a_), clen - 0.12 + 0.12 * math.sin(a_), 0))
    B.obj("cantilever", _ring_bm(prof, 64), [MAT['alu_cant']], lifte, MHf(c_start, c_dir, (0, 0, 1)))
    # rubber suspension ring where the cantilever enters the nose
    s_ring = (-5.0 + 0.16 - c_start.x) / c_dir.x
    ring_c = c_start + c_dir * s_ring
    prof = [(0.32, -0.45, 0.0), (0.78, -0.45, 0.18), (0.78, 0.12, 0.2), (0.32, 0.12, 0.0)]
    B.obj("cant_damper", _lathe_bm(prof, segs=64, closed=True, seg90=4, sup=0.0), [rub], lifte, MHf(ring_c, c_dir, (0, 0, 1)))
    # diamond: nude stone, square shank (0.2 mm) ground to an elliptical cone, tip at the contact point (z = 0)
    rt, alpha, sh = 0.012, math.atan(0.13 / 0.20), 0.10
    dsegs = 96
    sq = [sh / max(abs(math.cos(TAU * j / dsegs)), abs(math.sin(TAU * j / dsegs))) for j in range(dsegs)]
    drings = [(0.0, 0.0, 0)]
    for k in range(1, 7):
        th = k / 6 * (math.pi / 2 - alpha)
        drings.append((rt * math.sin(th), rt - rt * math.cos(th), 0))
    z_c0 = rt * (1 - math.sin(alpha))
    r_c0 = rt * math.cos(alpha)
    for k in range(1, 13):
        z = z_c0 + (0.26 - z_c0) * k / 12
        rc = r_c0 + (z - z_c0) * math.tan(alpha)
        drings.append(([min(q, rc) for q in sq], z, 0))
    drings += [(sq, 0.50, 0), (0.0, 0.50, 0)]
    dia = B.obj("diamond", _sharpen(_ring_bm(drings, dsegs, sharp_deg=30), 28.0), [MAT['diamond']], lifte,
                MH @ Matrix.Diagonal((0.8, 1.0, 1.0, 1.0)))

    # mounting nuts under the body, screw ends with thread crests
    for i, xh in enumerate(HOLES):
        B.obj(f"cart_nut{i}", _hex_nut_bm(5.0, 1.6, 1.25), [MAT['black_oxide']], lifte, MHf((xh, 0, 2.2), (0, 0, 1)))
        B.obj(f"cart_screw_end{i}", _thread_tip_bm(1.22, 1.0), [MAT['chrome']], lifte, MHf((xh, 0, 2.25), (0, 0, 1)))

    # ===================================================================================== headshell (H frame)
    # spine: front end -> knee (filleted) -> back along the tube into the socket
    b_dir = Vector((-math.cos(psi), -math.sin(psi)))       # tube direction (towards the pivot) in H frame
    x_f = 6.0
    knee = Vector((X_KNEE, 0.0))
    E = knee + b_dir * (NECK + 9.0)
    spine = _fillet([(x_f, 0.0, 0.0), (knee.x, knee.y, 15.0), (E.x, E.y, 0.0)], closed=False, seg90=32, sup=0)
    sp = [Vector((p[0], p[1])) for p in spine]
    dense = [sp[0]]
    for i in range(1, len(sp)):
        seg = sp[i] - sp[i - 1]
        nseg = max(1, int(seg.length / 0.5))
        for k in range(1, nseg + 1):
            dense.append(sp[i - 1] + seg * (k / nseg))
    s_acc = [0.0]
    for i in range(1, len(dense)):
        s_acc.append(s_acc[-1] + (dense[i] - dense[i - 1]).length)
    s_a = (x_f - sp[1].x)                   # where the knee arc starts
    s_b = s_a + 16.0
    hw_front, hw_neck, bev = 9.0, 5.5, 0.45

    def width(s):
        return hw_front + (hw_neck - hw_front) * _smooth01((s - s_a) / (s_b - s_a))
    keep = [0] + [i for i in range(1, len(dense) - 1) if s_a - 0.3 <= s_acc[i] <= s_b + 0.3] + [len(dense) - 1]
    left, right = [], []
    for i in keep:
        a_ = dense[max(0, i - 1)]
        b_ = dense[min(len(dense) - 1, i + 1)]
        tng = (b_ - a_).normalized()
        nrm = Vector((-tng.y, tng.x))
        w = width(s_acc[i]) - bev
        left.append(dense[i] + nrm * w)
        right.append(dense[i] - nrm * w)
    bev = 0.0
    xf = x_f - bev
    outline = [(xf, right[0].y, 3.0)] + [(p.x, p.y, 0.0) for p in right[1:-1]] + [(right[-1].x, right[-1].y, 0.8),
               (left[-1].x, left[-1].y, 0.8)] + [(p.x, p.y, 0.0) for p in reversed(left[1:-1])] + [(xf, left[0].y, 3.0)]
    outline = [(p[0], p[1]) for p in _fillet(outline, closed=True, seg90=10, sup=0)]
    slots = [_stadium(xh, 0.0, 4.0 + 2.7, 2.7, n=16) for xh in HOLES]
    headshell = B.obj("headshell", _plate_bm(outline, slots, 3.0, ch=0.5, rr=0.2), [MAT['alu_plate'], al_p], lifte,
                      MH @ Matrix.Translation((0, 0, 20.8 * S)))
    me = B.text("TONNARI", 1.7, 0.03)
    B.obj("headshell_mark", me, [MAT['mark_dark']], lifte,
          MH @ Matrix.Translation((-3.0 * S, 0, 23.81 * S)) @ Matrix.Rotation(math.pi / 2, 4, 'Z'))
    # washers + socket head cap screws in the slots
    for i, xh in enumerate(HOLES):
        prof = [(1.4, 23.8, 0.0), (3.0, 23.8, 0.08), (3.0, 24.2, 0.08), (1.4, 24.2, 0.0)]
        B.obj(f"hs_washer{i}", _lathe_bm(prof, segs=96, closed=True, seg90=3, sup=0.0), [MAT['chrome']], lifte, MH @ Matrix.Translation((xh * S, 0, 0)))
        B.obj(f"hs_screw{i}", _socket_screw_bm(4.5, 2.5, 2.0, 1.3, shank_r=1.25, shank_len=4.0), [MAT['black_oxide']], lifte,
              MHf((xh, 0, 24.2), (0, 0, 1), (math.cos(0.3 + i), math.sin(0.3 + i), 0)))
    # finger lift: bent rod out of the outer side, rubber ball end
    zc = 22.3
    ctrl = [(1.0, 6.0, zc), (1.4, 10.0, zc), (2.3, 14.0, zc + 1.2), (3.6, 18.0, zc + 4.2), (4.6, 21.0, zc + 7.2)]
    path = [Vector(c) for c in _catmull(ctrl, 12)]
    B.obj("finger_lift", _sweep_bm(path, 0.8, segs=40), [MAT['chrome']], lifte, MH)
    prof = [(0.0, 0.0, 0), (1.6, 0.0, 0.3), (1.6, 1.2, 0.3), (0.0, 1.2, 0)]
    B.obj("finger_lift_boss", _lathe_bm(prof, segs=64, seg90=4), [al_p], lifte, MHf((1.2, 8.6, zc), (0, 1, 0), (0, 0, 1)))
    end = path[-1]
    dirn = (path[-1] - path[-3]).normalized()
    prof = [(0.0, -0.4, 0)]
    for k in range(1, 15):
        a_ = -math.pi / 2 + math.pi * k / 15
        prof.append((1.85 * math.cos(a_), 1.45 + 1.85 * math.sin(a_), 0))
    prof.append((0.0, 3.3, 0))
    B.obj("finger_lift_ball", _ring_bm(prof, 64), [rub], lifte, MHf(end - dirn * 0.6, dirn, (0, 0, 1)))

    # ===================================================================================== socket, tube, hub (yaw frame)
    prof = [(0.0, 0.0, 0.0, 2), (5.0, 0.0, 0.3, 2), (5.0, 1.6, 0.25, 1), (6.25, 2.4, 0.3, 0), (6.25, 10.3, 0.4, 1),
            (5.9, 11.0, 0.25, 0), (0.0, 11.0, 0.0)]
    B.obj("hs_socket", _lathe_bm(prof, segs=128), [al_t, al_p, blk], lifte, Yf((x_sock_rear, 0, 0), (1, 0, 0), (0, 0, 1)))
    tube_x0, tube_x1 = 6.0, x_sock_rear + 2.0
    r0, r1 = 6.0, 4.25
    prof = [(0.0, 0.0, 0.0), (r0, 0.0, 0.0), (r1, tube_x1 - tube_x0, 0.0), (0.0, tube_x1 - tube_x0, 0.0)]
    tube = B.obj("armtube", _ring_bm([(p[0], p[1], 0) for p in prof], 128), [MAT['alu_brushed']], lifte,
                 Yf((tube_x0, 0, 0), (1, 0, 0), (0, 0, 1)))

    def tube_r(x):  # tube radius at distance x from the pivot (mm)
        return r0 + (r1 - r0) * (x - tube_x0) / (tube_x1 - tube_x0)
    prof = [(0.0, 0.0, 0.0), (6.9, 0.0, 0.35, 1), (6.9, 4.6, 0.35, 1), (0.0, 4.6, 0.0)]
    B.obj("tube_collar", _lathe_bm(prof, segs=128), [al_t, al_p], lifte, Yf((3.6, 0, 0), (1, 0, 0), (0, 0, 1)))
    prof = [(0.0, -7.8, 0.0), (6.0, -7.8, 0.15, 1), (6.5, -7.3, 0.15, 0), (6.5, 7.3, 0.15, 1), (6.0, 7.8, 0.15, 0), (0.0, 7.8, 0.0)]
    B.obj("arm_hub", _lathe_bm(prof, segs=128), [blk, al_p], lifte, Yf((0, 0, 0), (0, 1, 0), (1, 0, 0)))
    # rear stub with a polished end cap
    prof = [(0.0, 0.0, 0.0), (3.0, 0.0, 0.0), (3.0, 75.0, 0.6), (0.0, 75.0, 0.0)]
    B.obj("cw_stub", _lathe_bm(prof, segs=96), [MAT['chrome']], lifte, Yf((-5.0, 0, 0), (-1, 0, 0), (0, 0, 1)))

    # ===================================================================================== counterweight (lift frame)
    cw_z0 = CW_X - 11.0
    M_cw = Yf((cw_z0, 0, 0), (1, 0, 0), (0, 0, 1))
    prof = [(3.6, 0.0, 0.0, 0), (15.2, 0.0, 0.25, 1), (16.0, 0.8, 0.25, 0), (16.0, 4.2, 0.12), (15.68, 4.5, 0.05),
            (15.68, 14.5, 0.05), (16.0, 14.8, 0.12), (16.0, 17.2, 0.08), (15.78, 17.45, 0.03), (16.0, 17.7, 0.08),
            (16.0, 21.2, 0.25, 1), (15.2, 22.0, 0.25, 0), (3.6, 22.0, 0.0)]
    cw = B.obj("counterweight", _lathe_bm(prof, segs=128, closed=True), [MAT['stainless'], MAT['chrome']], lifte, M_cw)
    B.obj("cw_knurl", _knurl_bm(16.0, 4.5, 14.5, 0.9, 0.32), [MAT['stainless_knurl']], lifte, M_cw)
    for zf, sgn in ((0.0, -1), (22.0, 1)):
        prof = [(3.0, zf, 0.0), (4.4, zf, 0.15), (4.4, zf + 0.5 * sgn, 0.25), (3.0, zf + 0.5 * sgn, 0.0)]
        if sgn < 0:
            prof = [(3.0, zf - 0.5, 0.0), (4.4, zf - 0.5, 0.25), (4.4, zf + 0.3, 0.0), (3.0, zf + 0.3, 0.0)]
        else:
            prof = [(3.0, zf - 0.3, 0.0), (4.4, zf - 0.3, 0.0), (4.4, zf + 0.5, 0.25), (3.0, zf + 0.5, 0.0)]
        B.obj(f"cw_decoupler{int(zf)}", _lathe_bm(prof, segs=96, closed=True, seg90=3, sup=0), [rub], lifte, M_cw)
    # engraved gram scale ring (0-3 g over 300 deg, 0.1 g ticks)
    sc_mat = _scale_material("ta_cw_scale", ((0.016, 0.016, 0.018), 0.0, 0.34, None), 'ring',
                             dict(a0=0.0, step=10.0, n=30, R=15.5 * S, hw=0.075 * S, z_edge=22.95 * S, sign=1.0,
                                  short=1.1 * S, med=1.6 * S, med_every=5, long=2.0 * S, long_every=10),
                             (0.78, 0.79, 0.8))
    prof = [(3.4, 22.6, 0.0), (15.1, 22.6, 0.2, 1), (15.5, 23.0, 0.2, 0), (15.5, 26.6, 0.2, 1), (15.1, 27.0, 0.2, 0), (3.4, 27.0, 0.0)]
    B.obj("cw_scale_ring", _lathe_bm(prof, segs=128, closed=True), [sc_mat, al_p], lifte, M_cw)
    for k, lab in enumerate("0123"):
        me = B.text(lab, 1.55, 0.03, wrapR=15.5)
        B.obj(f"cw_num{lab}", me, [MAT['mark_bright']], lifte,
              M_cw @ Matrix.Translation((0, 0, 25.6 * S)) @ Matrix.Rotation(k * 100.0 * DEG, 4, 'Z'))
    # lock set screw on the drum
    a_ss = -125 * DEG
    rad = Vector((math.cos(a_ss), math.sin(a_ss), 0))
    B.obj("cw_setscrew", _setscrew_bm(1.3, 1.1, 1.27, 0.7, segs=96), [MAT['black_oxide']], lifte,
          M_cw @ _frame(Vector((rad.x * 14.93 * S, rad.y * 14.93 * S, 2.4 * S)), rad, (0, 0, 1)))

    # ===================================================================================== gimbal yoke (yaw frame)
    prof = [(0.0, -18.0, 0.0), (14.2, -18.0, 0.2, 1), (15.0, -17.2, 0.2, 0), (15.0, -14.6, 0.05), (14.75, -14.35, 0.03),
            (15.0, -14.1, 0.05), (15.0, -11.4, 0.05), (14.75, -11.15, 0.03), (15.0, -10.9, 0.05), (15.0, -8.4, 0.2, 1),
            (14.1, -7.5, 0.2, 0), (0.0, -7.5, 0.0)]
    B.obj("bearing_housing", _lathe_bm(prof, segs=128), [blk, al_p], yawe, Matrix.Identity(4))
    for sgn in (-1, 1):
        dshape = _fillet([(-6.0 + 0.4, -7.7, 0.6), (6.0 - 0.4, -7.7, 0.6), (6.0 - 0.4, 0.0, 0.0)] +
                         [(5.6 * math.cos(math.pi * k / 24), 5.6 * math.sin(math.pi * k / 24), 0.0) for k in range(1, 24)] +
                         [(-6.0 + 0.4, 0.0, 0.0)], closed=True, seg90=6, sup=0)
        me = B.extrude([[(p[0], p[1]) for p in dshape]], 5.0, 0.4, res=4)
        B.obj(f"yoke_cheek{'LR'[sgn > 0]}", me, [al_s], yawe,
              Matrix(((1, 0, 0, 0), (0, 0, -1, sgn * 10.5 * S), (0, 1, 0, 0), (0, 0, 0, 1))))
        prof = [(1.55, 0.0, 0.0), (4.5, 0.0, 0.0), (4.5, 1.0, 0.15), (4.25, 1.2, 0.05), (4.5, 1.4, 0.15), (4.5, 2.0, 0.25, 1),
                (4.0, 2.4, 0.2, 0), (1.55, 2.4, 0.12), (1.55, 1.6, 0.0)]
        B.obj(f"bearing_cap{'LR'[sgn > 0]}", _lathe_bm(prof, segs=128), [al_t, al_p], yawe,
              Yf((0, sgn * 13.0, 0), (0, sgn, 0), (1, 0, 0)))
        B.obj(f"bearing_adj{'LR'[sgn > 0]}", _setscrew_bm(1.52, 0.6, 1.27, 0.5, segs=96), [MAT['black_oxide']], yawe,
              Yf((0, sgn * 14.6, 0), (0, sgn, 0), (1, 0, 0)))
    B.obj("housing_setscrew", _setscrew_bm(1.3, 1.1, 1.27, 0.7, segs=96), [MAT['black_oxide']], yawe,
          Yf((0, 13.93, -12.75), (0, 1, 0), (0, 0, 1)))

    # ===================================================================================== tower (root frame, static)
    p_top = za - 18.4
    prof = [(0.0, 0.0, 0.0), (21.6, 0.0, 0.3), (22.0, 0.5, 0.25), (22.0, 2.4, 0.25, 1), (21.4, 3.0, 0.25, 0), (17.6, 3.0, 0.3),
            (17.0, 3.6, 0.3), (17.0, 5.9, 0.25, 1), (16.4, 6.5, 0.25, 0), (0.0, 6.5, 0.0)]
    B.obj("base_collar", _lathe_bm(prof, segs=128), [blk, al_p], root, Matrix.Identity(4))
    u_away = (P - O).normalized()
    a_cb = math.atan2(u_away.y, u_away.x) + 12 * DEG          # signal lead direction
    for k in range(3):
        a_ = a_cb + (60.0 + 120.0 * k) * DEG
        B.obj(f"base_screw{k}", _socket_screw_bm(4.5, 2.5, 2.0, 1.3, shank_r=1.25, shank_len=1.0), [MAT['black_oxide']], root,
              _frame(Vector((19.6 * math.cos(a_) * S, 19.6 * math.sin(a_) * S, 3.0 * S)), (0, 0, 1), (math.cos(a_ + 0.4), math.sin(a_ + 0.4), 0)))
    prof = [(14.05, 6.6, 0.0), (17.6, 6.6, 0.25), (18.0, 7.0, 0.12), (18.0, 7.25, 0.06), (17.7, 7.45, 0.04), (17.7, 10.35, 0.04),
            (18.0, 10.55, 0.06), (18.0, 10.8, 0.12), (17.6, 11.2, 0.25), (14.05, 11.2, 0.0)]
    B.obj("vta_lockring", _lathe_bm(prof, segs=128, closed=True), [al_t], root, Matrix.Identity(4))
    B.obj("vta_lockring_knurl", _knurl_bm(18.0, 7.45, 10.35, 0.75, 0.28), [MAT['alu_knurl']], root, Matrix.Identity(4))
    # pillar with an engraved height scale facing the front
    a_scale = math.atan2(u_away.y, u_away.x) - 95 * DEG
    z0s = 12.2
    nt_ = max(4, int((p_top - 1.2 - z0s) / 0.5))
    vmat = _scale_material("ta_vta_scale", (ALU, 1.0, 0.18, 'merid'), 'vscale',
                           dict(z0=z0s * S, dz=0.5 * S, n=nt_, R=14.0 * S, hw=0.07 * S, short=1.3 * S, long=2.4 * S,
                                long_every=5, start=0.0), (0.02, 0.02, 0.022))
    prof = [(0.0, 6.0, 0.0), (14.0, 6.0, 0.0), (14.0, p_top - 0.5, 0.4), (13.5, p_top, 0.25), (0.0, p_top, 0.0)]
    M_pillar = _frame(Vector((0, 0, 0)), (0, 0, 1), (math.cos(a_scale), math.sin(a_scale), 0))
    B.obj("vta_pillar", _lathe_bm(prof, segs=128), [vmat], root, M_pillar)
    for k in range(nt_ // 5 + 1):
        me = B.text(str(k), 1.3, 0.03, wrapR=14.0, align='LEFT')
        B.obj(f"vta_num{k}", me, [MAT['mark_dark']], root,
              M_pillar @ Matrix.Translation((0, 0, (z0s + k * 2.5) * S)) @ Matrix.Rotation(2.9 / 14.0, 4, 'Z'))

    # ===================================================================================== anti-skate dial (root frame)
    a_as = math.atan2(u_away.y, u_away.x) - 50 * DEG
    p_as = Vector((math.cos(a_as), math.sin(a_as), 0)) * 34.0
    M_as = _frame(p_as * S, (0, 0, 1), (-math.cos(a_as), -math.sin(a_as), 0))
    prof = [(0.0, 0.0, 0.0), (11.0, 0.0, 0.0), (11.0, 0.9, 0.3, 1), (10.6, 1.3, 0.2, 0), (0.0, 1.3, 0.0)]
    B.obj("antiskate_base", _lathe_bm(prof, segs=128), [blk, al_p], root, M_as)
    me = B.extrude([[(9.0, 0.0), (10.4, -0.45), (10.4, 0.45)]], 0.03, 0.0, res=1)
    B.obj("antiskate_index", me, [MAT['mark_bright']], root, M_as @ Matrix.Translation((0, 0, 1.31 * S)))
    nfl, segs_k = 36, 288
    fl = [7.0 - 0.32 * max(0.0, math.cos(TAU * nfl * j / segs_k)) ** 4 for j in range(segs_k)]
    kr = [(0.0, 1.3, 0), (6.4, 1.3, 0), (fl, 1.75, 0), (fl, 6.0, 0), ([f - 0.06 for f in fl], 6.35, 0), (6.4, 6.6, 0),
          (6.25, 6.62, 0), (2.0, 6.62, 0), (1.9, 6.5, 0), (0.0, 6.5, 0)]
    kmat = _scale_material("ta_antiskate_dial", (ALU, 1.0, 0.16, 'merid'), 'disc',
                           dict(a0=0.0, step=15.0, n=18, R=6.0 * S, hw=0.07 * S, short=0.7 * S, long=1.2 * S, long_every=6,
                                ztop=6.58 * S), (0.02, 0.02, 0.022))
    B.obj("antiskate_knob", _ring_bm(kr, segs_k), [kmat], root, M_as)
    for k in range(4):
        a_ = k * 90.0 * DEG
        me = B.text(str(k), 1.4, 0.03)
        B.obj(f"antiskate_num{k}", me, [MAT['mark_dark']], root,
              M_as @ Matrix.Translation((4.0 * math.cos(a_) * S, 4.0 * math.sin(a_) * S, 6.62 * S)) @ Matrix.Rotation(a_ - math.pi / 2, 4, 'Z'))

    # ===================================================================================== cue lift + arm rest (root frame)
    def stylus_angle_at(radius_m):      # arm angle (pivot->stylus, plan) that puts the stylus at a record radius
        d0 = (P - O).length
        c = (d0 * d0 + eff_len * eff_len - radius_m * radius_m) / (2 * d0 * eff_len)
        base = math.atan2(O.y - P.y, O.x - P.x)
        cur = math.atan2(T.y, T.x) - base
        sgn = 1.0 if ((cur + math.pi) % TAU - math.pi) > 0 else -1.0   # same branch as the given stylus
        return base + sgn * math.acos(max(-1.0, min(1.0, c)))
    delta = yaw - math.atan2(T.y, T.x)          # tube yaw minus pivot->stylus angle (constant)
    ang_out = stylus_angle_at(record_radius + 3.4) + delta      # parked tube yaw (stylus well outside the record)
    ang_in = stylus_angle_at(record_radius * 0.45) + delta      # innermost playing position
    # the rest: U cradle under the parked tube
    rho_rest = 122.0
    u_rest = Vector((math.cos(ang_out), math.sin(ang_out), 0))
    ri = tube_r(rho_rest) + 0.05
    p_rest = u_rest * rho_rest
    M_rest = _frame(Vector((p_rest.x * S, p_rest.y * S, 0)), (0, 0, 1), u_rest)
    z_tube_axis = za
    cradle_ri = ri + 0.6
    zc_bot = z_tube_axis - cradle_ri - 2.0
    prof = [(0.0, 0.0, 0.0), (6.0, 0.0, 0.3), (6.0, 1.6, 0.4, 1), (5.4, 2.2, 0.3, 0), (3.6, 2.2, 0.8), (3.6, zc_bot + 0.5, 0.0),
            (0.0, zc_bot + 0.5, 0.0)]
    B.obj("rest_post", _lathe_bm(prof, segs=128), [al_s, al_p], root, M_rest)
    ro = cradle_ri + 2.0
    u_pts = [(-ro, 1.2, 0.5), (-ro, -ro + 2.6, 3.0), (-ro + 2.6, -ro, 3.0), (ro - 2.6, -ro, 3.0), (ro, -ro + 2.6, 3.0),
             (ro, 1.2, 0.5), (cradle_ri, 1.2, 0.5)]
    u_pts += [(cradle_ri * math.cos(-a_), cradle_ri * math.sin(-a_), 0.0) for a_ in [math.pi * k / 24 for k in range(1, 24)]]
    u_pts += [(-cradle_ri, 1.2, 0.5)]
    U = _fillet(u_pts, closed=True, seg90=6, sup=0)
    me = B.extrude([[(p[0], p[1]) for p in U]], 6.0, 0.35, res=3)
    M_cr = M_rest @ Matrix.Translation((0, 0, z_tube_axis * S)) @ Matrix(((0, 0, 1, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    B.obj("rest_cradle", me, [blk], root, M_cr)
    liner = [(ri * math.cos(-math.pi * k / 32), ri * math.sin(-math.pi * k / 32)) for k in range(33)]
    liner += [((cradle_ri + 0.05) * math.cos(-math.pi * k / 32), (cradle_ri + 0.05) * math.sin(-math.pi * k / 32)) for k in range(32, -1, -1)]
    me = B.extrude([liner], 6.4, 0.2, res=2)
    B.obj("rest_liner", me, [rub], root, M_cr)

    # cue lift: post outside the sweep, bar spanning the arc under the tube
    rho_c = 52.0
    a_post = ang_out + 10 * DEG
    a_far = ang_in - 4 * DEG
    p_post = Vector((math.cos(a_post), math.sin(a_post))) * rho_c
    p_far = Vector((math.cos(a_far), math.sin(a_far))) * rho_c
    bar_dir = (p_far - p_post).normalized()
    bar_len = (p_far - p_post).length + 4.0
    z_tube_bot = za - tube_r(rho_c * 0.95)
    lifted = lift > 0.2 * DEG
    bar_top = z_tube_bot - 2.5 if not lifted else z_tube_bot + rho_c * 0.95 * math.sin(lift) - 0.05
    bar_z0 = bar_top - 0.8 - 2.6
    M_post = _frame(Vector((p_post.x * S, p_post.y * S, 0)), (0, 0, 1), (bar_dir.x, bar_dir.y, 0))
    sleeve_top = z_tube_bot - 2.5 - 3.4 - 4.0
    prof = [(0.0, 0.0, 0.0), (6.0, 0.0, 0.3), (6.0, 1.8, 0.4, 1), (5.4, 2.4, 0.3, 0), (4.0, 2.4, 0.6), (4.0, sleeve_top - 0.6, 0.3),
            (3.6, sleeve_top, 0.2, 1), (2.6, sleeve_top, 0.0), (0.0, sleeve_top, 0.0)]
    B.obj("cue_post", _lathe_bm(prof, segs=128), [al_s, al_p], root, M_post)
    prof = [(0.0, sleeve_top - 3.0, 0.0), (2.4, sleeve_top - 3.0, 0.0), (2.4, bar_z0 + 0.4, 0.0), (0.0, bar_z0 + 0.4, 0.0)]
    B.obj("cue_piston", _lathe_bm(prof, segs=96), [MAT['chrome']], root, M_post)
    me = B.extrude([_stadium(bar_len / 2 - 2.0, 0.0, bar_len, 3.4)], 2.6, 0.4, res=3)
    B.obj("cue_bar", me, [blk], root, M_post @ Matrix.Translation((0, 0, (bar_z0 + 1.3) * S)))
    me = B.extrude([_stadium(bar_len / 2 - 1.0, 0.0, bar_len - 3.0, 2.6)], 0.8, 0.25, res=2)
    B.obj("cue_pad", me, [rub], root, M_post @ Matrix.Translation((0, 0, (bar_z0 + 2.6 + 0.35) * S)))
    # lever: flat bar with a rounded end on a short shaft at the sleeve top, pointing away from the arm
    lever_ang = 32 * DEG if lifted else 0.0
    out_dir = Vector((-bar_dir.x, -bar_dir.y)).normalized()
    side_dir = Vector((-out_dir.y, out_dir.x))
    zl = sleeve_top - 1.6
    prof = [(0.0, 0.0, 0.0), (1.2, 0.0, 0.0), (1.2, 4.4, 0.2), (0.0, 4.4, 0.0)]
    B.obj("cue_shaft", _lathe_bm(prof, segs=64), [MAT['chrome']], root,
          M_post @ _frame(Vector((0, 0, zl * S)), (side_dir.x, side_dir.y, 0), (0, 0, 1)))
    M_lev = M_post @ Matrix.Translation((side_dir.x * 5.3 * S, side_dir.y * 5.3 * S, zl * S)) @ \
        Matrix.Rotation(lever_ang, 4, Vector((-side_dir.x, -side_dir.y, 0))) @ \
        _frame(Vector((0, 0, 0)), (0, 0, 1), (out_dir.x, out_dir.y, 0))
    lev = _fillet([(-2.2, -2.0, 1.0), (14.0, -1.6, 0.0)] + [(14.0 + 1.6 * math.cos(a_), 1.6 * math.sin(a_), 0.0)
                  for a_ in [-math.pi / 2 + math.pi * k / 16 for k in range(1, 16)]] + [(14.0, 1.6, 0.0), (-2.2, 2.0, 1.0)],
                  closed=True, seg90=6, sup=0)
    me = B.extrude([[(p[0], p[1]) for p in lev]], 1.6, 0.3, res=3)
    B.obj("cue_lever", me, [al_t], root, M_lev)
    prof = [(0.0, 0.0, 0)]
    for k in range(1, 15):
        a_ = -math.pi / 2 + math.pi * k / 15
        prof.append((1.6 * math.cos(a_), 1.6 + 1.6 * math.sin(a_), 0))
    prof.append((0.0, 3.2, 0))
    B.obj("cue_lever_knob", _ring_bm(prof, 64), [blk], root,
          M_lev @ _frame(Vector((13.4 * S, 0, 0)), (1, 0, 0), (0, 0, 1)))

    # ===================================================================================== signal lead (root frame)
    uc = Vector((math.cos(a_cb), math.sin(a_cb), 0))
    zc_ = 4.6
    prof = [(0.0, 0.0, 0.0), (3.2, 0.0, 0.3), (3.0, 3.0, 0.5), (2.35, 9.0, 0.4), (0.0, 9.0, 0.0)]
    B.obj("lead_boot", _lathe_bm(prof, segs=96), [rub], root, _frame(Vector((uc.x * 16.2 * S, uc.y * 16.2 * S, zc_ * S)), uc, (0, 0, 1)))
    ctrl = [uc * 20.0 + Vector((0, 0, zc_)), uc * 28.0 + Vector((0, 0, zc_ - 0.2)), uc * 35.0 + Vector((0, 0, zc_ - 1.6)),
            uc * 39.5 + Vector((0, 0, 1.0)), uc * 41.0 + Vector((0, 0, -4.0))]
    path = _catmull(ctrl, 14)
    B.obj("signal_lead", _sweep_bm(path, 2.0, segs=48), [MAT['cable']], root, Matrix.Identity(4))
    # grommet where the lead dives into the plinth
    gp = uc * 40.6
    prof = [(2.1, 0.0, 0.0), (4.2, 0.0, 0.0), (4.2, 0.35, 0.3), (3.6, 0.8, 0.3), (2.1, 0.8, 0.2), (2.1, 0.0, 0.0)]
    B.obj("lead_grommet", _lathe_bm(prof[:-1], segs=96, closed=True, seg90=3, sup=0), [rub], root,
          _frame(Vector((gp.x * S, gp.y * S, -0.02 * S)), (0, 0, 1)))

    # ===================================================================================== locators, results
    tip_e = B.empty("stylus_tip", lifte, MH, size=0.1)
    bpy.context.view_layer.update()
    Wl = lifte.matrix_world
    Wr = root.matrix_world
    fp = {
        "tip": (Wl @ (MH @ Vector((0, 0, 0)))).copy(),
        "cartridge": (Wl @ (MH @ H(-13.0, 0, 12.0))).copy(),
        "headshell": (Wl @ (MH @ H(-12.0, 0, 22.3))).copy(),
        "pivot": (Wl @ Vector((0, 0, 0))).copy(),
        "counterweight": (Wl @ Vector((CW_X * S, 0, 0))).copy(),
        "lift_lever": (Wr @ (M_lev @ Vector((14.0 * S, 0, 0)))).copy(),
    }
    for o in B.objects:
        if o.type == 'MESH':
            o.data.update()
    return {
        "root": root, "yaw": yawe, "lift": lifte,
        "stylus_tip": fp["tip"].copy(),
        "cartridge": cart, "headshell": headshell, "counterweight": cw, "armtube": tube, "diamond": dia,
        "objects": list(B.objects), "materials": {m.name: m for m in _all_mats(MAT, (sc_mat, vmat, kmat))},
        "focus_points": fp,
        "effective_length": eff_len, "offset_angle_deg": abs(offset_ang) / DEG, "tube_offset_deg": abs(psi) / DEG,
        "overhang": overhang, "stylus_xy": tuple(Sxy), "yaw_deg": yaw / DEG, "collection": collection,
    }


def _all_mats(M, extra):
    return list(M.values()) + list(extra)
