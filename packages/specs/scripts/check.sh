#!/bin/sh
# Usage: [SPECS='a.qnt b.qnt'] check.sh run|verify [quint flags...] [--no-buggy]
# Every spec's `fixed` must hold `safe`. Unless --no-buggy, every other module
# after the spec's own (`buggy*`, `noClawback`, ...) must break it, or `safe`
# checks nothing. SPECS defaults to every spec. `run` skips modules marked
# verify-only; `verify` checks them all.
set -u
cmd=$1
shift
buggy=1
flags=""
for a in "$@"; do
    if [ "$a" = "--no-buggy" ]; then buggy=0; else flags="$flags $a"; fi
done
status=0
for spec in ${SPECS:-*.qnt}; do
    # shellcheck disable=SC2086
    if ! quint "$cmd" "$spec" --main=fixed --invariant=safe $flags; then
        echo "FAIL: $spec fixed violates safe"
        status=1
    fi
    [ "$buggy" = 1 ] || continue
    for m in $(grep -oE '^module [A-Za-z_]+' "$spec" | cut -d' ' -f2 | sed 1d | grep -vx fixed); do
        # A module after a `// verify-only` line is too deep for random runs.
        if [ "$cmd" = run ] && grep -B2 "^module $m " "$spec" | grep -q 'verify-only'; then
            echo "skip: $spec $m is verify-only"
            continue
        fi
        # shellcheck disable=SC2086
        if quint "$cmd" "$spec" --main="$m" --invariant=safe $flags >/dev/null 2>&1; then
            echo "FAIL: $spec $m holds safe; the invariant checks nothing"
            status=1
        else
            echo "ok: $spec $m breaks safe"
        fi
    done
done
exit $status
