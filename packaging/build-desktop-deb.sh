#!/usr/bin/env bash
# Build the desktop .deb (Tauri shell + PyInstaller onedir sidecar).
# Refuses a dirty git tree so a .deb traces to a commit. Always starts from
# clean frontend/PyInstaller/bundle outputs; HM_CLEAN_CARGO=1 also wipes the
# Rust build cache for a from-scratch build. No auto-updater: upgrade by
# installing the new .deb.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$(pwd)"

if [ -n "$(git status --porcelain 2>/dev/null | head -1)" ] && [ "${HM_ALLOW_DIRTY:-}" != "1" ]; then
  echo "ERROR: dirty git tree — commit first or set HM_ALLOW_DIRTY=1" >&2
  exit 1
fi

VERSION="$(sed -nE 's/^version[[:space:]]*=[[:space:]]*"([^"]+)".*/\1/p' \
    backend/pyproject.toml | head -n1)"
[ -n "$VERSION" ] || { echo "ERROR: no version in backend/pyproject.toml" >&2; exit 1; }

echo "── clean ──"
rm -rf frontend/dist backend/build backend/dist desktop/binaries/health-manager-backend \
    desktop/target/release/bundle
if [ "${HM_CLEAN_CARGO:-}" = "1" ]; then
  ( cd desktop && cargo clean )
fi

echo "── frontend build ──"
( cd frontend && npm ci --silent && npm run build )

echo "── pyinstaller onedir ──"
( cd backend && uv run pyinstaller health-manager-backend.spec --noconfirm --clean )

echo "── stage sidecar ──"
rm -rf desktop/binaries/health-manager-backend
mkdir -p desktop/binaries
cp -r backend/dist/health-manager-backend desktop/binaries/

echo "── sync version ($VERSION) ──"
packaging/sync-version.sh

echo "── cargo tauri build ──"
( cd desktop && cargo tauri build )

DEB="$(find desktop/target/release/bundle/deb -name "*_${VERSION}_*.deb" 2>/dev/null | head -1 || true)"
if [ -z "$DEB" ]; then
  echo "ERROR: no .deb found under desktop/target/**/bundle/deb/" >&2
  exit 1
fi
echo "Built: $DEB"
