#!/bin/sh
set -e
# A freshly mounted volume hides the image's /app/data, so recreate the layout.
mkdir -p /app/data/accounts /app/data/logs
exec "$@"
