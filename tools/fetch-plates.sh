#!/bin/bash
# npm run plates: download what git does not carry, from the GitHub release, and unpack it in place.
#   plates-v1.zip  the 3D plates: S01–S14 as JPEG frames (1920×1080, 30 fps), ~270 MB → kit/media/world/Sxx/
#   media-v1.zip   Noto Sans SC / Noto Serif SC (OFL), the 64 sample covers and their atlas, the screen proxies the
#                  Blender world uses, the record label, the sample site's screenshots, ~100 MB
# PLATES_BASE overrides the download location (a fork's release, or file:///path/to/dir for local zips).
# Already-downloaded zips in out/dl are reused; --clean deletes them after unpacking.
set -euo pipefail
cd "$(dirname "$0")/.."
BASE=${PLATES_BASE:-https://github.com/flowith-ai/product-launch-film/releases/download/v1}
mkdir -p out/dl
for z in media-v1.zip plates-v1.zip; do
  if [ ! -s "out/dl/$z" ]; then
    echo "download $z"
    curl -L --fail --progress-bar -o "out/dl/$z.part" "$BASE/$z"
    mv "out/dl/$z.part" "out/dl/$z"
  fi
  echo "unpack $z"
  unzip -q -o "out/dl/$z" -d .
done
[ "${1:-}" = "--clean" ] && rm -rf out/dl
n=$(find kit/media/world -name '*.jpg' | wc -l | tr -d ' ')
echo "plates: $n frames in kit/media/world; fonts and covers in place"
