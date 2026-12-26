#!/usr/bin/env bash
# Prepare optional, private local model inputs. This folder is not a Vite public directory.
set -eu
cd "$(dirname "$0")/.."
src=${OPENHEALTH_MODEL_DIR:?Set OPENHEALTH_MODEL_DIR to the directory with your local model archives}
mkdir -p local-models
for model in lungmask_r231 livermask_parenchyma; do
  7z x -aos -o"local-models" "$src/$model.zip" "$model.onnx" >/dev/null
  test -s "local-models/$model.onnx"
done
cp -n "$src/dol_detector.onnx" local-models/ || test -s local-models/dol_detector.onnx
