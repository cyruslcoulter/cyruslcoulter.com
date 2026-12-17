#!/bin/sh
# Meshopt-compress the Blender exports (EXT_meshopt_compression + KHR_mesh_quantization).
# Node names and materials are kept because the web app binds behaviour to them.
set -e
cd "$(dirname "$0")/../assets/models"
for f in raw/*.glb; do
    npx --yes gltfpack@1.3.0 -i "$f" -o "$(basename "$f")" -cc -kn -km -kv -vtf -vp 16
done
