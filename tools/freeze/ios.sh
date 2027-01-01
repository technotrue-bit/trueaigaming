#!/usr/bin/env bash
# Runs the probe's pages in Safari on a simulated iPhone. The probe server must already be up on port 4100.
set -euo pipefail
OUT="${1:-ios-out}"
mkdir -p "$OUT"
xcrun simctl list runtimes | tee "$OUT/runtimes.txt"
UDID=$(xcrun simctl list devices available -j | python3 -c '
import json,sys,re
d=json.load(sys.stdin)["devices"]
best=None
for rt,devs in d.items():
    m=re.search(r"iOS-(\d+)-(\d+)",rt)
    if not m: continue
    v=(int(m.group(1)),int(m.group(2)))
    for x in devs:
        n=re.match(r"iPhone (\d+)( Pro)?$",x["name"])
        if n and (best is None or (v,int(n.group(1)),bool(n.group(2)))>best[0]): best=((v,int(n.group(1)),bool(n.group(2))),x["udid"],x["name"],rt)
print(best[1]); print(best[2],best[3],file=sys.stderr)
')
echo "device $UDID"
xcrun simctl boot "$UDID" || true
xcrun simctl bootstatus "$UDID" -b
# The first minutes after a boot are busy with the phone's own chores.
sleep 45
xcrun simctl openurl "$UDID" "http://localhost:4100/__start"
LAST=-1
for i in $(seq 1 240); do
  sleep 5
  N=$(curl -s http://localhost:4100/__done)
  DONE=$(echo "$N" | python3 -c 'import json,sys; print(json.load(sys.stdin)["done"])')
  OF=$(echo "$N" | python3 -c 'import json,sys; print(json.load(sys.stdin)["of"])')
  if [ "$((i % 4))" = 1 ] && [ "$i" -lt 60 ]; then xcrun simctl io "$UDID" screenshot --type=jpeg "$OUT/$(printf %03d "$i").jpg" >/dev/null 2>&1 || true; fi
  [ "$DONE" != "$LAST" ] && echo "$DONE of $OF" && LAST=$DONE
  [ "$DONE" -ge "$OF" ] && break
done
xcrun simctl io "$UDID" screenshot --type=jpeg "$OUT/end.jpg" || true
