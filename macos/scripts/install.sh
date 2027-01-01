#!/bin/sh
set -eu
sh ./scripts/build_app.sh
# dCosmos.app is the name before the rebrand to sCosmos.
rm -rf /Applications/dCosmos.app /Applications/sCosmos.app
cp -R sCosmos.app /Applications/sCosmos.app
echo "Installed /Applications/sCosmos.app"
