# "City billboard" style plate (original, Blender + Cycles): a rain-wet street at night, neutral white street lamps, lit
# facades, and a giant billboard at the end of the street. The billboard screen is exported like an app panel
# (camera + screen transform per frame, --export), so the kit draws the live UI / the film on it with the same camera;
# here the screen is an emitter with a proxy image so its light falls on the wet street.
#   blender -b --factory-startup -P billboard.py -- [--still N | --frames a-b] --res 1920x1080 --samples 48 --out DIR
#       [--proxy screen.png] [--export cam.json]
import bpy, bmesh, math, sys, os, json, random
from mathutils import Vector, Matrix

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
def arg(name, default=None):
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv) and not argv[i + 1].startswith("--"): return argv[i + 1]
        return True
    return default
HERE = os.path.dirname(os.path.abspath(__file__))
RES = arg("--res", "1920x1080"); SAMPLES = int(arg("--samples", 48)); OUT = arg("--out", "/tmp/billboard")
STILL = arg("--still"); FRAMES = arg("--frames"); PROXY = arg("--proxy"); EXPORT = arg("--export")
N = 90; FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene; scene.render.fps = FPS
W, H = (int(v) for v in RES.split("x")); scene.render.resolution_x, scene.render.resolution_y = W, H
random.seed(5)

def mat(name, **kw):
    m = bpy.data.materials.new(name); m.use_nodes = True; p = m.node_tree.nodes["Principled BSDF"]
    keys = {"color": "Base Color", "rough": "Roughness", "metal": "Metallic", "emit": "Emission Color", "emit_s": "Emission Strength", "coat": "Coat Weight", "spec": "Specular IOR Level"}
    for k, v in kw.items():
        key = keys[k]
        if key in ("Base Color", "Emission Color") and len(v) == 3: v = (*v, 1)
        p.inputs[key].default_value = v
    return m, m.node_tree, p
def ln(nt, a, b): nt.links.new(a, b)
def box(name, m, loc, size):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.active_object; o.name = name
    o.scale = size; o.data.materials.append(m); return o

# wet asphalt: dark, puddles (low roughness) from noise, fine grain bump
asph, nt, p = mat("asphalt", color=(0.012, 0.012, 0.013), rough=0.5, spec=0.6)
tc = nt.nodes.new("ShaderNodeTexCoord"); nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.35; nz.inputs["Detail"].default_value = 6
ln(nt, tc.outputs["Object"], nz.inputs["Vector"])
rp = nt.nodes.new("ShaderNodeValToRGB"); rp.color_ramp.elements[0].position = 0.48; rp.color_ramp.elements[1].position = 0.56
rp.color_ramp.elements[0].color = (0.04, 0.04, 0.04, 1); rp.color_ramp.elements[1].color = (0.55, 0.55, 0.55, 1)
ln(nt, nz.outputs["Fac"], rp.inputs["Fac"]); ln(nt, rp.outputs["Color"], p.inputs["Roughness"])
gr = nt.nodes.new("ShaderNodeTexNoise"); gr.inputs["Scale"].default_value = 220; bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.12
ln(nt, tc.outputs["Object"], gr.inputs["Vector"]); ln(nt, gr.outputs["Fac"], bp.inputs["Height"]); ln(nt, bp.outputs["Normal"], p.inputs["Normal"])
concrete, _, _ = mat("concrete", color=(0.05, 0.05, 0.055), rough=0.8)
metal, _, _ = mat("metal", color=(0.35, 0.35, 0.37), metal=1.0, rough=0.35)

