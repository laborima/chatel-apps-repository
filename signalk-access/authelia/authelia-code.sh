#!/bin/bash
# Prints the last one-time code Authelia "sent" (filesystem notifier, no mail on purpose).
# Needed once per account when enrolling a passkey. Installed as /usr/local/bin/authelia-code.
F=${1:-/home/matthieu/signalk-briand/authelia/data/notification.txt}
[ -s "$F" ] || { echo "no notification yet ($F)"; exit 1; }
tail -n 40 "$F"
