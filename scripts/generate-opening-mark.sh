#!/usr/bin/env bash
# Extract the mark from the supplied horizontal logo. Requires ImageMagick 7.
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p src/assets
magick assests/logo/logo-horizontal.png -crop 595x750+150+650 +repage \
  -alpha on -fuzz 12% -fill none -draw 'color 0,0 floodfill' \
  -trim +repage -strip src/assets/opening-mark.png
