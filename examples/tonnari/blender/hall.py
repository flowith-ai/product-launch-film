# Tonnari "record city by day": the world plates of the sample launch film (Blender + Cycles).
# The service as a world: a white turntable at 80x real scale, built as architecture. The plinth is a warm-white
# plaza standing on a pale plain in soft daylight; the platter carries an ivory record 24 m across that slowly
# turns; listening corners (scanned CC0 furniture from Poly Haven) and oak record bins full of giant sleeves (the
# catalogue's covers: the main colour of the film) ride on the record; a product-grade aluminium tonearm (tonearm80.py)
# crosses it and the stylus lights the groove it has just played (mint: the only accent, light and focus only).
# App panels are NOT drawn here: three.js draws them over the plate with the same camera (exported with --export);
# here they are invisible emitters, so their light and reflections are real.
#
#   blender -b --factory-startup -P hall.py -- --shot S01 [--still N | --frames A-B] [--res 1920x1080] [--samples 128]
#        [--out DIR] [--export cam.json] [--assets DIR] [--device METAL|OPTIX|CUDA|HIP|ONEAPI|CPU] [--ev X] [--envs X]
#        [--envrot DEG] [--sun X] [--noren] [--resume]
import bpy, bmesh, math, sys, os, json, random
from mathutils import Vector, Matrix, Euler, Quaternion

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv) and not argv[i + 1].startswith("--"): return argv[i + 1]
        return True
    return default

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
ASSETS = arg("--assets", os.path.join(HERE, "assets"))       # CC0 assets (tools/fetch-assets.sh downloads them here)
DL = ASSETS
SHOT = arg("--shot", "S02")
RES = arg("--res", "1920x1080")
SAMPLES = int(arg("--samples", 128))
OUT = arg("--out", "/tmp/tonnari")
STILL = arg("--still")
FRAMES = arg("--frames")
ATLAS = arg("--atlas", os.path.join(HERE, "..", "covers", "atlas.png"))
LABEL = arg("--label", os.path.join(HERE, "label.png"))
PROXIES = arg("--proxies", os.path.join(HERE, "proxies"))
EXPORT = arg("--export")
NOREN = bool(arg("--noren", False))
FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
W, H = (int(v) for v in RES.split("x"))
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = W, H, 100
random.seed(11)

# ------------------------------------------------------------------ the world in metres (real turntable x 80)
K = 80.0
ZR = 1.02                                   # record top surface (platter top 0.90 + record 0.12); plinth top is z = 0
R_REC = 12.0                                # 150 mm
R_LABEL = 4.0                               # 50 mm
R_GROOVE = (4.8, 11.7)                      # run-out .. lead-in
PIVOT = Vector((14.0, 10.2, 0.0))           # tonearm pivot (216 mm from the spindle, right rear)
STYLUS = Vector((8.455, -7.346, ZR))        # stylus on the record, radius 11.2 m (start of side A)
R_STY = Vector((STYLUS.x, STYLUS.y)).length
PL_C = Vector((2.5, 0.4, 0.0)); PL_W, PL_D, PL_R = 36.0, 28.8, 2.4     # plinth centre, width, depth, corner radius
PL_T = 6.4                                  # plinth thickness (80 mm)
GROUND_Z = -8.0
OMEGA = math.radians(-4.0)                  # record spin, rad/s (clockwise seen from above)
BRAND = (0.045, 0.79, 0.456)                # #3CE6B4 mint, linear: the ONE accent (light, key numbers, focus)
SUN_C = (1.0, 0.965, 0.925)                 # soft daylight, near neutral

def node(nt, kind, **inputs):
    n = nt.nodes.new(kind)
    for k, v in inputs.items():
        if k.startswith("_"): setattr(n, k[1:], v)
        else: n.inputs[k].default_value = v
    return n

def link(nt, a, b): nt.links.new(a, b)

