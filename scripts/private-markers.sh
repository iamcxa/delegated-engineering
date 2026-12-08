#!/usr/bin/env bash
# Exit 0 when the tree has no home-folder path or full agent id, 1 on a hit
# (printing only file:line, never the matched text), and git grep's own code on
# a scan error. With no argument it scans the work tree; with a commit, that
# commit's tree.
pattern='/Users/[A-Za-z][A-Za-z0-9._-]+|/home/[a-z][a-z0-9._-]+/|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
set +e
hits=$(git -c color.grep=false grep -n -I -E "$pattern" ${1:+"$1"})
rc=$?
set -e
case $rc in
  1) exit 0 ;;
  0)
    printf '%s\n' "$hits" | sed "s#^${1:+$1:}##" | cut -d: -f1,2
    echo "A home folder path or a full agent id is on the lines above; shorten the id to 8 characters or drop the path." >&2
    exit 1 ;;
  *)
    echo "git grep failed with exit $rc" >&2
    exit "$rc" ;;
esac