# facades: window grid (brick texture as a mask), each building its own warm/cool mix and lit fraction
def facade_mat(name, seed):
    m, nt, p = mat(name, color=(0.008, 0.009, 0.011), rough=0.22, spec=0.7)
    geo = nt.nodes.new("ShaderNodeNewGeometry"); sp = nt.nodes.new("ShaderNodeSeparateXYZ"); ln(nt, geo.outputs["Position"], sp.inputs[0])
    sx = nt.nodes.new("ShaderNodeMath"); sx.operation = "ADD"; ln(nt, sp.outputs["X"], sx.inputs[0]); ln(nt, sp.outputs["Y"], sx.inputs[1])
    fc = nt.nodes.new("ShaderNodeCombineXYZ"); ln(nt, sx.outputs[0], fc.inputs["X"]); ln(nt, sp.outputs["Z"], fc.inputs["Y"])
    br = nt.nodes.new("ShaderNodeTexBrick")
    br.inputs["Scale"].default_value = 1.0; br.inputs["Mortar Size"].default_value = 0.75; br.offset = 0.0   # small windows, wide piers
    br.inputs["Brick Width"].default_value = 1.8; br.inputs["Row Height"].default_value = 3.2
    br.inputs["Color1"].default_value = (1.0, 0.95, 0.88, 1); br.inputs["Color2"].default_value = (0.86, 0.89, 0.94, 1)   # neutral whites only; br.inputs["Mortar"].default_value = (0, 0, 0, 1)
    ln(nt, fc.outputs[0], br.inputs["Vector"])
    tc = fc
    # random dark windows
    vn = nt.nodes.new("ShaderNodeTexWhiteNoise"); vn.noise_dimensions = "3D"
    fl = nt.nodes.new("ShaderNodeVectorMath"); fl.operation = "SNAP"; fl.inputs[1].default_value = (1.8, 3.2, 1.0)
    ln(nt, tc.outputs[0], fl.inputs[0]); ln(nt, fl.outputs[0], vn.inputs["Vector"])
    off = nt.nodes.new("ShaderNodeVectorMath"); off.operation = "ADD"; off.inputs[1].default_value = (seed * 17.0, seed * 3.0, 0)
    nt.links.remove(vn.inputs["Vector"].links[0]); ln(nt, fl.outputs[0], off.inputs[0]); ln(nt, off.outputs[0], vn.inputs["Vector"])
    th = nt.nodes.new("ShaderNodeMath"); th.operation = "GREATER_THAN"; th.inputs[1].default_value = 0.76 + 0.12 * random.random()
    ln(nt, vn.outputs["Value"], th.inputs[0])
    mul = nt.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; ln(nt, br.outputs["Fac"], mul.inputs[0]); mul.inputs[1].default_value = -1
    add = nt.nodes.new("ShaderNodeMath"); add.operation = "ADD"; ln(nt, mul.outputs[0], add.inputs[0]); add.inputs[1].default_value = 1
    win = nt.nodes.new("ShaderNodeMath"); win.operation = "MULTIPLY"; ln(nt, add.outputs[0], win.inputs[0]); ln(nt, th.outputs[0], win.inputs[1])
    st = nt.nodes.new("ShaderNodeMath"); st.operation = "MULTIPLY"; ln(nt, win.outputs[0], st.inputs[0]); st.inputs[1].default_value = 0.18 + 0.22 * random.random()
    ln(nt, br.outputs["Color"], p.inputs["Emission Color"]); ln(nt, st.outputs[0], p.inputs["Emission Strength"])
    return m

# street along +Y; buildings on both sides; the billboard building closes the street
road = box("road", asph, (0, 60, -0.05), (16, 220, 0.1))
for side in (-1, 1):
    box(f"walk{side}", concrete, (side * 11, 60, 0.08), (6, 220, 0.16))
    y = -10
    while y < 150:
        w = random.uniform(10, 22); h = random.uniform(18, 70); d = random.uniform(14, 24)
        m = facade_mat(f"fac{side}_{int(y)}", random.random() * 10)
        b = box(f"bld{side}_{int(y)}", m, (side * (14 + d / 2), y + w / 2, h / 2), (d, w - 0.6, h))
        y += w
end = box("end_bld", facade_mat("fac_end", 3.3), (0, 168, 45), (60, 20, 90))
# billboard: a framed screen on the end building, facing down the street
BB_W, BB_H = 44.0, 44.0 * 9 / 16
BB_C = Vector((0, 157.6, 31.0))
frame = box("bb_frame", metal, BB_C + Vector((0, 0.4, 0)), (BB_W + 1.2, 0.6, BB_H + 1.2))
scr_m = bpy.data.materials.new("bb_screen"); scr_m.use_nodes = True; snt = scr_m.node_tree; snt.nodes.clear()
so = snt.nodes.new("ShaderNodeOutputMaterial"); se = snt.nodes.new("ShaderNodeEmission"); se.inputs["Strength"].default_value = 5.0
if PROXY and os.path.exists(PROXY):
    tx = snt.nodes.new("ShaderNodeTexImage"); tx.image = bpy.data.images.load(PROXY); snt.links.new(tx.outputs["Color"], se.inputs["Color"])
    # the plane is turned 180 deg to face down the street, so its U runs right-to-left as seen from the street: flip it
    uvn = snt.nodes.new("ShaderNodeTexCoord"); mpn = snt.nodes.new("ShaderNodeMapping"); mpn.inputs["Location"].default_value = (1, 0, 0); mpn.inputs["Scale"].default_value = (-1, 1, 1)
    snt.links.new(uvn.outputs["UV"], mpn.inputs["Vector"]); snt.links.new(mpn.outputs[0], tx.inputs["Vector"])
