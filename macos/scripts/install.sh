#!/bin/sh
set -eu
sh ./scripts/build_app.sh
rm -rf /Applications/dCosmos.app
cp -R dCosmos.app /Applications/dCosmos.app
echo "Installed /Applications/dCosmos.app"
