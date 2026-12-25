#!/bin/sh
NODE_PATH=$(npm root -g) node "$(dirname "$0")/shoot.mjs" "$@"