def math_n(nt, op, a, b=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None: continue
        if isinstance(v, (int, float)): n.inputs[i].default_value = v
        else: nt.links.new(v, n.inputs[i])
    return n.outputs[0]

PKEYS = {"color": "Base Color", "rough": "Roughness", "metal": "Metallic", "coat": "Coat Weight",
         "coat_rough": "Coat Roughness", "aniso": "Anisotropic", "aniso_rot": "Anisotropic Rotation",
         "spec": "Specular IOR Level", "emit": "Emission Color", "emit_s": "Emission Strength",
         "sheen": "Sheen Weight", "sheen_rough": "Sheen Roughness", "ior": "IOR", "trans": "Transmission Weight",
         "alpha": "Alpha", "spec_tint": "Specular Tint", "sss": "Subsurface Weight", "sss_scale": "Subsurface Scale"}
def principled(name, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    for k, v in kw.items():
        key = PKEYS[k]
        if key in ("Base Color", "Emission Color", "Specular Tint") and len(v) == 3: v = (*v, 1.0)
        p.inputs[key].default_value = v
    return m, m.node_tree, p

def emission_mat(name, color, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputMaterial"); em = node(nt, "ShaderNodeEmission", Color=(*color, 1), Strength=strength)
    link(nt, em.outputs[0], out.inputs["Surface"])
    return m, em

def link_obj(o, parent=None):
    scene.collection.objects.link(o)
    if parent: o.parent = parent
    return o

def obj_from_bm(name, bm, mats=(), parent=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me)
    for m in mats: me.materials.append(m)
    return link_obj(o, parent)

def smooth_by_angle(o, deg=30):
    bm = bmesh.new(); bm.from_mesh(o.data)
    for f in bm.faces: f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle() > math.radians(deg): e.smooth = False
    bm.to_mesh(o.data); bm.free()

def finish(o, bevel=0.0, seg=4, angle=35, weighted=True):
    """product finish: rounded edges + clean shading on big flat faces"""
    smooth_by_angle(o, angle)
    if bevel > 0:
        b = o.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = seg; b.limit_method = "ANGLE"
        b.angle_limit = math.radians(angle); b.use_clamp_overlap = True
        try: b.harden_normals = True
        except Exception: pass
    if weighted:
        w = o.modifiers.new("wn", "WEIGHTED_NORMAL"); w.keep_sharp = True
    return o

def cylinder(name, r, z0, z1, mat, verts=256, bevel=0.0, seg=4, parent=None, loc=(0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=r, radius2=r, depth=z1 - z0)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(loc[0], loc[1], (z0 + z1) / 2))
    o = obj_from_bm(name, bm, (mat,) if mat else (), parent)
    return finish(o, bevel, seg)

def box(name, size, loc, mat, bevel=0.0, seg=3, parent=None, rot=(0, 0, 0), weighted=True):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    o = obj_from_bm(name, bm, (mat,) if mat else (), parent)
    o.location = loc; o.rotation_euler = rot
    return finish(o, bevel, seg, weighted=weighted)

def smoothstep(x):
    x = max(0.0, min(1.0, x)); return x * x * x * (x * (x * 6 - 15) + 10)

def ease_io(x):
    x = max(0.0, min(1.0, x)); return 3 * x * x - 2 * x * x * x

# ------------------------------------------------------------------ CC0 assets (Poly Haven, ambientCG)
def find(*rels):
    for base in (ASSETS, DL):
        for rel in rels:
            p = os.path.join(base, rel)
            if os.path.exists(p): return p
    return None

_imgs = {}
def load_img(path, noncolor=False):
    key = (path, noncolor)
    if key not in _imgs:
        im = bpy.data.images.load(path, check_existing=True)
        if noncolor: im.colorspace_settings.name = "Non-Color"
        _imgs[key] = im
    return _imgs[key]

def acg(id_, kind):
    return find(f"textures/{id_}/{id_}_2K-JPG_{kind}.jpg", f"acg/{id_}/{id_}_2K-JPG_{kind}.jpg")

def tex_coords(nt, scale, coord="Object", rot_z=0.0, offset=(0, 0, 0)):
    tc = node(nt, "ShaderNodeTexCoord"); mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / scale, 1 / scale, 1 / scale)
    mp.inputs["Rotation"].default_value = (0, 0, rot_z); mp.inputs["Location"].default_value = offset
    link(nt, tc.outputs[coord], mp.inputs["Vector"])
    return mp.outputs[0]

def img_node(nt, path, vec, noncolor=False, box_blend=None):
    t = node(nt, "ShaderNodeTexImage"); t.image = load_img(path, noncolor); t.interpolation = "Cubic"
    if box_blend is not None: t.projection = "BOX"; t.projection_blend = box_blend
    link(nt, vec, t.inputs["Vector"])
    return t

def pbr(nt, p, id_, vec, tint=None, color_gain=1.0, rough_range=None, normal=1.0, box_blend=None, use_color=True):
    """wire an ambientCG set into a principled BSDF; tint multiplies the albedo (keeps the texture's variation only)"""
    c = acg(id_, "Color"); r = acg(id_, "Roughness"); n = acg(id_, "NormalGL")
    if c and use_color:
        tc = img_node(nt, c, vec, False, box_blend)
        col = tc.outputs["Color"]
        if tint is not None:
            mul = node(nt, "ShaderNodeMix", _data_type="RGBA", _blend_type="MULTIPLY", Factor=1.0)
            mul.inputs[7].default_value = (*tint, 1); link(nt, col, mul.inputs[6]); col = mul.outputs[2]
        if color_gain != 1.0:
            g = node(nt, "ShaderNodeMix", _data_type="RGBA", _blend_type="MULTIPLY", Factor=1.0)
            g.inputs[7].default_value = (color_gain, color_gain, color_gain, 1); link(nt, col, g.inputs[6]); col = g.outputs[2]
        link(nt, col, p.inputs["Base Color"])
    if r and rough_range:
        tr = img_node(nt, r, vec, True, box_blend)
        mr = node(nt, "ShaderNodeMapRange", **{"To Min": rough_range[0], "To Max": rough_range[1]})
        link(nt, tr.outputs["Color"], mr.inputs["Value"]); link(nt, mr.outputs["Result"], p.inputs["Roughness"])
    if n and normal > 0:
        tn = img_node(nt, n, vec, True, box_blend)
        nm = node(nt, "ShaderNodeNormalMap", Strength=normal); link(nt, tn.outputs["Color"], nm.inputs["Color"])
        link(nt, nm.outputs["Normal"], p.inputs["Normal"])
        return nm
    return None

# ------------------------------------------------------------------ materials
# plinth: warm-white matte solid surface (albedo ~0.78), plaster micro texture, a top-panel seam 1 m inside the edge
def plinth_material():
    m, nt, p = principled("hall_floor", color=(0.80, 0.785, 0.755), rough=0.5, spec=0.5)
    tc = node(nt, "ShaderNodeTexCoord"); sx = node(nt, "ShaderNodeSeparateXYZ"); link(nt, tc.outputs["Object"], sx.inputs[0])
    S_ = 1.2
    fx = math_n(nt, "FRACT", math_n(nt, "DIVIDE", sx.outputs["X"], S_)); fy = math_n(nt, "FRACT", math_n(nt, "DIVIDE", sx.outputs["Y"], S_))
    ex = math_n(nt, "MINIMUM", fx, math_n(nt, "SUBTRACT", 1.0, fx)); ey = math_n(nt, "MINIMUM", fy, math_n(nt, "SUBTRACT", 1.0, fy))
    edge = math_n(nt, "MULTIPLY", math_n(nt, "MINIMUM", ex, ey), S_)
    joint = math_n(nt, "SUBTRACT", 1.0, math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", edge, 0.0015), 0.003, clamp=True))
    cell = node(nt, "ShaderNodeCombineXYZ")
    link(nt, math_n(nt, "FLOOR", math_n(nt, "DIVIDE", sx.outputs["X"], S_)), cell.inputs["X"]); link(nt, math_n(nt, "FLOOR", math_n(nt, "DIVIDE", sx.outputs["Y"], S_)), cell.inputs["Y"])
    wn = node(nt, "ShaderNodeTexWhiteNoise"); wn.noise_dimensions = "3D"; link(nt, cell.outputs[0], wn.inputs["Vector"])
    vec = tex_coords(nt, 2.0)
    c = acg("Travertine009", "Color")
    base = node(nt, "ShaderNodeMix", _data_type="RGBA", _blend_type="MIX", Factor=0.22); base.inputs[6].default_value = (0.80, 0.785, 0.755, 1)
    if c:
        t_ = img_node(nt, c, vec); link(nt, t_.outputs["Color"], base.inputs[7])
    tone = node(nt, "ShaderNodeMix", _data_type="RGBA", _blend_type="MULTIPLY"); link(nt, math_n(nt, "MULTIPLY", wn.outputs["Value"], 0.06), tone.inputs["Factor"])
    link(nt, base.outputs[2], tone.inputs[6]); tone.inputs[7].default_value = (0.85, 0.84, 0.82, 1)
    jc = node(nt, "ShaderNodeMix", _data_type="RGBA"); link(nt, math_n(nt, "MULTIPLY", joint, 0.8), jc.inputs["Factor"]); link(nt, tone.outputs[2], jc.inputs[6]); jc.inputs[7].default_value = (0.42, 0.41, 0.39, 1)
    link(nt, jc.outputs[2], p.inputs["Base Color"])
    r_ = acg("Plaster003", "Roughness")
    rr = math_n(nt, "ADD", 0.42, math_n(nt, "MULTIPLY", wn.outputs["Value"], 0.12))
    link(nt, rr, p.inputs["Roughness"])
    n_ = acg("Plaster003", "NormalGL")
    bp = node(nt, "ShaderNodeBump", Strength=0.5, Distance=0.002); link(nt, math_n(nt, "SUBTRACT", 1.0, joint), bp.inputs["Height"])
    if n_:
        tn = img_node(nt, n_, tex_coords(nt, 3.0), True); nm = node(nt, "ShaderNodeNormalMap", Strength=0.12); link(nt, tn.outputs["Color"], nm.inputs["Color"])
        link(nt, nm.outputs["Normal"], bp.inputs["Normal"])
    link(nt, bp.outputs["Normal"], p.inputs["Normal"])
    return m
def wall_material():
    m, nt, p = principled("plaster_wall", color=(0.80, 0.79, 0.765), rough=0.85, spec=0.3)
    pbr(nt, p, "Plaster003", tex_coords(nt, 2.6), use_color=False, rough_range=(0.78, 0.92), normal=0.35, box_blend=0.2)
    return m
wall_m = wall_material()
frame_m, _, _ = principled("window_frame", color=(0.16, 0.15, 0.14), metal=1.0, rough=0.38)     # dark bronze anodised mullions
glass_win, _, _ = principled("window_glass", color=(1, 1, 1), rough=0.0, trans=1.0, ior=1.52, spec=0.5)
plinth_m = plinth_material()

def ground_material():
    m, nt, p = principled("ground", color=(0.70, 0.685, 0.65), rough=0.8, spec=0.35)
    tc = node(nt, "ShaderNodeTexCoord"); sx = node(nt, "ShaderNodeSeparateXYZ"); link(nt, tc.outputs["Object"], sx.inputs[0])
    S_ = 1.8
    fx = math_n(nt, "FRACT", math_n(nt, "DIVIDE", sx.outputs["X"], S_)); fy = math_n(nt, "FRACT", math_n(nt, "DIVIDE", sx.outputs["Y"], S_))
    ex = math_n(nt, "MINIMUM", fx, math_n(nt, "SUBTRACT", 1.0, fx)); ey = math_n(nt, "MINIMUM", fy, math_n(nt, "SUBTRACT", 1.0, fy))
    edge = math_n(nt, "MULTIPLY", math_n(nt, "MINIMUM", ex, ey), S_)                  # metres to the nearest joint
    joint = math_n(nt, "SUBTRACT", 1.0, math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", edge, 0.004), 0.008, clamp=True))
    cell = node(nt, "ShaderNodeCombineXYZ")
    link(nt, math_n(nt, "FLOOR", math_n(nt, "DIVIDE", sx.outputs["X"], S_)), cell.inputs["X"]); link(nt, math_n(nt, "FLOOR", math_n(nt, "DIVIDE", sx.outputs["Y"], S_)), cell.inputs["Y"])
    wn = node(nt, "ShaderNodeTexWhiteNoise"); wn.noise_dimensions = "3D"; link(nt, cell.outputs[0], wn.inputs["Vector"])
    vec = tex_coords(nt, 2.4)
    c = acg("Travertine009", "Color")
    base = node(nt, "ShaderNodeMix", _data_type="RGBA", _blend_type="MULTIPLY", Factor=1.0); base.inputs[7].default_value = (0.92, 0.91, 0.89, 1)
    if c:
        t_ = img_node(nt, c, vec); link(nt, t_.outputs["Color"], base.inputs[6])
    else:
        base.inputs[6].default_value = (0.75, 0.73, 0.69, 1)
    tone = node(nt, "ShaderNodeMix", _data_type="RGBA", _blend_type="MULTIPLY"); link(nt, math_n(nt, "MULTIPLY", wn.outputs["Value"], 0.12), tone.inputs["Factor"])
    link(nt, base.outputs[2], tone.inputs[6]); tone.inputs[7].default_value = (0.82, 0.81, 0.79, 1)
    jc = node(nt, "ShaderNodeMix", _data_type="RGBA"); link(nt, joint, jc.inputs["Factor"]); link(nt, tone.outputs[2], jc.inputs[6]); jc.inputs[7].default_value = (0.30, 0.29, 0.27, 1)
    link(nt, jc.outputs[2], p.inputs["Base Color"])
    bp = node(nt, "ShaderNodeBump", Strength=0.6, Distance=0.004); link(nt, math_n(nt, "SUBTRACT", 1.0, joint), bp.inputs["Height"]); link(nt, bp.outputs["Normal"], p.inputs["Normal"])
    return m
ground_m = ground_material()

# black vinyl: PVC (IOR 1.542, physicallybased.info) with carbon black, glossy; the groove field shows
# as circumferential anisotropic sheen with per-track variation; smooth glossy lands between tracks, lead-in, run-out.
TRACK_GAPS = (5.9, 7.05, 8.15, 9.35, 10.55)
def vinyl_material(name, macro=False):
    m, nt, p = principled(name, color=(0.009, 0.009, 0.010), rough=0.2, aniso=0.9, spec=0.5, ior=1.542)
    tan = node(nt, "ShaderNodeTangent", _direction_type="RADIAL", _axis="Z"); link(nt, tan.outputs[0], p.inputs["Tangent"])
    tc = node(nt, "ShaderNodeTexCoord"); sx = node(nt, "ShaderNodeSeparateXYZ"); link(nt, tc.outputs["Object"], sx.inputs[0])
    r = math_n(nt, "SQRT", math_n(nt, "ADD", math_n(nt, "MULTIPLY", sx.outputs["X"], sx.outputs["X"]), math_n(nt, "MULTIPLY", sx.outputs["Y"], sx.outputs["Y"])))
    # smooth zones: lands between tracks, run-out (inside 4.8), lead-in (outside 11.7)
    smooth = None
    for rg in TRACK_GAPS:
        g = math_n(nt, "SUBTRACT", 1.0, math_n(nt, "DIVIDE", math_n(nt, "ABSOLUTE", math_n(nt, "SUBTRACT", r, rg)), 0.045, clamp=True))
        smooth = g if smooth is None else math_n(nt, "MAXIMUM", smooth, g)
    inner = math_n(nt, "SUBTRACT", 1.0, math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", r, R_GROOVE[0]), 0.06, clamp=True))
    outer = math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", r, R_GROOVE[1]), 0.06, clamp=True)
    smooth = math_n(nt, "MAXIMUM", math_n(nt, "MAXIMUM", smooth, inner), outer)
    # per-radius modulation (loud and quiet passages cut differently): 1D noise of r
    cr = node(nt, "ShaderNodeCombineXYZ"); link(nt, math_n(nt, "MULTIPLY", r, 7.0), cr.inputs["X"])
    nz = node(nt, "ShaderNodeTexNoise", Scale=1.0, Detail=3.0, Roughness=0.55); nz.noise_dimensions = "1D"
    link(nt, math_n(nt, "MULTIPLY", r, 6.5), nz.inputs["W"])
    rough_g = math_n(nt, "ADD", 0.16, math_n(nt, "MULTIPLY", nz.outputs["Fac"], 0.18))
    rough = math_n(nt, "ADD", math_n(nt, "MULTIPLY", rough_g, math_n(nt, "SUBTRACT", 1.0, smooth)), math_n(nt, "MULTIPLY", smooth, 0.07))
    link(nt, rough, p.inputs["Roughness"])
    link(nt, math_n(nt, "MULTIPLY", math_n(nt, "SUBTRACT", 1.0, smooth), 0.82), p.inputs["Anisotropic"])
    # the played groove glows behind the stylus (world space, so it stays put while the record turns)
    geo = node(nt, "ShaderNodeNewGeometry"); wx = node(nt, "ShaderNodeSeparateXYZ"); link(nt, geo.outputs["Position"], wx.inputs[0])
    rw = math_n(nt, "SQRT", math_n(nt, "ADD", math_n(nt, "MULTIPLY", wx.outputs["X"], wx.outputs["X"]), math_n(nt, "MULTIPLY", wx.outputs["Y"], wx.outputs["Y"])))
    aw = math_n(nt, "ARCTAN2", wx.outputs["Y"], wx.outputs["X"])
    a_s = math.atan2(STYLUS.y, STYLUS.x)
    d = math_n(nt, "FLOORED_MODULO", math_n(nt, "SUBTRACT", a_s, aw), 2 * math.pi)     # angle travelled since the stylus
    along = math_n(nt, "MULTIPLY", math_n(nt, "EXPONENT", math_n(nt, "MULTIPLY", d, -2.6)), math_n(nt, "DIVIDE", d, 0.0008, clamp=True))
    rr = math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", rw, R_STY), 0.0045)
    across = math_n(nt, "EXPONENT", math_n(nt, "MULTIPLY", math_n(nt, "MULTIPLY", rr, rr), -1.0))
    glow = node(nt, "ShaderNodeValue"); glow.name = "trail"; glow.outputs[0].default_value = 0.0
    strength = math_n(nt, "MULTIPLY", math_n(nt, "MULTIPLY", along, across), glow.outputs[0])
    # rings spreading from the stylus (spatial audio): thin mint wavefronts riding the grooves
    dx = math_n(nt, "SUBTRACT", wx.outputs["X"], STYLUS.x); dy = math_n(nt, "SUBTRACT", wx.outputs["Y"], STYLUS.y)
    ds = math_n(nt, "SQRT", math_n(nt, "ADD", math_n(nt, "MULTIPLY", dx, dx), math_n(nt, "MULTIPLY", dy, dy)))
    rw = node(nt, "ShaderNodeValue"); rw.name = "ringW"; rw.outputs[0].default_value = 1.0
    for i in range(6):
        rv = node(nt, "ShaderNodeValue"); rv.name = f"ringR{i}"; rv.outputs[0].default_value = 0.0
        av = node(nt, "ShaderNodeValue"); av.name = f"ringA{i}"; av.outputs[0].default_value = 0.0
        wdt = math_n(nt, "MULTIPLY", math_n(nt, "ADD", 0.012, math_n(nt, "MULTIPLY", rv.outputs[0], 0.0009)), rw.outputs[0])
        q = math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", ds, rv.outputs[0]), wdt)
        core = math_n(nt, "EXPONENT", math_n(nt, "MULTIPLY", math_n(nt, "MULTIPLY", q, q), -1.0))
        strength = math_n(nt, "ADD", strength, math_n(nt, "MULTIPLY", core, av.outputs[0]))
    link(nt, strength, p.inputs["Emission Strength"])
    p.inputs["Emission Color"].default_value = (*BRAND, 1)
    if macro:
        # real geometry carries the grooves here; just a faint fine-scale wall texture
        pass
    return m
vinyl = vinyl_material("vinyl")
vinyl_geo = vinyl_material("vinyl_geo", True)
VINYLS = (vinyl, vinyl_geo)

def label_material():
    m, nt, p = principled("label", color=(0.84, 0.83, 0.80), rough=0.72, sheen=0.2, spec=0.35)
    vec = tex_coords(nt, 0.9)
    pbr(nt, p, "Paper001", vec, use_color=False, rough_range=(0.62, 0.82), normal=0.35)
    if LABEL and os.path.exists(LABEL):
        tc = node(nt, "ShaderNodeTexCoord")
        mp = node(nt, "ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1 / (2 * R_LABEL), 1 / (2 * R_LABEL), 1); mp.inputs["Location"].default_value = (0.5, 0.5, 0)
        link(nt, tc.outputs["Object"], mp.inputs["Vector"])
        tx = node(nt, "ShaderNodeTexImage"); tx.image = bpy.data.images.load(LABEL); tx.extension = "CLIP"
        link(nt, mp.outputs[0], tx.inputs["Vector"]); link(nt, tx.outputs["Color"], p.inputs["Base Color"])
    return m
label_m = label_material()

# Physically Based (physicallybased.info, CC0): aluminium (0.916, 0.923, 0.924), stainless (0.669, 0.639, 0.598)
def alu_material(name, rough=0.26, aniso=0.7, radial=True):
    m, nt, p = principled(name, color=(0.916, 0.923, 0.924), metal=1.0, rough=rough, aniso=aniso, spec_tint=(0.989, 0.989, 0.972))
    if radial:
        tan = node(nt, "ShaderNodeTangent", _direction_type="RADIAL", _axis="Z"); link(nt, tan.outputs[0], p.inputs["Tangent"])
    return m, nt, p
platter_alu, pa_nt, pa_p = alu_material("platter_alu", 0.22, 0.75)
# fine lathe lines on the platter rim (bump from z) + two rows of strobe dots
def platter_rim_details():
    nt, p = pa_nt, pa_p
    tc = node(nt, "ShaderNodeTexCoord"); sx = node(nt, "ShaderNodeSeparateXYZ"); link(nt, tc.outputs["Object"], sx.inputs[0])
    lathe = math_n(nt, "SINE", math_n(nt, "MULTIPLY", sx.outputs["Z"], 2 * math.pi / 0.004))
    bp = node(nt, "ShaderNodeBump", Strength=0.08, Distance=0.002); link(nt, lathe, bp.inputs["Height"]); link(nt, bp.outputs["Normal"], p.inputs["Normal"])
    ang = math_n(nt, "ARCTAN2", sx.outputs["Y"], sx.outputs["X"])
    rows = []
    for zc, n in ((0.62, 480), (0.40, 400)):
        u = math_n(nt, "SUBTRACT", math_n(nt, "FRACT", math_n(nt, "MULTIPLY", ang, n / (2 * math.pi))), 0.5)
        v = math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", sx.outputs["Z"], zc), 0.045)
        dd = math_n(nt, "ADD", math_n(nt, "MULTIPLY", math_n(nt, "MULTIPLY", u, u), 10.0), math_n(nt, "MULTIPLY", v, v))
        rows.append(math_n(nt, "LESS_THAN", dd, 0.55))
    dots = math_n(nt, "MAXIMUM", rows[0], rows[1])
    mix = node(nt, "ShaderNodeMix", _data_type="RGBA"); link(nt, dots, mix.inputs["Factor"])
    mix.inputs[6].default_value = (0.916, 0.923, 0.924, 1); mix.inputs[7].default_value = (0.05, 0.05, 0.055, 1)
    link(nt, mix.outputs[2], p.inputs["Base Color"])
    link(nt, math_n(nt, "ADD", 0.22, math_n(nt, "MULTIPLY", dots, 0.4)), p.inputs["Roughness"])
platter_rim_details()
steel, _, _ = principled("stainless_polished", color=(0.669, 0.639, 0.598), metal=1.0, rough=0.08, spec_tint=(0.804, 0.791, 0.714))
brass, _, _ = principled("brass_brushed", color=(0.887, 0.789, 0.434), metal=1.0, rough=0.32)       # Physically Based: brass
shadow_gap, _, _ = principled("shadow_gap", color=(0.05, 0.05, 0.052), rough=0.6)
rubber, _, _ = principled("rubber", color=(0.035, 0.035, 0.037), rough=0.75, spec=0.35)

# solid oak (record bins), built like real furniture panels: each board is edge-glued from staves ~8.5 cm wide.
# board() writes two UV maps (metres): "UVMap" runs U along the board on its long faces, so the ambientCG Wood095
# grain follows it; "panel" holds (across the width, through the thickness) for the staves. Long faces get a slight
# tone change per stave and faint glue lines; the end faces get end grain (oak_end): per stave, growth rings around a
# pith outside the board, pores, darker and rougher, as sawn oak is.
STAVE = 0.085
def _stave_rand(nt, x, salt):
    idx = math_n(nt, "FLOOR", math_n(nt, "DIVIDE", x, STAVE))
    wn = node(nt, "ShaderNodeTexWhiteNoise"); wn.noise_dimensions = "1D"; link(nt, math_n(nt, "ADD", idx, salt), wn.inputs["W"])
    return idx, wn.outputs["Value"]

def oak_material():
    m, nt, p = principled("oak", color=(0.55, 0.42, 0.28), rough=0.5, spec=0.45, coat=0.15, coat_rough=0.25)
    uv = node(nt, "ShaderNodeUVMap"); mp = node(nt, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / 1.1, 1 / 1.1, 1); link(nt, uv.outputs[0], mp.inputs["Vector"])     # one tile = 1.1 m of board
    pbr(nt, p, "Wood095", mp.outputs[0], tint=(1.0, 0.97, 0.93), color_gain=1.0, rough_range=(0.38, 0.6), normal=0.45)
    # staves: per-stave tone (+-8 %), a faint glue line at each joint
    pu = node(nt, "ShaderNodeUVMap", _uv_map="panel"); ps = node(nt, "ShaderNodeSeparateXYZ"); link(nt, pu.outputs[0], ps.inputs[0])
    _, r = _stave_rand(nt, ps.outputs["X"], 3.0)
    f = math_n(nt, "FRACT", math_n(nt, "DIVIDE", ps.outputs["X"], STAVE))
    seam = math_n(nt, "LESS_THAN", math_n(nt, "MINIMUM", f, math_n(nt, "SUBTRACT", 1.0, f)), 0.0005 / STAVE)
    gain = math_n(nt, "MULTIPLY", math_n(nt, "ADD", 0.93, math_n(nt, "MULTIPLY", r, 0.14)), math_n(nt, "SUBTRACT", 1.0, math_n(nt, "MULTIPLY", seam, 0.12)))
    base = p.inputs["Base Color"].links[0].from_socket
    g = node(nt, "ShaderNodeMix", _data_type="RGBA", _blend_type="MULTIPLY", Factor=1.0); link(nt, base, g.inputs[6])
    cg = node(nt, "ShaderNodeCombineXYZ"); [link(nt, gain, cg.inputs[k]) for k in ("X", "Y", "Z")]; link(nt, cg.outputs[0], g.inputs[7])
    link(nt, g.outputs[2], p.inputs["Base Color"])
    return m
oak = oak_material()

def oak_end_material():
    m, nt, p = principled("oak_end", color=(0.27, 0.19, 0.115), rough=0.7, spec=0.38, coat=0.05, coat_rough=0.45)
    pu = node(nt, "ShaderNodeUVMap", _uv_map="panel"); ps = node(nt, "ShaderNodeSeparateXYZ"); link(nt, pu.outputs[0], ps.inputs[0])
    w, t = ps.outputs["X"], ps.outputs["Y"]
    idx, r1 = _stave_rand(nt, w, 0.0)
    _, r2 = _stave_rand(nt, w, 41.0)
    cw = math_n(nt, "ADD", math_n(nt, "MULTIPLY", math_n(nt, "ADD", idx, 0.5), STAVE), math_n(nt, "MULTIPLY", math_n(nt, "SUBTRACT", r1, 0.5), 0.07))
    side = math_n(nt, "SUBTRACT", math_n(nt, "MULTIPLY", math_n(nt, "GREATER_THAN", r2, 0.5), 2.0), 1.0)
    ct = math_n(nt, "MULTIPLY", side, math_n(nt, "ADD", 0.06, math_n(nt, "MULTIPLY", math_n(nt, "ABSOLUTE", math_n(nt, "SUBTRACT", r2, 0.5)), 0.5)))
    dw = math_n(nt, "SUBTRACT", w, cw); dt = math_n(nt, "SUBTRACT", t, ct)
    d = math_n(nt, "SQRT", math_n(nt, "ADD", math_n(nt, "MULTIPLY", dw, dw), math_n(nt, "MULTIPLY", dt, dt)))
    nz = node(nt, "ShaderNodeTexNoise", Scale=60.0, Detail=3.0); link(nt, pu.outputs[0], nz.inputs["Vector"])
    d = math_n(nt, "ADD", d, math_n(nt, "MULTIPLY", math_n(nt, "SUBTRACT", nz.outputs["Fac"], 0.5), 0.004))
    ring = math_n(nt, "FRACT", math_n(nt, "DIVIDE", d, 0.0065))                  # rings ~6.5 mm apart
    late = math_n(nt, "POWER", ring, 4.0)                                       # latewood: the dense end of each ring
    pores = node(nt, "ShaderNodeTexNoise", Scale=900.0, Detail=1.0); link(nt, pu.outputs[0], pores.inputs["Vector"])
    pore = math_n(nt, "MULTIPLY", math_n(nt, "LESS_THAN", ring, 0.35), math_n(nt, "GREATER_THAN", pores.outputs["Fac"], 0.58))
    f = math_n(nt, "FRACT", math_n(nt, "DIVIDE", w, STAVE))
    seam = math_n(nt, "LESS_THAN", math_n(nt, "MINIMUM", f, math_n(nt, "SUBTRACT", 1.0, f)), 0.0015 / STAVE)
    col = node(nt, "ShaderNodeMix", _data_type="RGBA"); link(nt, late, col.inputs["Factor"])
    col.inputs[6].default_value = (0.31, 0.195, 0.10, 1); col.inputs[7].default_value = (0.16, 0.095, 0.045, 1)
    col2 = node(nt, "ShaderNodeMix", _data_type="RGBA"); link(nt, math_n(nt, "MINIMUM", math_n(nt, "ADD", math_n(nt, "MULTIPLY", pore, 0.6), seam), 1.0), col2.inputs["Factor"])
    link(nt, col.outputs[2], col2.inputs[6]); col2.inputs[7].default_value = (0.10, 0.065, 0.035, 1)
    link(nt, col2.outputs[2], p.inputs["Base Color"])
    bp = node(nt, "ShaderNodeBump", Strength=0.15, Distance=0.0005); link(nt, math_n(nt, "ADD", late, math_n(nt, "ADD", pore, seam)), bp.inputs["Height"])
    link(nt, bp.outputs["Normal"], p.inputs["Normal"])
    return m
oak_end = oak_end_material()

_board_rng = random.Random(23)
def board(name, size, loc, parent=None, bevel=0.010, seg=3, taper=None):
    """one solid oak board: long grain along its longest side, end grain on the two end faces.
    taper=(axis_sign, drop): lower the top edge by `drop` at the end of the long axis on that side (a sloped side panel)"""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    la = max(range(3), key=lambda i: size[i])
    thin = min(range(3), key=lambda i: size[i])
    wide = [i for i in range(3) if i not in (la, thin)][0]
    if taper:
        sgn, drop = taper
        for v in bm.verts:
            if v.co.z > 0 and v.co[la] * sgn > 0: v.co.z -= drop
    bm.normal_update()
    uvl = bm.loops.layers.uv.new("UVMap"); pnl = bm.loops.layers.uv.new("panel")
    ou, ov = _board_rng.uniform(0, 4), _board_rng.uniform(0, 4)
    sw = _board_rng.uniform(0, 1.0)                     # where the stave joints fall
    for f in bm.faces:
        n = f.normal; a = max(range(3), key=lambda i: abs(n[i]))
        f.material_index = 1 if a == la else 0
        o2 = [i for i in range(3) if i not in (la, a)][0] if a != la else None
        for lp in f.loops:
            co = lp.vert.co
            lp[pnl].uv = (co[wide] + sw, co[thin])
            lp[uvl].uv = (co[la] + ou, co[o2] + ov) if o2 is not None else (0.0, 0.0)
    o = obj_from_bm(name, bm, (oak, oak_end), parent); o.location = loc
    return finish(o, bevel, seg)

def rug_material():
    m, nt, p = principled("rug", color=(0.50, 0.47, 0.43), rough=0.95, sheen=0.6, sheen_rough=0.4, spec=0.2)
    vec = tex_coords(nt, 0.8)
    pbr(nt, p, "Carpet016", vec, tint=(0.66, 0.62, 0.57), rough_range=(0.85, 1.0), normal=0.8)
    return m
rug_m = rug_material()
travertine, trv_nt, trv_p = principled("travertine", color=(0.78, 0.74, 0.67), rough=0.45, spec=0.5)
pbr(trv_nt, trv_p, "Travertine009", tex_coords(trv_nt, 0.9), rough_range=(0.32, 0.55), normal=0.4, box_blend=0.2)
opal, opal_em = None, None
def opal_material():
    m, nt, p = principled("opal_glass", color=(0.93, 0.93, 0.92), rough=0.25, sss=0.6, sss_scale=0.08, coat=1.0, coat_rough=0.02)
    p.inputs["Emission Color"].default_value = (1.0, 0.95, 0.88, 1); p.inputs["Emission Strength"].default_value = 0.0
    return m, p
opal, opal_p = opal_material()
thread_m, thread_em = emission_mat("thread", BRAND, 0.0)

# sleeves: printed board. Cover from the atlas (object property "cover"), paper fibre normal (ambientCG Paper001),
# worn edges and corners (the board shows lighter where the print has rubbed), a faint ring-wear circle.
def make_atlas_placeholder():
    import numpy as np
    n = 1024; img = bpy.data.images.new("atlas_ph", n, n, alpha=False)
    px = np.zeros((n, n, 4), dtype=np.float32); px[..., 3] = 1
    rng = np.random.default_rng(3); c = n // 8
    for i in range(64):
        col, row = i % 8, i // 8; y0 = n - (row + 1) * c; x0 = col * c
        a = rng.random(3) ** 1.6; b = rng.random(3) ** 1.6
        yy, xx = np.mgrid[0:c, 0:c] / c
        f = (xx + yy) / 2
        px[y0:y0 + c, x0:x0 + c, :3] = a * (1 - f[..., None]) + b * f[..., None]
    img.pixels = px.ravel(); return img

def sleeve_material():
    m, nt, p = principled("sleeve_cover", color=(0.5, 0.5, 0.5), rough=0.5, spec=0.42, sheen=0.15)
    img = bpy.data.images.load(ATLAS) if (ATLAS and os.path.exists(ATLAS)) else make_atlas_placeholder()
    uv = node(nt, "ShaderNodeUVMap"); at = node(nt, "ShaderNodeAttribute", _attribute_type="OBJECT", _attribute_name="cover")
    sep = node(nt, "ShaderNodeSeparateXYZ"); link(nt, uv.outputs[0], sep.inputs[0])
    idx = at.outputs["Fac"]
    col = math_n(nt, "FLOORED_MODULO", idx, 8.0); row = math_n(nt, "FLOOR", math_n(nt, "DIVIDE", idx, 8.0))
    uu = math_n(nt, "DIVIDE", math_n(nt, "ADD", sep.outputs["X"], col), 8.0)
    vv = math_n(nt, "DIVIDE", math_n(nt, "ADD", sep.outputs["Y"], math_n(nt, "SUBTRACT", 7.0, row)), 8.0)
    cmb = node(nt, "ShaderNodeCombineXYZ"); link(nt, uu, cmb.inputs["X"]); link(nt, vv, cmb.inputs["Y"])
    tx = node(nt, "ShaderNodeTexImage"); tx.image = img; tx.interpolation = "Cubic"; tx.extension = "EXTEND"
    link(nt, cmb.outputs[0], tx.inputs["Vector"])
    # wear mask: distance to the sleeve edge in UV, broken up with noise; corners wear most
    u_, v_ = sep.outputs["X"], sep.outputs["Y"]
    du = math_n(nt, "MINIMUM", u_, math_n(nt, "SUBTRACT", 1.0, u_)); dv = math_n(nt, "MINIMUM", v_, math_n(nt, "SUBTRACT", 1.0, v_))
    dmin = math_n(nt, "MINIMUM", du, dv)
    corner = math_n(nt, "SQRT", math_n(nt, "ADD", math_n(nt, "MULTIPLY", du, du), math_n(nt, "MULTIPLY", dv, dv)))
    nz = node(nt, "ShaderNodeTexNoise", Scale=60.0, Detail=6.0, Roughness=0.7); link(nt, uv.outputs[0], nz.inputs["Vector"])
    seed = node(nt, "ShaderNodeAttribute", _attribute_type="OBJECT", _attribute_name="seed")
    n_off = math_n(nt, "MULTIPLY", math_n(nt, "SUBTRACT", nz.outputs["Fac"], 0.5), 0.010)
    wear_e = math_n(nt, "SUBTRACT", 1.0, math_n(nt, "DIVIDE", math_n(nt, "ADD", dmin, n_off), 0.006, clamp=True))
    wear_c = math_n(nt, "SUBTRACT", 1.0, math_n(nt, "DIVIDE", math_n(nt, "ADD", corner, math_n(nt, "MULTIPLY", n_off, 2.0)), 0.035, clamp=True))
    wear = math_n(nt, "MULTIPLY", math_n(nt, "MAXIMUM", math_n(nt, "MULTIPLY", wear_e, 0.75), wear_c), math_n(nt, "ADD", 0.55, math_n(nt, "MULTIPLY", seed.outputs["Fac"], 0.45)))
    # ring wear: the record inside has rubbed a faint circle through the print
    cu = math_n(nt, "SUBTRACT", u_, 0.5); cv = math_n(nt, "SUBTRACT", v_, 0.5)
    rad = math_n(nt, "SQRT", math_n(nt, "ADD", math_n(nt, "MULTIPLY", cu, cu), math_n(nt, "MULTIPLY", cv, cv)))
    rq = math_n(nt, "DIVIDE", math_n(nt, "SUBTRACT", rad, 0.455), 0.012)
    ring = math_n(nt, "MULTIPLY", math_n(nt, "EXPONENT", math_n(nt, "MULTIPLY", math_n(nt, "MULTIPLY", rq, rq), -1.0)), math_n(nt, "MULTIPLY", nz.outputs["Fac"], 0.10))
    worn = node(nt, "ShaderNodeMix", _data_type="RGBA"); link(nt, math_n(nt, "MINIMUM", math_n(nt, "ADD", wear, ring), 1.0), worn.inputs["Factor"])
    link(nt, tx.outputs["Color"], worn.inputs[6]); worn.inputs[7].default_value = (0.80, 0.78, 0.73, 1)
    link(nt, worn.outputs[2], p.inputs["Base Color"])
    link(nt, math_n(nt, "ADD", 0.46, math_n(nt, "MULTIPLY", wear, 0.35)), p.inputs["Roughness"])
    # paper fibre
    fib = acg("Paper001", "NormalGL")
    if fib:
        mp = node(nt, "ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.0, 1.0, 1); link(nt, uv.outputs[0], mp.inputs["Vector"])   # one tile per sleeve: the map's seam falls on the edge
        tn = img_node(nt, fib, mp.outputs[0], True)
        nm = node(nt, "ShaderNodeNormalMap", Strength=0.6); link(nt, tn.outputs["Color"], nm.inputs["Color"]); link(nt, nm.outputs["Normal"], p.inputs["Normal"])
    sel = node(nt, "ShaderNodeAttribute", _attribute_type="OBJECT", _attribute_name="sel")
    link(nt, tx.outputs["Color"], p.inputs["Emission Color"])
    link(nt, math_n(nt, "MULTIPLY", sel.outputs["Fac"], 0.6), p.inputs["Emission Strength"])
    return m
sleeve_m = sleeve_material()
def sleeve_edge_material():
    m, nt, p = principled("sleeve_edge", color=(0.80, 0.78, 0.73), rough=0.8, spec=0.35)
    c = acg("Cardboard002", "NormalGL")
    if c:
        vec = tex_coords(nt, 0.3)
        tn = img_node(nt, c, vec, True, 0.2); nm = node(nt, "ShaderNodeNormalMap", Strength=0.3)
        link(nt, tn.outputs["Color"], nm.inputs["Color"]); link(nt, nm.outputs["Normal"], p.inputs["Normal"])
    return m
sleeve_edge = sleeve_edge_material()

# ------------------------------------------------------------------ the hall: a warm-white atrium around the turntable
# floor = the plinth (z = 0), plaster walls 16 m high, tall windows on the back and left walls (the sun comes from the
# back left), a skylight diffuser over the record. Outside: a paved court and a few trees seen through the windows.
HX0, HX1, HY0, HY1, HZ, WT = -22.0, 26.0, -20.0, 22.0, 16.0, 0.8
WIN_Z0, WIN_Z1, BAY, WIN_W = 0.45, 14.6, 6.0, 3.6
def hall():
    fl = bpy.data.objects.new("floor", bpy.data.meshes.new("floor"))
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    bmesh.ops.scale(bm, vec=(HX1 - HX0 + 2 * WT, HY1 - HY0 + 2 * WT, 1), verts=bm.verts)
    bmesh.ops.translate(bm, vec=((HX0 + HX1) / 2, (HY0 + HY1) / 2, 0), verts=bm.verts); bm.to_mesh(fl.data); bm.free()
    fl.data.materials.append(plinth_m); link_obj(fl)
    def wall_x(y0, y1, x0, x1, windows):
        """a wall running along x between x0 and x1, thickness from y0 to y1"""
        L = x1 - x0
        if not windows:
            box("wall", (L, y1 - y0, HZ), ((x0 + x1) / 2, (y0 + y1) / 2, HZ / 2), wall_m, 0.0); return
        nb = int(round(L / BAY))
        for i in range(nb + 1):
            px = x0 + i * BAY
            box("pier", ((BAY - WIN_W), y1 - y0, HZ), (px, (y0 + y1) / 2, HZ / 2), wall_m, 0.0)
        box("sill", (L, y1 - y0, WIN_Z0), ((x0 + x1) / 2, (y0 + y1) / 2, WIN_Z0 / 2), wall_m, 0.0)
        box("lintel", (L, y1 - y0, HZ - WIN_Z1), ((x0 + x1) / 2, (y0 + y1) / 2, (WIN_Z1 + HZ) / 2), wall_m, 0.0)
        for i in range(nb):
            cx = x0 + (i + 0.5) * BAY; yo = y1 - 0.12 if y0 > 0 else y0 + 0.12
            for k in range(3):                     # slim mullions: two verticals, transoms every 4 m
                pass
            for vx in (cx - WIN_W / 2 + 0.03, cx + WIN_W / 2 - 0.03, cx):
                box("mullion", (0.07, 0.14, WIN_Z1 - WIN_Z0), (vx, yo, (WIN_Z0 + WIN_Z1) / 2), frame_m, 0.008)
            for tz in (WIN_Z0 + 0.04, 4.5, 8.5, 12.0, WIN_Z1 - 0.04):
                box("transom", (WIN_W, 0.14, 0.07), (cx, yo, tz), frame_m, 0.008)
            g = box("glass", (WIN_W, 0.01, WIN_Z1 - WIN_Z0), (cx, yo, (WIN_Z0 + WIN_Z1) / 2), glass_win, 0.0, weighted=False)
            g.visible_shadow = False; g.visible_diffuse = False
    def wall_y(x0, x1, y0, y1, windows):
        L = y1 - y0
        if not windows:
            box("wall", (x1 - x0, L, HZ), ((x0 + x1) / 2, (y0 + y1) / 2, HZ / 2), wall_m, 0.0); return
        nb = int(round(L / BAY))
        for i in range(nb + 1):
            py = y0 + i * BAY
            box("pier", (x1 - x0, (BAY - WIN_W), HZ), ((x0 + x1) / 2, py, HZ / 2), wall_m, 0.0)
        box("sill", (x1 - x0, L, WIN_Z0), ((x0 + x1) / 2, (y0 + y1) / 2, WIN_Z0 / 2), wall_m, 0.0)
        box("lintel", (x1 - x0, L, HZ - WIN_Z1), ((x0 + x1) / 2, (y0 + y1) / 2, (WIN_Z1 + HZ) / 2), wall_m, 0.0)
        for i in range(nb):
            cy = y0 + (i + 0.5) * BAY; xo = x0 + 0.12
            for vy in (cy - WIN_W / 2 + 0.03, cy + WIN_W / 2 - 0.03, cy):
                box("mullion", (0.14, 0.07, WIN_Z1 - WIN_Z0), (xo, vy, (WIN_Z0 + WIN_Z1) / 2), frame_m, 0.008)
            for tz in (WIN_Z0 + 0.04, 4.5, 8.5, 12.0, WIN_Z1 - 0.04):
                box("transom", (0.14, WIN_W, 0.07), (xo, cy, tz), frame_m, 0.008)
            g = box("glass", (0.01, WIN_W, WIN_Z1 - WIN_Z0), (xo, cy, (WIN_Z0 + WIN_Z1) / 2), glass_win, 0.0, weighted=False)
            g.visible_shadow = False; g.visible_diffuse = False
    wall_x(HY1, HY1 + WT, HX0 - WT, HX1 + WT, True)          # back: windows
    wall_x(HY0 - WT, HY0, HX0 - WT, HX1 + WT, False)         # front: solid
    wall_y(HX0 - WT, HX0, HY0, HY1, True)                    # left: windows
    wall_y(HX1, HX1 + WT, HY0, HY1, False)                   # right: solid
    # skirting shadow gap along the solid walls
    # ceiling with a skylight over the record
    SK = (-15.0, 19.0, -14.0, 16.0)
    T = 0.7
    box("ceil_f", (HX1 - HX0 + 2 * WT, SK[2] - HY0 + WT, T), ((HX0 + HX1) / 2, (HY0 - WT + SK[2]) / 2, HZ + T / 2), wall_m)
    box("ceil_b", (HX1 - HX0 + 2 * WT, HY1 + WT - SK[3], T), ((HX0 + HX1) / 2, (SK[3] + HY1 + WT) / 2, HZ + T / 2), wall_m)
    box("ceil_l", (SK[0] - HX0 + WT, SK[3] - SK[2], T), ((HX0 - WT + SK[0]) / 2, (SK[2] + SK[3]) / 2, HZ + T / 2), wall_m)
    box("ceil_r", (HX1 + WT - SK[1], SK[3] - SK[2], T), ((SK[1] + HX1 + WT) / 2, (SK[2] + SK[3]) / 2, HZ + T / 2), wall_m)
    # coffer beams across the skylight
    x = SK[0] + 3.4
    while x < SK[1] - 0.1:
        box("beam", (0.32, SK[3] - SK[2], 1.1), (x, (SK[2] + SK[3]) / 2, HZ + 0.15), wall_m, 0.02); x += 3.4
    # diffuser: what the camera sees in the skylight (a glowing white lay-light); the light itself comes from an area lamp
    dm, dem = emission_mat("diffuser", (1.0, 1.0, 1.0), float(arg("--diffuser", 2.2)))
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    bmesh.ops.scale(bm, vec=(SK[1] - SK[0], SK[3] - SK[2], 1), verts=bm.verts)
    d_ = obj_from_bm("diffuser", bm, (dm,)); d_.location = ((SK[0] + SK[1]) / 2, (SK[2] + SK[3]) / 2, HZ + 0.69)
    d_.visible_diffuse = False; d_.visible_shadow = True      # a diffusing roof: it stops the direct sun (the area lamp below is its glow)
    sk_l = bpy.data.lights.new("skylight", "AREA"); sk_l.shape = "RECTANGLE"; sk_l.size = SK[1] - SK[0]; sk_l.size_y = SK[3] - SK[2]
    sk_l.energy = float(arg("--skyl", 9000.0)); sk_l.color = (0.97, 0.98, 1.0)
    sk_o = bpy.data.objects.new("skylight", sk_l); link_obj(sk_o); sk_o.location = ((SK[0] + SK[1]) / 2, (SK[2] + SK[3]) / 2, HZ + 0.6)
    sk_o.visible_camera = False; sk_o.visible_glossy = True
    # outside: a paved court at floor level
    gnd = bpy.data.objects.new("ground", bpy.data.meshes.new("ground"))
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=600.0); bm.to_mesh(gnd.data); bm.free()
    gnd.data.materials.append(ground_m); gnd.location = (0, 0, -0.02); link_obj(gnd)
hall()
def hall_furnishing():
    for k, (x, y, sc) in enumerate(((-19.6, 19.6, 2.1), (23.4, 19.4, 2.3), (-19.8, -17.6, 1.9), (23.0, -17.4, 2.0), (-19.6, 7.0, 1.6))):
        place("potted_plant_02", Vector((x, y, 0.0)), random.uniform(0, 360), None, sc)
    g = bpy.data.objects.new("lounge", None); link_obj(g); g.location = (-16.5, -13.0, 0.0); g.rotation_euler = (0, 0, math.radians(38))
    cylinder("lounge_rug", 2.4, 0.0, 0.018, rug_m, 192, 0.008, 2, g)
    place("modern_arm_chair_01", Vector((-0.9, 0.9, 0.018)), 200.0, g); place("modern_arm_chair_01", Vector((1.0, 0.8, 0.018)), 160.0, g)
    place("modern_coffee_table_01", Vector((0.0, -0.4, 0.018)), 0.0, g); place("ceramic_vase_01", Vector((0.3, -0.4, 0.408)), 30.0, g)
def trees():
    rnd = random.Random(5)
    spots = [(-14, 31, 2.0), (-2, 34, 1.7), (9, 30, 2.1), (21, 33, 1.8), (-31, 14, 1.9), (-33, 0, 2.2), (-30, -12, 1.8), (-38, 26, 2.0), (2, 44, 2.2)]
    for k, (x, y, sc) in enumerate(spots):
        aid = "tree_small_02" if k % 3 else "island_tree_02"
        place(aid, Vector((x, y, 0.0)), rnd.uniform(0, 360), None, sc * (1.0 if aid == "tree_small_02" else 0.8))

# ------------------------------------------------------------------ platter, record, label, spindle
platter = bpy.data.objects.new("platter", None); link_obj(platter)       # everything that turns
cylinder("platter_gap", 10.6, 0.0, 0.16, shadow_gap, 256)                  # recessed bearing hub: the platter floats
rim = cylinder("platter_rim", 12.15, 0.14, 0.90, platter_alu, 720, 0.03, 4, platter)
mat_top = cylinder("platter_mat_edge", 12.08, 0.89, 0.905, rubber, 720, 0.0, 1, platter)
rec = cylinder("record", R_REC, 0.90, ZR, vinyl, 720, 0.035, 5, platter)
label = cylinder("label", R_LABEL, ZR - 0.004, ZR + 0.003, label_m, 512, 0.004, 2, platter)
spindle = cylinder("spindle", 0.28, ZR, ZR + 1.05, steel, 128, 0.06, 5, platter)
cylinder("spindle_washer", 0.62, ZR + 0.003, ZR + 0.03, steel, 128, 0.01, 2, platter)

# real V grooves in a band around the stylus radius (macro and the opening): revolved profile, pitch 8 mm (0.1 mm x 80)
def groove_band(r0, r1, pitch=0.008, depth=0.0035, a0=None, span=None, steps=None):
    bm = bmesh.new()
    n = int(round((r1 - r0) / pitch))
    prof = [(r0 + j * pitch / 2, 0.0 if j % 2 == 0 else -depth) for j in range(2 * n + 1)]
    full = span is None
    if full: span = 2 * math.pi
    steps = steps or int(span / (2 * math.pi) * 4096)
    rows = []
    for k in range(steps + (0 if full else 1)):
        a = (a0 or 0.0) + span * k / steps
        ca, sa = math.cos(a), math.sin(a); row = []
        for j, (r, z) in enumerate(prof):
            g = j // 2
            wob = 0.0007 * math.sin(a * 2600 + g * 1.7) * (0.6 + 0.4 * math.sin(a * 91 + g)) if j % 2 == 1 else 0.0
            row.append(bm.verts.new(((r + wob) * ca, (r + wob) * sa, ZR + z + 0.0004)))
        rows.append(row)
    nr = len(rows)
    for k in range(nr if full else nr - 1):
        a_, b_ = rows[k], rows[(k + 1) % nr]
        for j in range(len(prof) - 1):
            bm.faces.new((a_[j], a_[j + 1], b_[j + 1], b_[j]))
    for f in bm.faces: f.smooth = True
    return obj_from_bm("groove_band", bm, (vinyl_geo,), platter)

# ------------------------------------------------------------------ tonearm (tonearm80.py, product grade)
try:
    if arg("--noarm"): raise RuntimeError("--noarm")
    import tonearm80
    ARM = tonearm80.build(pivot_xy=(PIVOT.x, PIVOT.y), stylus_xy=(STYLUS.x, STYLUS.y), spindle_xy=(0.0, 0.0),
                          plinth_z=0.0, record_top_z=ZR)
    TIP = Vector(ARM["stylus_tip"])
    print("tonearm80: ok", len(ARM.get("objects", [])), "objects")
except Exception as e:
    print("tonearm80 unavailable, placeholder:", repr(e)[:200])
    ph_m, _, _ = principled("arm_ph", color=(0.9, 0.9, 0.9), metal=1.0, rough=0.25)
    d = (STYLUS - PIVOT); d.z = 0; L = d.length; d.normalize()
    cylinder("arm_pillar", 0.6, 0.0, ZR + 2.2, ph_m, 96, 0.05, loc=(PIVOT.x, PIVOT.y))
    arm = bpy.data.objects.new("arm_ph", bpy.data.meshes.new("arm_ph")); link_obj(arm)
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=64, radius1=0.48, radius2=0.34, depth=L - 1.6)
    bm.to_mesh(arm.data); bm.free(); arm.data.materials.append(ph_m)
    arm.location = PIVOT + d * (L - 1.6) / 2 + Vector((0, 0, ZR + 2.2)); arm.rotation_mode = "QUATERNION"; arm.rotation_quaternion = d.to_track_quat("Z", "Y")
    box("cart_ph", (0.9, 1.6, 1.1), STYLUS + Vector((0, 0, 0.65)), ph_m, 0.06)
    TIP = STYLUS.copy()
    ARM = {"focus_points": {"tip": TIP, "cartridge": STYLUS + Vector((0, 0, 0.6)), "pivot": PIVOT + Vector((0, 0, 3.0)), "counterweight": PIVOT - d * 3.6 + Vector((0, 0, 3.2))}}
FP = {k: Vector(v) for k, v in ARM.get("focus_points", {}).items()}
# the contact point lights the groove: a tiny mint lamp just above the tip (light is the accent's job)
tip_l = bpy.data.lights.new("tip_light", "POINT"); tip_l.color = BRAND; tip_l.energy = 0.0; tip_l.shadow_soft_size = 0.004
tip_lamp = bpy.data.objects.new("tip_light", tip_l); link_obj(tip_lamp)
_gt = Vector((-STYLUS.y, STYLUS.x, 0)).normalized() * -1.0
tip_lamp.location = TIP + _gt * 0.035 + Vector((0, 0, 0.003))     # just downstream of the stone, in the groove: the contact point glows, not the diamond
tip_lamp.visible_glossy = False

# ------------------------------------------------------------------ CC0 furniture (Poly Haven glTF), instanced
ASSET_COLL = bpy.data.collections.new("assets"); scene.collection.children.link(ASSET_COLL)
_models = {}
def load_model(aid):
    if aid in _models: return _models[aid]
    path = find(f"models/{aid}/{aid}_2k.gltf", f"ph/models/{aid}/{aid}_2k.gltf", f"models/{aid}/{aid}_1k.gltf", f"ph/models/{aid}/{aid}_1k.gltf")
    if not path:
        print("model missing", aid); _models[aid] = None; return None
    coll = bpy.data.collections.new("m_" + aid); ASSET_COLL.children.link(coll)
    lc = bpy.context.view_layer.layer_collection.children["assets"].children["m_" + aid]
    bpy.context.view_layer.active_layer_collection = lc
    bpy.ops.import_scene.gltf(filepath=path)
    bpy.context.view_layer.active_layer_collection = bpy.context.view_layer.layer_collection
    _models[aid] = coll
    return coll

_place_n = [0]
def place(aid, loc, yaw_deg, parent=None, scale=1.0):
    coll = load_model(aid)
    if coll is None: return None
    _place_n[0] += 1
    e = bpy.data.objects.new(f"{aid}.{_place_n[0]:03d}", None); e.instance_type = "COLLECTION"; e.instance_collection = coll
    link_obj(e, parent); e.location = loc; e.rotation_euler = (0, 0, math.radians(yaw_deg)); e.scale = (scale, scale, scale)
    return e

def rec_pt(ang_deg, r, z=ZR):
    a = math.radians(ang_deg); return Vector((r * math.cos(a), r * math.sin(a), z))

def yaw_to(p, q):
    d = Vector(q) - Vector(p); return math.degrees(math.atan2(d.y, d.x)) - 90.0   # glTF assets face -Y after import: rotate so the front looks at q

def rug(name, centre, r=1.55, parent=None):
    o = cylinder(name, r, 0.0, 0.018, rug_m, 192, 0.008, 2, parent, loc=(centre.x, centre.y)); return o

def floor_lamp(name, base, parent=None):
    """an original floor lamp: chamfered travertine base, brushed-brass collar and cup, polished stem, inline switch,
    fabric cord to the floor, opal glass globe"""
    g = bpy.data.objects.new(name, None); link_obj(g, parent); g.location = base
    cylinder(name + "_base", 0.17, 0.0, 0.05, travertine, 128, 0.014, 4, g)
    cylinder(name + "_collar", 0.024, 0.05, 0.095, brass, 64, 0.004, 2, g)
    cylinder(name + "_stem", 0.011, 0.095, 1.36, steel, 48, 0.0, 1, g)
    cylinder(name + "_ring", 0.016, 0.62, 0.64, brass, 48, 0.003, 2, g)
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=96, radius1=0.022, radius2=0.075, depth=0.06)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, 1.39)); cup = obj_from_bm(name + "_cup", bm, (brass,), g); finish(cup, 0.004, 2)
    cu = bpy.data.curves.new(name + "_cord", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 0.0045; cu.bevel_resolution = 3
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(2)
    for bp_, co, hl, hr in zip(sp.bezier_points, ((0.0, -0.16, 0.03), (0.06, -0.55, 0.005), (0.32, -0.9, 0.005)),
                               ((0.0, -0.1, 0.05), (0.02, -0.42, 0.005), (0.25, -0.8, 0.005)), ((0.0, -0.22, 0.01), (0.1, -0.68, 0.005), (0.4, -1.0, 0.005))):
        bp_.co = co; bp_.handle_left_type = bp_.handle_right_type = "FREE"; bp_.handle_left = hl; bp_.handle_right = hr
    cord = bpy.data.objects.new(name + "_cord", cu); cord.data.materials.append(rubber); link_obj(cord, g)
    box(name + "_switch", (0.028, 0.05, 0.018), (0.04, -0.47, 0.012), rubber, 0.006, 2, g)
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=96, v_segments=48, radius=0.19)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, 1.58)); gl = obj_from_bm(name + "_globe", bm, (opal,), g)
    for f in gl.data.polygons: f.use_smooth = True
    li = bpy.data.lights.new(name + "_l", "POINT"); li.energy = 0.0; li.color = (1.0, 0.95, 0.88); li.shadow_soft_size = 0.18
    lo = bpy.data.objects.new(name + "_l", li); link_obj(lo, g); lo.location = (0, 0, 1.58)
    return g, li

