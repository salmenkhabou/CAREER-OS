#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
mkdir -p backups
file="backups/career-$(date -u +%Y%m%dT%H%M%SZ).dump"
tmp=$(mktemp backups/.partial-XXXXXX)
trap 'rm -f "$tmp"' EXIT
docker compose exec -T db pg_dump -U career -d career -Fc > "$tmp"
docker compose exec -T db pg_restore -l < "$tmp" > /dev/null
mv "$tmp" "$file"
echo "$file"
