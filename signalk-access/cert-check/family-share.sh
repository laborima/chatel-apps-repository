#!/bin/bash
# Read-only share links of the family tree (NFC stickers for grandparents and friends):
#   family-share add <name>     create a link, print its URL
#   family-share list           names and URLs
#   family-share revoke <name>  delete the link(s) of <name>: the cookie stops working at once
# A link opens https://family.leslaborie.org/genealogy/ without key nor password, read-only.
# Installed as /usr/local/bin/family-share on the Freebox VM.
set -euo pipefail
MAP=${MAP:-/home/matthieu/signalk-briand/cert-check/share-tokens.map}
BASE=https://family.leslaborie.org/g
reload() {
  docker exec cert-check nginx -t -q -c /etc/nginx/cert-check/nginx.conf
  docker exec cert-check nginx -s reload -c /etc/nginx/cert-check/nginx.conf 2>/dev/null
}
touch "$MAP"
case "${1:-}" in
  add)
    name=${2:?name}
    [[ $name =~ ^[a-z0-9-]{2,30}$ ]] || { echo "name: lowercase letters, digits and dashes" >&2; exit 2; }
    token=$(openssl rand -base64 18 | tr '+/' '-_' | tr -d '=')
    printf '"%s" %s;\n' "$token" "$name" >> "$MAP"
    reload
    echo "$name $BASE/$token"
    ;;
  list)
    sed -n 's/^"\([^"]*\)" \([^;]*\);$/\2 '"${BASE//\//\\/}"'\/\1/p' "$MAP"
    ;;
  revoke)
    name=${2:?name}
    grep -q "\" $name;\$" "$MAP" || { echo "no link for $name" >&2; exit 1; }
    sed -i "/\" $name;\$/d" "$MAP"
    reload
    echo "revoked: $name"
    ;;
  *)
    sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'
    exit 2
    ;;
esac
