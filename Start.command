#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' '需要安装 Node.js 22.12 或更高版本。' 'Please install Node.js 22.12 or later.'
  exit 1
fi
if [ ! -f build/node/launcher.js ] || [ ! -f dist/sw.js ]; then
  printf '%s\n' '请先运行以下命令构建源码。' 'Build from source first.' 'npm ci && npm run build'
  exit 1
fi
printf '%s\n' '在浏览器中打开下方地址，按 Ctrl+C 停止。' 'Open the address below in a browser. Press Ctrl+C to stop.'
exec node --experimental-sqlite build/node/launcher.js --desktop
