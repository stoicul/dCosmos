#!/bin/sh
set -eu

cd "$(dirname "$0")/.."
swift build -c release

APP_DIR="dCosmos.app"
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS" "$APP_DIR/Contents/Resources"

cp .build/release/dCosmos "$APP_DIR/Contents/MacOS/dCosmos"
chmod +x "$APP_DIR/Contents/MacOS/dCosmos"

swift ./scripts/generate_icon.swift
ICON_ENTRY=""
if command -v iconutil >/dev/null 2>&1 && [ -d "Assets/AppIcon.iconset" ]; then
  iconutil -c icns Assets/AppIcon.iconset -o "$APP_DIR/Contents/Resources/AppIcon.icns"
  ICON_ENTRY="  <key>CFBundleIconFile</key><string>AppIcon</string>"
elif [ -f "Assets/AppIcon.icns" ]; then
  cp "Assets/AppIcon.icns" "$APP_DIR/Contents/Resources/AppIcon.icns"
  ICON_ENTRY="  <key>CFBundleIconFile</key><string>AppIcon</string>"
fi

cat > "$APP_DIR/Contents/Info.plist" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleName</key><string>dCosmos</string>
  <key>CFBundleDisplayName</key><string>dCosmos</string>
  <key>CFBundleExecutable</key><string>dCosmos</string>
  <key>CFBundleIdentifier</key><string>dev.dcosmos.macos</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.6.0</string>
  <key>CFBundleVersion</key><string>0.6.0</string>
${ICON_ENTRY}
  <key>LSMinimumSystemVersion</key><string>13.0</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSPrincipalClass</key><string>NSApplication</string>
</dict>
</plist>
EOF

codesign --force --deep --sign - "$APP_DIR"
echo "Built $APP_DIR"
