#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")/.."
if env | grep -Eq '^VITE_(AUTH_|FHIR_READ_SCOPE|DICOM_(READ|WRITE)_SCOPE)' || grep -qsE '^[[:space:]]*(export[[:space:]]+)?VITE_(AUTH_|FHIR_READ_SCOPE|DICOM_(READ|WRITE)_SCOPE)' .env .env.local .env.production .env.production.local; then
  echo "Use a clean checkout without identity-provider configuration." >&2
  exit 1
fi
out=${1:-dist-public}
if [[ -e "$out" || -L "$out" ]]; then
  echo "Choose a new output directory to avoid mixing build artifacts." >&2
  exit 1
fi
export VITE_PUBLIC_DEMO=true VITE_DATA_SOURCE=sample
npm run build -- --base=/openhealth-web/ --outDir "$out"
touch "$out/.nojekyll"