# four listening corners on the record (they turn with it): the four friends in four cities of "listen together"
ISLANDS = [  # (angle deg, radius, chair, table, extra)
    (270.0, 9.0, "modern_arm_chair_01", "side_table_01", "ceramic_vase_02"),
    (112.0, 9.3, "mid_century_lounge_chair", "coffee_table_round_01", "potted_plant_04"),
    (298.0, 5.6, "modern_arm_chair_01", "modern_coffee_table_01", "ceramic_vase_04"),
    (24.0, 8.2, "mid_century_lounge_chair", "side_table_01", "potted_plant_02"),
]
islands = []
for k, (ang, r, chair, table, extra) in enumerate(ISLANDS):
    c = rec_pt(ang, r)
    grp = bpy.data.objects.new(f"island{k}", None); link_obj(grp, platter); grp.location = c
    rug(f"rug{k}", Vector((0, 0)), 1.6, grp)
    to_c = (Vector((0, 0, 0)) - Vector((c.x, c.y, 0))).normalized()     # the chair looks toward the spindle
    side = Vector((-to_c.y, to_c.x, 0))
    face = math.degrees(math.atan2(to_c.y, to_c.x)) + 90.0
    ch = place(chair, Vector((0, 0, 0.018)) - to_c * 0.25, face + random.uniform(-14, 14), grp)
    tb = place(table, side * 1.05 + to_c * 0.15 + Vector((0, 0, 0.018)), random.uniform(0, 360) if "round" in table else face, grp)
    ex = place(extra, side * -1.15 - to_c * 0.35 + Vector((0, 0, 0.018)), random.uniform(0, 360), grp)
    lamp, li = floor_lamp(f"lamp{k}", Vector((0, 0, 0.018)) - to_c * 1.05 + side * 0.75, grp)
    islands.append(dict(grp=grp, light=li, centre=c, ang=ang, r=r))

