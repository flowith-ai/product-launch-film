#!/usr/bin/env python3
"""Download the CC0 assets of the Tonnari hall world (hall.py) into examples/tonnari/blender/assets/.
   python3 -I tools/fetch_assets.py              everything: 10 models, 6 textures, the sky, 2 trees (~270 MB)
   python3 -I tools/fetch_assets.py --no-trees   without the two courtyard trees (~140 MB less)
Poly Haven (https://polyhaven.com, CC0) and ambientCG (https://ambientcg.com, CC0). Authors: LICENSES.md.
Only needed to render the 3D plates yourself. Without the trees hall.py still runs; the windows show an empty courtyard."""
import io, json, os, sys, urllib.request, zipfile
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "examples", "tonnari", "blender", "assets"))
UA = {"User-Agent": "product-launch-film-assets"}
TREES = [("tree_small_02", "1k"), ("island_tree_02", "1k")]
MODELS = [(m, "2k") for m in ("ceramic_vase_01", "ceramic_vase_02", "ceramic_vase_04", "coffee_table_round_01", "mid_century_lounge_chair",
                              "modern_arm_chair_01", "modern_coffee_table_01", "potted_plant_02", "potted_plant_04", "side_table_01")]
TEXTURES = ["Cardboard002", "Carpet016", "Paper001", "Plaster003", "Travertine009", "Wood095"]
SKY = ("kloofendal_48d_partly_cloudy_puresky", "4k")

def get(url):
    return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180).read()

def inside(base, rel):
    p = os.path.normpath(os.path.join(base, rel))
    if os.path.commonpath([p, base]) != base: raise SystemExit(f"refusing path outside {base}: {rel}")
    return p

def model(aid, res):
    d = os.path.join(OUT, "models", aid); os.makedirs(d, exist_ok=True)
    g = json.loads(get(f"https://api.polyhaven.com/files/{aid}"))["gltf"][res]["gltf"]
    open(inside(d, os.path.basename(g["url"])), "wb").write(get(g["url"]))
    for rel, inc in g.get("include", {}).items():
        p = inside(d, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
        if not os.path.exists(p): open(p, "wb").write(get(inc["url"]))
    info = json.loads(get(f"https://api.polyhaven.com/info/{aid}"))
    json.dump({"id": aid, "name": info.get("name"), "authors": info.get("authors"), "license": "CC0 1.0",
               "url": f"https://polyhaven.com/a/{aid}"}, open(os.path.join(d, "meta.json"), "w"), indent=1)
    print("model", aid, res, "ok")

def texture(tid):
    d = os.path.join(OUT, "textures", tid); os.makedirs(d, exist_ok=True)
    z = zipfile.ZipFile(io.BytesIO(get(f"https://ambientcg.com/get?file={tid}_2K-JPG.zip")))
    for n in z.namelist():
        if any(n.endswith(f"_2K-JPG_{k}.jpg") for k in ("Color", "Roughness", "NormalGL")):
            open(inside(d, os.path.basename(n)), "wb").write(z.read(n))
    print("texture", tid, "ok")

def sky(sid, res):
    d = os.path.join(OUT, "hdri"); os.makedirs(d, exist_ok=True)
    f = json.loads(get(f"https://api.polyhaven.com/files/{sid}"))["hdri"][res]["hdr"]
    open(inside(d, os.path.basename(f["url"])), "wb").write(get(f["url"]))
    print("sky", sid, res, "ok")

if __name__ == "__main__":
    for aid, res in MODELS: model(aid, res)
    for tid in TEXTURES: texture(tid)
    sky(*SKY)
    if "--no-trees" not in sys.argv:
        for aid, res in TREES: model(aid, res)
