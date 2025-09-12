#!/bin/bash
set -e

# Run this from the overlay directory.

cleanup() {
  docker compose \
    --env-file "$(pwd)/.env" \
    -f "$(pwd)/../tiled-media/docker-compose.yml" \
    -f "$(pwd)/docker-compose.yml" down -v
}
trap cleanup INT TERM EXIT

docker compose \
  --env-file "$(pwd)/.env" \
  -f "$(pwd)/../tiled-media/docker-compose.yml" \
  -f "$(pwd)/docker-compose.yml" up