# ------------------------------------------------------------------ record bins with giant sleeves (on the record)
SLV = 2.6; SLV_T = 0.032
def sleeve_mesh():
    bm = bmesh.new(); w, t, h = SLV, SLV_T, SLV
    v = [bm.verts.new(c) for c in ((-w/2, -t/2, 0), (w/2, -t/2, 0), (w/2, t/2, 0), (-w/2, t/2, 0),
                                   (-w/2, -t/2, h), (w/2, -t/2, h), (w/2, t/2, h), (-w/2, t/2, h))]
    # faces: -Y (front, the cover), +Y (back), sides, top, bottom
    faces = [(0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)]
    fs = [bm.faces.new([v[i] for i in f]) for f in faces]
    uvl = bm.loops.layers.uv.new("UVMap")
    for k, f in enumerate(fs):
        f.material_index = 0 if k < 2 else 1
        for lp in f.loops:
            co = lp.vert.co
            if k == 0: lp[uvl].uv = ((co.x + w/2) / w, co.z / h)
            elif k == 1: lp[uvl].uv = ((w/2 - co.x) / w, co.z / h)
            else: lp[uvl].uv = (0.5, 0.5)
    me = bpy.data.meshes.new("sleeve"); bm.to_mesh(me); bm.free()
    me.materials.append(sleeve_m); me.materials.append(sleeve_edge)
    return me
