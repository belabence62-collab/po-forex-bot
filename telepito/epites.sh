#!/bin/bash
# Windows telepítő építése Linuxon. Kell hozzá: nsis, curl, unzip, python3 pip.
# Eredmény: dist/FociElemzo-telepito.exe
set -euo pipefail
cd "$(dirname "$0")/.."
PY=3.13.17
STAGE=build/stage
rm -rf "$STAGE"; mkdir -p "$STAGE/app" build dist
[ -f "build/python-$PY.nupkg" ] || {
  curl -fsSL -o build/python.tmp "https://api.nuget.org/v3-flatcontainer/python/$PY/python.$PY.nupkg"
  mv build/python.tmp "build/python-$PY.nupkg"; }
unzip -q "build/python-$PY.nupkg" 'tools/*' -d "$STAGE"
mv "$STAGE/tools" "$STAGE/python"
# Amire futáskor nincs szükség
rm -rf "$STAGE"/python/{include,libs,Tools} \
  "$STAGE"/python/Lib/{test,idlelib,tkinter,turtledemo,ensurepip,lib2to3,site-packages}
find "$STAGE/python" \( -name '*.pdb' -o -name '_test*.pyd' -o -name 'tcl*.dll' -o -name 'tk*.dll' \) -delete
python3 -m pip install -q --no-deps --no-compile --target "$STAGE/python/Lib/site-packages" certifi
cp foci.py figyelo.py foci_web.py foci.html FOCI.md telepito/foci.ico "$STAGE/app/"
makensis -V2 -INPUTCHARSET UTF8 -DSTAGE="$PWD/$STAGE" -DOUT="$PWD/dist/FociElemzo-telepito.exe" telepito/telepito.nsi
ls -lh dist/FociElemzo-telepito.exe
# Telepítő nélküli csomag: csak aláírt programfájlok vannak benne (Python), ezért ott is
# elindulhat, ahol a Windows alkalmazásvezérlése az aláíratlan telepítőt letiltja.
rm -f dist/FociElemzo.zip
(cd "$STAGE" && zip -qr9 ../../dist/FociElemzo.zip app python)
ls -lh dist/FociElemzo.zip