else: se.inputs["Color"].default_value = (0.2, 0.25, 0.9, 1)
snt.links.new(se.outputs[0], so.inputs["Surface"])
bpy.ops.mesh.primitive_plane_add(size=1, location=BB_C); scr = bpy.context.active_object; scr.name = "bb_screen"
scr.scale = (BB_W, BB_H, 1); scr.rotation_euler = (math.radians(90), 0, math.radians(180))   # +Z faces -Y (down the street)
scr.data.materials.append(scr_m); scr.visible_camera = bool(arg("--showscreen", False))   # normally three.js draws the screen
# neutral white street lamps along both walks (no sodium amber: one accent colour only)
for side in (-1, 1):
    for k in range(9):
        y = k * 17 + 4
        box(f"pole{side}{k}", metal, (side * 9.2, y, 4.0), (0.18, 0.18, 8.0))
        lp = bpy.data.lights.new(f"lamp{side}{k}", "POINT"); lp.energy = 420; lp.color = (1.0, 0.95, 0.88); lp.shadow_soft_size = 0.4
        lo = bpy.data.objects.new(f"lamp{side}{k}", lp); scene.collection.objects.link(lo); lo.location = (side * 8.4, y, 7.8)
        gm, _, _ = mat(f"bulb{side}{k}", emit=(1.0, 0.96, 0.9), emit_s=40.0, color=(0, 0, 0))
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.22, location=(side * 8.4, y, 7.8)); bpy.context.active_object.data.materials.append(gm)
# world: neutral night, a little haze
world = bpy.data.worlds.new("w"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.004, 0.004, 0.005, 1)
vl = scene.view_layers[0]; vl.use_pass_mist = True; world.mist_settings.start = 6; world.mist_settings.depth = 160
try:
    ng = bpy.data.node_groups.new("comp", "CompositorNodeTree"); rl = ng.nodes.new("CompositorNodeRLayers")
    mix = ng.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; ng.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    go = ng.nodes.new("NodeGroupOutput"); mul = ng.nodes.new("ShaderNodeMath"); mul.operation = "MULTIPLY"; mul.inputs[1].default_value = 0.7
    ng.links.new(rl.outputs["Mist"], mul.inputs[0]); ng.links.new(mul.outputs[0], mix.inputs["Factor"])
    ng.links.new(rl.outputs["Image"], mix.inputs[6]); mix.inputs[7].default_value = (0.030, 0.030, 0.032, 1)
    ng.links.new(mix.outputs[2], go.inputs[0]); scene.compositing_node_group = ng
except Exception as e: print("fog skipped", e)

# camera: low on the wet street, a slow push that ends flying into the billboard
cam_d = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cam_d); scene.collection.objects.link(cam); scene.camera = cam
cam_d.sensor_width = 36; cam_d.dof.use_dof = True; cam_d.dof.aperture_fstop = 4.0
def ease(x): x = max(0, min(1, x)); return x * x * x * (x * (x * 6 - 15) + 10)
def pose(fr):
    u = (fr - 1) / (N - 1); e = ease(u)
    loc = Vector((1.5, -6, 1.2)).lerp(Vector((0, 150.5, 29.6)), e ** 2.2)
    tgt = Vector((0, 60, 14)).lerp(BB_C, min(1, e * 1.6))
    cam.location = loc; cam.rotation_mode = "QUATERNION"; cam.rotation_quaternion = (tgt - loc).to_track_quat("-Z", "Y")
    cam_d.lens = 22 + 6 * e; cam_d.dof.focus_distance = (BB_C - loc).length
f0, f1 = (int(STILL), int(STILL)) if STILL else ((int(v) for v in FRAMES.split("-")) if FRAMES else (1, N))
for fr in range(f0 - 1, f1 + 2):
    pose(fr); cam.keyframe_insert("location", frame=fr); cam.keyframe_insert("rotation_quaternion", frame=fr); cam_d.keyframe_insert("lens", frame=fr); cam_d.dof.keyframe_insert("focus_distance", frame=fr)

scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences; prefs.compute_device_type = "METAL"; prefs.get_devices()
for d in prefs.devices: d.use = d.type == "METAL"
cy = scene.cycles; cy.device = "GPU"; cy.samples = SAMPLES; cy.use_denoising = True; cy.sample_clamp_indirect = 6
scene.render.use_motion_blur = True; scene.render.motion_blur_shutter = 0.5
scene.view_settings.view_transform = "AgX"; scene.view_settings.look = "AgX - Medium High Contrast"; scene.view_settings.exposure = 0.3
scene.render.image_settings.file_format = "JPEG"; scene.render.image_settings.quality = 94

if EXPORT:
    data = dict(shot="BB", fps=FPS, w=W, h=H, sensor=36, keydir=[0.0, -0.8, 0.6], frames=[])
    for fr in range(f0, f1 + 1):
        scene.frame_set(fr); mw = cam.matrix_world
        loc, rot, sca = scr.matrix_world.decompose()
        mm = Matrix.LocRotScale(loc, rot, Vector((1, 1, 1)))
        data["frames"].append(dict(f=fr, cam=[x for col in mw.transposed() for x in col], lens=cam_d.lens, fstop=cam_d.dof.aperture_fstop, focus=cam_d.dof.focus_distance,
                                   panels={"bb": dict(ui="web", m=[x for col in mm.transposed() for x in col], w=BB_W, h=BB_H)}))
    json.dump(data, open(EXPORT, "w")); print("exported", EXPORT)
os.makedirs(OUT, exist_ok=True)
if STILL:
    scene.frame_set(int(STILL)); scene.render.filepath = os.path.join(OUT, f"{int(STILL):04d}"); bpy.ops.render.render(write_still=True)
else:
    scene.frame_start, scene.frame_end = f0, f1; scene.render.filepath = os.path.join(OUT, "####"); bpy.ops.render.render(animation=True)