SLEEVE = sleeve_mesh()

# the catalogue's most colourful covers go to the front of the bins (atlas index, row-major from the top left)
COLOURFUL = [2, 13, 4, 29, 17, 38, 12, 55, 10, 45, 26, 62, 7, 48, 19, 37, 15, 43, 51, 57, 61, 25, 30, 1, 21, 9, 39, 33, 47, 52, 34, 24]
BIN_W, BIN_H, BIN_T = SLV + 0.16, 1.05, 0.055
bins = []
_cover = [0]
def record_bin(name, centre, yaw_deg, n=14, parent=None, pitch=0.105, lean=11.0):
    """an oak bin (open top) with n sleeves leaning back; local -Y is the bin's front (the browsing side, covers face it)"""
    g = bpy.data.objects.new(name, None); link_obj(g, parent); g.location = centre; g.rotation_euler = (0, 0, math.radians(yaw_deg))
    L = n * pitch + 0.55
    FT = 0.035                                   # four rubber feet: a shadow line under the bin
    HF = BIN_H * 0.62                            # front height; the side panels slope from it up to the full back height
    IW = BIN_W - 2 * BIN_T                       # inside width: front, back and floor sit between the sides
    # sides run the full length, so their end grain shows at the four corners; the top edge slopes to the front
    for sx_ in (-1, 1):
        board(name + f"_side{sx_}", (BIN_T, L, BIN_H), (sx_ * (BIN_W / 2 - BIN_T / 2), 0, FT + BIN_H / 2), g, 0.010, 3, taper=(-1, BIN_H - HF))
    board(name + "_front", (IW, BIN_T, HF - 0.03), (0, -L / 2 + BIN_T / 2, FT + (HF - 0.03) / 2), g, 0.010)
    board(name + "_back", (IW, BIN_T, BIN_H - 0.03), (0, L / 2 - BIN_T / 2, FT + (BIN_H - 0.03) / 2), g, 0.010)
    board(name + "_floor", (IW, L - 2 * BIN_T, BIN_T), (0, 0, FT + BIN_T / 2 + 0.04), g, 0.006)
    for fx_ in (-1, 1):
        for fy_ in (-1, 1):
            cylinder(name + "_foot", 0.05, 0.0, FT, rubber, 32, 0.008, 2, g, loc=(fx_ * (BIN_W / 2 - 0.12), fy_ * (L / 2 - 0.12)))
    sl = []
    for i in range(n):
        o = bpy.data.objects.new(f"{name}_s{i}", SLEEVE); link_obj(o, g)
        y = -L / 2 + 0.24 + i * pitch
        a = math.radians(lean + random.uniform(-1.6, 1.6))
        o.location = (random.uniform(-0.03, 0.03), y, FT + BIN_T + 0.044)
        o.rotation_euler = (a, 0, math.radians(random.uniform(-0.8, 0.8)))      # leaning back, away from the browsing side
        o["cover"] = float(COLOURFUL[(_cover[0] + i) % len(COLOURFUL)] if i < 3 else (_cover[0] * 7 + i * 5) % 64)
        o["seed"] = random.random(); o["sel"] = 0.0
        sl.append(o)
    _cover[0] += 3
    d = dict(grp=g, sleeves=sl, L=L, n=n)
    bins.append(d)
    return d

