#!/bin/sh
# Writes traces/<spec>_<n>.itf.json for every replay: 50 random runs of each
# spec's `fixed`, plus one run per `witness*` value, which reaches a rare case
# (a race, a dropped retry) that random runs seldom hit.
set -eu
rm -rf traces
mkdir traces
for spec in *.qnt; do
    name=${spec%.qnt}
    # The bridge spec needs longer runs to reach its retries.
    steps=12
    [ "$spec" = bridge.qnt ] && steps=20
    quint run "$spec" --main=fixed --invariant=safe --max-steps="$steps" \
        --max-samples=50 --n-traces=50 --mbt --seed=0x5eed \
        --out-itf="traces/${name}_{seq}.itf.json" >/dev/null
    for w in $(grep -oE '^  val witness[A-Za-z]*' "$spec" | awk '{print $2}'); do
        # The run fails by design: the trace that breaks the witness is the one we want.
        if quint run "$spec" --main=fixed --invariant="$w" --max-steps="$steps" \
            --max-samples=20000 --mbt --seed=0x5eed \
            --out-itf="traces/${name}_${w}.itf.json" >/dev/null 2>&1; then
            echo "FAIL: $spec $w was never reached; raise --max-samples"
            exit 1
        fi
    done
done
ls traces | wc -l
