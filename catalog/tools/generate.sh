#!/bin/sh
# Regenerates catalog/catalog.json from an installed ejabberd release.
#   catalog/tools/generate.sh /opt/ejabberd-26.12
set -eu
export LC_ALL=C.UTF-8 ERL_CRASH_DUMP=/dev/null
root=${1:?usage: generate.sh <ejabberd release directory>}
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
erl=$(ls -d "$root"/erts-*/bin/erl 2>/dev/null | head -1)
boot=$(ls "$root"/releases/*/start_clean.boot | head -1)
ERL_LIBS="$root/lib" "${erl:-erl}" -noshell -boot "${boot%.boot}" -boot_var RELEASE_LIB "$root/lib" -eval "
  case compile:file(\"$here/exprsn_catalog.erl\", [{outdir, \"$tmp\"}, report]) of
    {ok, _} -> code:add_patha(\"$tmp\"), exprsn_catalog:main([\"$tmp/raw.json\"]);
    _ -> halt(1)
  end."
node "$here/transform.mjs" "$tmp/raw.json" "$here/../catalog.json"