# rows of bins side by side along the grooves, browsing side toward an aisle; all inside r < 10 (the arm passes over the
# outer band at ~2.2 m, and the sleeves stand 2.6 m)
BIN_ROWS = [  # (radius, first angle, count, facing): "out" = browsing side faces the record edge
    (6.2, 120.0, 6, "out"),
    (8.6, 318.0, 3, "in"),
    (5.0, 62.0, 2, "out"),
]
for ri, (r, a0, cnt, facing) in enumerate(BIN_ROWS):
    step = math.degrees((BIN_W + 0.14) / r)
    for j in range(cnt):
        ang = a0 + j * step
        c = rec_pt(ang, r)
        yaw = ang + 90.0 if facing == "out" else ang - 90.0       # local -Y toward the aisle
        record_bin(f"bin{ri}_{j}", c, yaw, n=13 + ((ri + j) % 3), parent=platter)

trees()
hall_furnishing()

# ------------------------------------------------------------------ listen together: threads between the corners
threads = []
def thread(i, a, b, lift=2.4):
    pa = islands[a]["centre"] + Vector((0, 0, 1.58)); pb = islands[b]["centre"] + Vector((0, 0, 1.58))
    cu = bpy.data.curves.new(f"thread{i}", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = 0.012; cu.bevel_resolution = 4
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(1)
    mid = (pa + pb) / 2 + Vector((0, 0, 0.45 + (pa - pb).length * 0.17))      # short spans stay low and wide
    for bp, co in zip(sp.bezier_points, (pa, pb)):
        bp.co = co; bp.handle_left_type = bp.handle_right_type = "FREE"
        bp.handle_left = bp.handle_right = co.lerp(mid, 0.55)
    cu.bevel_factor_end = 0.0
    o = bpy.data.objects.new(f"thread{i}", cu); o.data.materials.append(thread_m); link_obj(o, platter)
    o.visible_shadow = False
    threads.append(dict(obj=o, cu=cu))
for i, (a, b) in enumerate(((0, 1), (1, 3), (3, 2), (2, 0))): thread(i, a, b)

def set_social(lamps=0.0, grow=0.0, level=0.0):
    for k, isl in enumerate(islands):
        u = max(0.0, min(1.0, lamps * 4 - k * 0.6))
        isl["light"].energy = 60.0 * u
    opal_p.inputs["Emission Strength"].default_value = 6.0 * max(0.0, min(1.0, lamps))
    for k, th in enumerate(threads):
        g = max(0.0, min(1.0, grow * 1.6 - k * 0.2)); th["cu"].bevel_factor_end = smoothstep(g)
    thread_em.inputs["Strength"].default_value = 9.0 * level

# ------------------------------------------------------------------ app panels: invisible emitters + exported transforms
PANEL_SIZES = {"radio": (390, 844), "playing": (390, 844), "spatial": (390, 844), "room": (390, 844), "library": (390, 844), "web": (1440, 900)}
panels = {}
def panel(pid, ui, loc, yaw_deg, height, tilt_deg=0.0, strength=0.5):
    w_px, h_px = PANEL_SIZES[ui]; hgt = height; wid = hgt * w_px / h_px
    img_path = os.path.join(PROXIES, f"{ui}.png")
    m = bpy.data.materials.new(f"panel_{pid}"); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    out = node(nt, "ShaderNodeOutputMaterial"); em = node(nt, "ShaderNodeEmission", Strength=strength)
    if os.path.exists(img_path):
        tx = node(nt, "ShaderNodeTexImage"); tx.image = bpy.data.images.load(img_path)
        pm_ = node(nt, "ShaderNodeMix", _data_type="RGBA"); pm_.inputs[6].default_value = (0, 0, 0, 1)
        link(nt, tx.outputs["Alpha"], pm_.inputs["Factor"]); link(nt, tx.outputs["Color"], pm_.inputs[7]); link(nt, pm_.outputs[2], em.inputs["Color"])
    else:
        em.inputs["Color"].default_value = (0.9, 0.9, 0.9, 1)
    link(nt, em.outputs[0], out.inputs["Surface"])
    bm = bmesh.new(); bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=0.5)
    o = obj_from_bm(f"panel_{pid}", bm, (m,))
    o.location = loc; o.scale = (wid, hgt, 1); o.rotation_euler = (math.radians(90 - tilt_deg), 0, math.radians(yaw_deg))
    o.visible_camera = bool(arg("--showpanels", False)); o.visible_shadow = False     # --showpanels: layout tests only
    panels[pid] = dict(obj=o, ui=ui, w=wid, h=hgt, em=em, strength=strength)
    return o

def face_yaw(p, cam):
    d = Vector(cam) - Vector(p); return math.degrees(math.atan2(d.y, d.x)) + 90

