#!/bin/bash
# npm run assets: download the CC0 models, textures and sky the Blender world needs (only to render plates yourself).
cd "$(dirname "$0")/.." && python3 -I tools/fetch_assets.py "$@"
