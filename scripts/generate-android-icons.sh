#!/usr/bin/env bash
# Regenerate Android launcher resources from the supplied artwork. Requires ImageMagick 7.
set -euo pipefail
cd "$(dirname "$0")/.."
source_dir=assests/logo
resources=android/app/src/main/res
temporary_dir=$(mktemp -d)
trap 'rm -rf "$temporary_dir"' EXIT
mkdir -p "$resources/drawable-nodpi"

# Remove the connected white background while retaining the white tick and page details.
magick "$source_dir/icon-foreground.png" -alpha on -fuzz 8% -fill none \
  -draw 'color 0,0 floodfill' -trim +repage -resize 198x198 \
  -gravity center -background none -extent 432x432 -roll -15+0 \
  "$resources/drawable-nodpi/ic_launcher_foreground.png"

# Convert dark ink to opacity so Android can tint the monochrome artwork.
magick "$source_dir/icon-mono.png" -alpha off -colorspace gray -negate -level 5%,95% \
  -trim +repage -resize 198x198 -gravity center -background black -extent 432x432 -roll -15+0 \
  "$temporary_dir/mono-mask.png"
magick "$temporary_dir/mono-mask.png" -colorspace sRGB -alpha copy -channel RGB -evaluate set 100% +channel \
  "$resources/drawable-nodpi/ic_launcher_monochrome.png"

# Reframe the supplied full icon for legacy launchers, using the same alignment.
# Crop away the corner decoration and remove the original background.
magick "$source_dir/icon-full.png" -crop 1505x1550+180+240 +repage \
  -alpha on -fuzz 28% -transparent '#B45309' -trim +repage -resize 198x198 \
  -gravity center -background '#B45309' -extent 288x288 -roll -15+0 \
  "$temporary_dir/full-icon.png"
for density_size in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  density=${density_size%:*}
  size=${density_size#*:}
  for name in ic_launcher ic_launcher_round; do
    magick "$temporary_dir/full-icon.png" -resize "${size}x${size}" -strip \
      "$resources/mipmap-$density/$name.png"
  done
done