# ------------------------------------------------------------------ daylight
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
wnt = world.node_tree; bg = wnt.nodes["Background"]
SKY = arg("--sky", "kloofendal_48d_partly_cloudy_puresky")
HDRI = arg("--hdri") or find(f"hdri/{SKY}_4k.hdr", f"ph/hdri/{SKY}/{SKY}_4k.hdr")
ENV_S = float(arg("--envs", 0.55)); ENV_ROT = float(arg("--envrot", 200.0))
if HDRI:
    env = wnt.nodes.new("ShaderNodeTexEnvironment"); env.image = bpy.data.images.load(HDRI)
    emap = wnt.nodes.new("ShaderNodeMapping"); etc = wnt.nodes.new("ShaderNodeTexCoord")
    wnt.links.new(etc.outputs["Generated"], emap.inputs["Vector"]); wnt.links.new(emap.outputs[0], env.inputs["Vector"])
    emap.inputs["Rotation"].default_value = (0, 0, math.radians(ENV_ROT))
    # neutralise: keep the sky's brightness structure, take most of its blue out (no colour cast on the white world)
    hsv = wnt.nodes.new("ShaderNodeHueSaturation"); hsv.inputs["Saturation"].default_value = float(arg("--envsat", 0.25))
    wnt.links.new(env.outputs["Color"], hsv.inputs["Color"]); wnt.links.new(hsv.outputs["Color"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = ENV_S
else:
    bg.inputs["Color"].default_value = (0.8, 0.8, 0.82, 1); bg.inputs["Strength"].default_value = ENV_S
sun = bpy.data.lights.new("sun", "SUN"); sun.energy = float(arg("--sun", 20.0)); sun.color = SUN_C; sun.angle = math.radians(float(arg("--sunangle", 1.2)))
key = bpy.data.objects.new("sun", sun); link_obj(key)
def aim_sun(az_deg, el_deg):
    """az: compass direction the light comes FROM (0 = +X, 90 = +Y), el above the horizon"""
    d = Vector((math.cos(math.radians(az_deg)) * math.cos(math.radians(el_deg)), math.sin(math.radians(az_deg)) * math.cos(math.radians(el_deg)), math.sin(math.radians(el_deg))))
    key.rotation_mode = "QUATERNION"; key.rotation_quaternion = (-d).to_track_quat("-Z", "Y")
SUN_AZ, SUN_EL = float(arg("--sunaz", 132.0)), float(arg("--sunel", 24.0))   # one sun for the whole film: low from the back left, hard-edged window patches across the record
aim_sun(SUN_AZ, SUN_EL)

# ------------------------------------------------------------------ camera
cam_d = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_d); link_obj(cam); scene.camera = cam
cam_d.sensor_width = 36; cam_d.sensor_fit = "HORIZONTAL"; cam_d.clip_start = 0.005; cam_d.clip_end = 5000
cam_d.dof.use_dof = True
def set_cam(loc, tgt, lens, fstop, focus=None, roll=0.0):
    loc, tgt = Vector(loc), Vector(tgt)
    cam.location = loc
    q = (tgt - loc).to_track_quat("-Z", "Y")
    if roll: q = q @ Euler((0, 0, math.radians(roll))).to_quaternion()
    cam.rotation_mode = "QUATERNION"; cam.rotation_quaternion = q
    cam_d.lens = lens; cam_d.dof.aperture_fstop = fstop
    cam_d.dof.focus_distance = (Vector(focus) - loc).length if focus is not None else (tgt - loc).length

# ------------------------------------------------------------------ shots
# Every plate carries margins (HEAD frames before the planned cut in, TAIL after the cut out), so the edit can move
# its cuts onto the music without a re-render; inputs.json plays it from frame HEAD + 1. Camera moves are linear in u
# (0 at the cut in, 1 at the planned cut out) and simply run on into the margins.
HEAD, TAIL = 3, 12
def spin(t, a0):
    platter.rotation_euler = (0, 0, a0 + OMEGA * t)

def set_rings(t, level=1.0, period=0.9, speed=3.2, width=1.0):
    for mat in VINYLS:
        mat.node_tree.nodes["ringW"].outputs[0].default_value = width
        for i in range(6):
            age = (t - i * period) % (6 * period)
            r_ = age * speed if level > 0 else 0.0          # no rings: keep the material constant (no per-frame shader sync)
            a_ = level * max(0.0, 1.0 - age / (6 * period)) ** 1.5 * (1.0 if r_ > 0.05 else 0.0)
            mat.node_tree.nodes[f"ringR{i}"].outputs[0].default_value = r_
            mat.node_tree.nodes[f"ringA{i}"].outputs[0].default_value = 2.5 * a_

def world_on(t, trail=1.0, rings=0.0, tip=1.0, **ring_kw):
    for mat in VINYLS: mat.node_tree.nodes["trail"].outputs[0].default_value = 5.0 * trail
    tip_l.energy = 0.12 * tip
    set_rings(t, rings, **ring_kw)

SHOTS = {}
def shot(name, d, **kw):
    """d: planned on-screen seconds; the plate renders d * 30 + HEAD + TAIL frames"""
    def deco(fn): SHOTS[name] = dict(d=d, n=int(round(d * FPS)) + HEAD + TAIL, pose=fn, **kw); return fn
    return deco

def ride(v, t):
    """a point carried by the record (it turns with it): record frame at t = 0 -> world at t"""
    v = Vector(v); a = OMEGA * t; c, s = math.cos(a), math.sin(a)
    return Vector((c * v.x - s * v.y, s * v.x + c * v.y, v.z))

def aim(loc, p, lens, px, py, it=12):
    """a camera target that puts world point p at pixel (px, py) of a 1920 x 1080 frame (same camera as set_cam)"""
    loc, p = Vector(loc), Vector(p); tgt = p.copy(); d = (p - loc).length; k = 18.0 / lens
    wx = (px - 960) / 960 * k; wy = (540 - py) / 960 * k
    for _ in range(it):
        q = (tgt - loc).to_track_quat("-Z", "Y"); c = q.inverted() @ (p - loc)
        sx, sy = c.x / -c.z, c.y / -c.z
        tgt = tgt + (q @ Vector((1, 0, 0))) * (sx - wx) * d + (q @ Vector((0, 1, 0))) * (sy - wy) * d
    return tgt

def pc(ang, r, h, lift=0.15):
    """centre of a panel h tall standing `lift` above the record at (ang, r)"""
    return rec_pt(ang, r, ZR + lift + h / 2)

def orbit(p, az, dist, dz):
    a = math.radians(az); return Vector(p) + Vector((math.cos(a) * dist, math.sin(a) * dist, dz))

ANIM = []          # (object, data paths) a pose changes besides the camera and lights: keyed every frame
T_ = TIP  # the tip contact point
GT = Vector((-STYLUS.y, STYLUS.x, 0)).normalized() * -1.0   # direction the record surface moves at the stylus (clockwise)
RAD = Vector((STYLUS.x, STYLUS.y, 0)).normalized()          # outward radius at the stylus
EYE = 1.55                                                 # eye height above a floor

@shot("S01", 1.6, groove=True)   # hook: low over the played groove, in front of the cartridge, the mint line runs toward us
def s01(f, t, u):
    spin(t, 0.0); world_on(t, 1.0, 0.0); set_social(0.0, 0.0, 0.0)
    cart = FP.get("cartridge", T_ + Vector((0, 0, 0.6)))
    loc = (T_ + GT * 6.8 + RAD * 1.1 + Vector((0, 0, 0.62))).lerp(T_ + GT * 4.8 + RAD * 0.78 + Vector((0, 0, 0.51)), u)
    set_cam(loc, T_.lerp(cart, 0.45) - GT * 0.6, 50, 2.4, T_ + Vector((0, 0, 0.15)))

# S02: the world. A big "playing" panel on the near edge of the record holds the left third while the camera trucks
# with it (the record carries it); the turntable, bins, corners and the arm pass behind. Wordmark top, captions bottom.
S02_P = pc(240.0, 10.5, 4.0, 0.3)
S02_A, S02_V, S02_T = Vector((-6.0, -16.8, 4.9)), Vector((-0.70, 0.40, -0.12)), Vector((5.5, 0.4, 1.3))   # low tilt: the panel stays upright
@shot("S02", 1.6, panels=[("play", "playing", S02_P, S02_A + S02_V * 0.8, 4.0)])
def s02(f, t, u):
    spin(t, 0.0); world_on(t, 0.6, 0.0); set_social(0.0, 0.0, 0.0)
    set_cam(S02_A + S02_V * t, S02_T + S02_V * t, 20, 11.0)

# S03: Moment Radio. Low over the outer grooves (riding the record), pushing along them toward a radio panel; the
# panel holds the right half, the bright hall on the left takes the big type.
S03_P = pc(222.0, 8.3, 2.6)
@shot("S03", 1.8, panels=[("radio", "radio", S03_P, rec_pt(253.5, 9.1, ZR + 1.7), 2.6)])
def s03(f, t, u):
    spin(t, 0.0); world_on(t, 0.0, 0.0); set_social(0.0, 0.0, 0.0)
    loc = rec_pt(256.0, 9.2, ZR + 1.75).lerp(rec_pt(251.0, 9.05, ZR + 1.65), u)
    tgt = aim(loc, S03_P, 24, 1300, 470)
    set_cam(ride(loc, t), ride(tgt, t), 24, 2.8, ride(S03_P, t))

# S04: the radio picks songs: in a row of bins, one sleeve after another rises out of its bin and lights up
S04_PICKS = [("bin0_1", 5, 0.0), ("bin0_2", 6, 0.28), ("bin0_3", 4, 0.56)]
S04_COVERS = [COLOURFUL[0], COLOURFUL[5], COLOURFUL[9]]
@shot("S04", 2.0)
def s04(f, t, u):
    spin(t, 0.0); world_on(t, 0.0, 0.0); set_social(0.0, 0.0, 0.0)
    for k, (bn, si, u0) in enumerate(S04_PICKS):
        o = bpy.data.objects[f"{bn}_s{si}"]
        if "z0" not in o: o["z0"] = o.location.z; o["rx0"] = o.rotation_euler.x; o["cover"] = float(S04_COVERS[k])
        if not any(a is o for a, _ in ANIM): ANIM.append((o, ("location", "rotation_euler", '["sel"]')))
        e = smoothstep((u - u0) / 0.38)
        o.location.z = o["z0"] + 1.25 * e
        o.rotation_euler.x = o["rx0"] - math.radians(9.0) * e
        o["sel"] = 0.45 * e
    loc = rec_pt(180.0, 13.6, ZR + 2.5).lerp(rec_pt(174.0, 13.3, ZR + 2.4), u)
    tgt = rec_pt(174.0, 6.0, ZR + 2.0).lerp(rec_pt(170.0, 6.0, ZR + 2.0), u)
    set_cam(ride(loc, t), ride(tgt, t), 28, 5.6, ride(rec_pt(173.6, 7.2, ZR + 1.6), t))

@shot("S05", 1.6, ev=0.05)
def s05(f, t, u):   # in the aisle beside a row of bins: sleeves curving away into soft focus ("1.2 亿首")
    spin(t, 0.0); world_on(t, 0.0, 0.0); set_social(0.0, 0.0, 0.0)
    a, b = Vector((-9.9, -7.0, ZR + 1.6)), Vector((-5.2, 3.6, ZR + 1.25))
    set_cam(a.lerp(b, 0.05 * u), b, 32, 2.8, rec_pt(227.2, 6.2, ZR + 1.5))

def closeup(P, az, d0, d1, dz, lens, u, t, px=1300, py=545, fstop=2.8):
    loc = orbit(P, az, d0 + (d1 - d0) * u, dz)
    tgt = aim(loc, P, lens, px, py)
    set_cam(ride(loc, t), ride(tgt, t), lens, fstop, ride(P, t))

# S06 / S09 / S11: interface close-ups. A panel by the bins / a corner holds the right half (captions on the left), the
# camera rides the record and eases in; the world behind is soft.
S06_P = pc(165.0, 10.2, 2.5)
@shot("S06", 1.8, panels=[("radio", "radio", S06_P, orbit(S06_P, 180.0, 7.4, 0.25), 2.5)])
def s06(f, t, u):
    spin(t, 0.0); world_on(t, 0.0, 0.0); set_social(0.0, 0.0, 0.0)
    closeup(S06_P, 180.0, 8.6, 7.9, 0.25, 50, u, t)

@shot("S07", 1.8, groove=True)   # macro: the diamond in the groove
def s07(f, t, u):
    spin(t, 0.0); world_on(t, 1.0, 0.0); set_social(0.0, 0.0, 0.0)
    loc = T_ - RAD * (0.88 - 0.05 * u) + GT * 0.40 + Vector((0, 0, 0.09))
    set_cam(loc, T_ + Vector((0, 0, 0.088)) - GT * 0.07, 85, 5.6, T_ + Vector((0, 0, 0.03)))

# S08: spatial audio, straight down from under the skylight: wide mint wavefronts run out from the stylus over the record
@shot("S08", 1.8)
def s08(f, t, u):
    spin(t, 0.0); world_on(t, 0.8, 1.0, period=0.34, speed=7.5, width=6.0); set_social(0.0, 0.0, 0.0)
    c = Vector((-4.5, -7.0, 0.0)) + Vector((0.5, 0.4, 0.0)) * u     # record arcs over the top right, bright floor bottom left for the type
    loc = c + Vector((0, 0, 15.3 - 0.4 * u)); tgt = c + Vector((0, 1.6, 0))
    set_cam(loc, tgt, 17, 8.0, Vector((0, 0, ZR)), roll=-6.0 + 5.0 * u)

S09_P = pc(75.0, 10.3, 2.5)
@shot("S09", 1.8, panels=[("spatial", "spatial", S09_P, orbit(S09_P, 57.0, 7.4, 0.25), 2.5)])
def s09(f, t, u):
    spin(t, 0.0); world_on(t, 0.0, 0.6, period=0.6, speed=4.0, width=2.0); set_social(0.0, 0.0, 0.0)
    closeup(S09_P, 57.0, 8.6, 7.9, 0.25, 50, u, t)

@shot("S10", 1.8)
def s10(f, t, u):   # listen together: from the plaza, across the record; the corners light up, threads arc between
    spin(t, 0.0); world_on(t, 0.3, 0.0); set_social(min(1.0, 0.25 + u * 1.2), min(1.0, max(0.0, u * 1.4 - 0.05)), 1.0)
    loc = Vector((6.6, -13.4, ZR + 5.2)).lerp(Vector((5.4, -13.6, ZR + 5.0)), u)
    set_cam(loc, Vector((-1.2, 1.2, ZR + 0.4)), 24, 9.0)

S11_P = pc(132.0, 10.3, 2.5)
@shot("S11", 1.8, panels=[("room", "room", S11_P, orbit(S11_P, 152.0, 7.4, 0.25), 2.5)])
def s11(f, t, u):
    spin(t, 0.0); world_on(t, 0.0, 0.0); set_social(1.0, 1.0, 0.8)
    closeup(S11_P, 152.0, 8.6, 7.9, 0.25, 50, u, t)

# S12: low in a listening corner (riding the record): the lamp and the chair in front, the mint threads leave the lamp
# and arc away over the record to the other corners. The big number sits right, over the bright hall.
@shot("S12", 1.6)
def s12(f, t, u):
    spin(t, 0.0); world_on(t, 0.0, 0.0); set_social(1.0, 1.0, 1.0)
    c3 = islands[3]["centre"]; out = Vector((c3.x, c3.y, 0)).normalized(); side = Vector((-out.y, out.x, 0))
    loc = (c3 + out * 2.6 - side * 1.5 + Vector((0, 0, 0.75))).lerp(c3 + out * 2.2 - side * 1.3 + Vector((0, 0, 0.85)), u)
    tgt = c3 - out * 6.0 + side * 3.5 + Vector((0, 0, 3.4))
    set_cam(ride(loc, t), ride(tgt, t), 22, 4.0, ride(c3 + Vector((0, 0, 1.2)), t))

# S13: climax. Five panels stand in a slightly bowed line behind the label, floating above the bins, facing the end of
# the move; the camera rises and pulls back over the plinth as everything turns.
S13_A, S13_B = Vector((-8.0, -12.5, 3.6)), Vector((-10.5, -14.0, 9.5))
S13_TA, S13_TB = Vector((2.0, 0.0, 2.0)), Vector((2.2, 1.5, 3.0))
def climax_panels():
    items = [("c_room", "room", 7.2), ("c_spatial", "spatial", 7.2), ("c_web", "web", 6.0), ("c_radio", "radio", 7.2), ("c_play", "playing", 7.2)]
    az = math.atan2(S13_B.y, S13_B.x); perp = az - math.pi / 2; bk = az + math.pi
    widths = [h * (PANEL_SIZES[ui][0] / PANEL_SIZES[ui][1]) for _, ui, h in items]
    gap, back, bow, lift, pre = 0.6, 3.5, 1.0, 3.2, math.radians(8.0)
    total = sum(widths) + gap * (len(items) - 1); s = total / 2; ps = []
    for (pid, ui, h), w in zip(items, widths):
        c = s - w / 2; s -= w + gap
        bb = back - bow * (c / (total / 2)) ** 2
        x = c * math.cos(perp) + bb * math.cos(bk); y = c * math.sin(perp) + bb * math.sin(bk)
        x, y = x * math.cos(pre) - y * math.sin(pre), x * math.sin(pre) + y * math.cos(pre)     # square to the camera mid-shot
        ps.append((pid, ui, Vector((x, y, ZR + lift + h / 2)), S13_B, h))
    return ps

@shot("S13", 3.6, panels=climax_panels())
def s13(f, t, u):
    spin(t, 0.0); world_on(t, 1.0, 0.5); set_social(1.0, 1.0, 0.6)
    e = ease_io(min(1.0, max(0.0, u))) * 0.85 + u * 0.15
    set_cam(S13_A.lerp(S13_B, e), S13_TA.lerp(S13_TB, e), 20, 11.0)

@shot("S14", 2.0)
def s14(f, t, u):   # push onto the label
    spin(t, math.radians(40)); world_on(t, 0.6, 0.0); set_social(0.0, 0.0, 0.0)
    loc = Vector((-9.0, -12.0, 9.0)).lerp(Vector((-3.6, -5.0, 4.8)), u)
    set_cam(loc, Vector((0.0, 0.0, ZR)), 40, 5.6, Vector((0.0, 0.0, ZR)))

# ------------------------------------------------------------------ render setup
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
# --device: METAL on a Mac, OPTIX or CUDA on NVIDIA, HIP on AMD, ONEAPI on Intel, CPU anywhere (default: METAL on macOS, else OPTIX)
DEVICE = str(arg("--device", "METAL" if sys.platform == "darwin" else "OPTIX")).upper()
cy = scene.cycles
if DEVICE == "CPU":
    cy.device = "CPU"
else:
    try: prefs.compute_device_type = DEVICE; prefs.get_devices()
    except Exception as e: print("cycles device", DEVICE, "not available:", e)
    for d in prefs.devices: d.use = d.type == DEVICE
    cy.device = "GPU" if any(d.use for d in prefs.devices) else "CPU"
    print("cycles device:", DEVICE, [d.name for d in prefs.devices if d.use] or "none found, falling back to CPU")
cy.samples = SAMPLES; cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02
cy.use_denoising = True
cy.max_bounces = 10; cy.diffuse_bounces = 5; cy.glossy_bounces = 4; cy.transmission_bounces = 8; cy.transparent_max_bounces = 8
cy.sample_clamp_indirect = 10.0; cy.blur_glossy = 0.4
scene.render.film_transparent = False
scene.render.use_persistent_data = True          # keep the BVH between frames of a sequence
try:
    scene.view_settings.view_transform = "AgX"; scene.view_settings.look = arg("--look", "AgX - Medium High Contrast")
except Exception as e:
    print("look", e)
scene.render.image_settings.file_format = "JPEG"; scene.render.image_settings.quality = int(arg("--jpeg", 92))

# aerial haze from the mist pass, toward the sky's horizon brightness (geometry only; the sky keeps itself)
vl = scene.view_layers[0]; vl.use_pass_mist = True; vl.use_pass_z = True
world.mist_settings.start = 60; world.mist_settings.depth = 700; world.mist_settings.falloff = "QUADRATIC"
HAZE = (0.78, 0.785, 0.79)
try:
    ng = bpy.data.node_groups.new("comp", "CompositorNodeTree")
    rl = ng.nodes.new("CompositorNodeRLayers")
    mix = ng.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"
    ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    go = ng.nodes.new("NodeGroupOutput")
    mul = ng.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 0.85
    ng.links.new(rl.outputs["Mist"], mul.inputs[0])
    notsky = ng.nodes.new("ShaderNodeMath"); notsky.operation = "LESS_THAN"; notsky.inputs[1].default_value = 4000.0
    ng.links.new(rl.outputs["Depth"], notsky.inputs[0])
    fogf = ng.nodes.new("ShaderNodeMath"); fogf.operation = "MULTIPLY"
    ng.links.new(mul.outputs[0], fogf.inputs[0]); ng.links.new(notsky.outputs[0], fogf.inputs[1])
    ng.links.new(fogf.outputs[0], mix.inputs["Factor"])
    ng.links.new(rl.outputs["Image"], mix.inputs[6]); mix.inputs[7].default_value = (*HAZE, 1)
    ng.links.new(mix.outputs[2], go.inputs[0])
    scene.compositing_node_group = ng
except Exception as e:
    print("compositor haze skipped:", e)

# ------------------------------------------------------------------ run
S = SHOTS[SHOT]
if S.get("groove"):
    a_s = math.atan2(STYLUS.y, STYLUS.x)
    # a band of real grooves over the arc the shot can see (the record turns slowly; 40 deg covers a 3 s shot)
    groove_band(R_STY - 0.30, R_STY + 0.30, a0=a_s - math.radians(30), span=math.radians(50), steps=3200)
for (pid, ui, loc, campos, hgt) in S.get("panels", []):
    panel(pid, ui, Vector(loc), face_yaw(loc, campos), hgt)
bpy.context.view_layer.layer_collection.children["assets"].exclude = True

scene.view_settings.exposure = float(arg("--ev", S.get("ev", -0.2)))
n = S["n"]
if STILL: f0 = f1 = int(STILL)
elif FRAMES: f0, f1 = (int(v) for v in FRAMES.split("-"))
else: f0, f1 = 1, n
scene.frame_start, scene.frame_end = f0, f1
scene.render.use_motion_blur = bool(arg("--mblur", False)) and not STILL; scene.render.motion_blur_shutter = 0.5

# Animation: sample the pose for every frame first, then key only the channels that actually change in this shot.
# (Keying constant material values every frame made Cycles re-sync shaders and images each frame: ~10 s per frame.)
def _get(owner, path):
    if path.startswith('["'): return float(owner[path[2:-2]])
    v = getattr(owner, path)
    try: return tuple(v)
    except TypeError: return v
def _set(owner, path, v):
    if path.startswith('["'): owner[path[2:-2]] = v
    else: setattr(owner, path, v)
def _same(a, b):
    if isinstance(a, tuple): return all(abs(x - y) < 1e-7 for x, y in zip(a, b))
    return abs(a - b) < 1e-7

FR = list(range(f0 - 1, f1 + 2))
def _tu(fr): t = (fr - 1 - HEAD) / FPS; return t, t / S["d"]          # t = 0 at the planned cut in
S["pose"](FR[0], *_tu(FR[0]))                                        # first call registers ANIM objects
CH = [(cam, "location"), (cam, "rotation_quaternion"), (cam_d, "lens"), (cam_d.dof, "focus_distance"), (cam_d.dof, "aperture_fstop"),
      (platter, "rotation_euler"), (tip_l, "energy"), (opal_p.inputs["Emission Strength"], "default_value"),
      (thread_em.inputs["Strength"], "default_value")]
for mat in VINYLS:
    for nm in ["trail", "ringW"] + [f"ringR{i}" for i in range(6)] + [f"ringA{i}" for i in range(6)]:
        CH.append((mat.node_tree.nodes[nm].outputs[0], "default_value"))
CH += [(isl["light"], "energy") for isl in islands] + [(th["cu"], "bevel_factor_end") for th in threads]
CH += [(o, pth) for o, paths in ANIM for pth in paths]
rows = {}
for fr in FR:
    S["pose"](fr, *_tu(fr)); rows[fr] = [_get(o, pth) for o, pth in CH]
keyed = 0
for j, (o, pth) in enumerate(CH):
    vals = [rows[fr][j] for fr in FR]
    if all(_same(v, vals[0]) for v in vals):
        _set(o, pth, vals[0])
    else:
        keyed += 1
        for fr, v in zip(FR, vals): _set(o, pth, v); o.keyframe_insert(pth, frame=fr)
print("animated channels:", keyed, "of", len(CH))
# panels were placed for the record at t = 0: parent them with the platter's t = 0 matrix, so any frame range or still
# shows them where a full render does
S["pose"](1 + HEAD, 0.0, 0.0); M0 = platter.matrix_basis.copy()
for j, (o, pth) in enumerate(CH): _set(o, pth, rows[f0][j])          # back to this range (constant channels have no keys)
for P in panels.values():
    o = P["obj"]; o.parent = platter; o.matrix_parent_inverse = M0.inverted()
scene.frame_set(f0)

if EXPORT:
    scene.frame_set(f0)
    kd = key.matrix_world.to_quaternion() @ Vector((0, 0, 1))
    data = dict(shot=SHOT, fps=FPS, w=W, h=H, sensor=cam_d.sensor_width, f0=f0, f1=f1, keydir=[kd.x, kd.y, kd.z], look="day", frames=[])
    for fr in range(f0, f1 + 1):
        scene.frame_set(fr)
        mw = cam.matrix_world
        fr_d = dict(f=fr, cam=[x for col in mw.transposed() for x in col], lens=cam_d.lens, fstop=cam_d.dof.aperture_fstop,
                    focus=cam_d.dof.focus_distance, panels={})
        for pid, P in panels.items():
            o = P["obj"]; m4 = o.matrix_world
            loc, rot, sca = m4.decompose()
            mm = Matrix.LocRotScale(loc, rot, Vector((1, 1, 1)))
            fr_d["panels"][pid] = dict(ui=P["ui"], m=[x for col in mm.transposed() for x in col], w=P["w"], h=P["h"])
        data["frames"].append(fr_d)
    with open(EXPORT, "w") as fh: json.dump(data, fh)
    print("exported", EXPORT, len(data["frames"]), "frames")

if not NOREN:
    os.makedirs(OUT, exist_ok=True)
    scene.render.filepath = os.path.join(OUT, "####")
    if STILL:
        scene.frame_set(int(STILL)); scene.render.filepath = os.path.join(OUT, f"{int(STILL):04d}")
        bpy.ops.render.render(write_still=True)
    else:
        # --resume: keep the frames already on disk and render only the missing ones (after a crash or a GPU out-of-memory)
        scene.render.use_overwrite = not bool(arg("--resume", False)); scene.render.use_placeholder = False
        bpy.ops.render.render(animation=True)
