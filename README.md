# Unmapper

**JavaScript Source Map Reverser** — Extract original source code from `.js.map` files for security testing and bug bounty reconnaissance.

```
  ╦ ╦╔╗╔╔╦╗╔═╗╔═╗╔═╗╔═╗╦═╗
  ║ ║║║║║║║╠═╣╠═╝╠═╝║╣ ╠╦╝
  ╚═╝╝╚╝╩ ╩╩ ╩╩  ╩  ╚═╝╩╚═
```

[![npm version](https://badge.fury.io/js/unmapper.svg)](https://www.npmjs.com/package/unmapper)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

## Install

```bash
npm install -g unmapper
```

## Features

| Feature | Description |
|---------|-------------|
| **Directory Scanning** | Process all `.map` files in a directory |
| **Deep Scan Mode** | Scan nested subdirectories recursively |
| **Colored Output** | Visual status indicators with ANSI colors |
| **Summary Stats** | Files processed, sources extracted |
| **Path Traversal Protection** | Prevents directory escape attacks |
| **Silent Mode** | Scriptable output for automation |

## Usage

```bash
# Extract single source map
unmapper app.js.map -o ./extracted

# Scan directory for all .map files
unmapper -s ./js/ -o ./sources

# Deep scan of target website dump
unmapper -s ./target.com/ -D -o ./sources

# Pipe from curl
curl -s https://target.com/app.js.map | unmapper - -o ./out

# Silent mode for scripts
unmapper -s ./maps/ -o ./out -q
```

## Options

| Option | Description |
|--------|-------------|
| `-h, --help` | Show help message |
| `-V, --version` | Show version |
| `-o, --out <path>` | Output directory (default: current) |
| `-s, --scan <path>` | Scan directory for .map files |
| `-D, --deep` | Scan directories recursively |
| `-q, --silent` | Suppress banner and progress |
| `-p, --prefix <path>` | Override sourceRoot field |

## Why?

Developers sometimes accidentally deploy source maps to production. This tool helps security researchers:

| Use Case | Description |
|----------|-------------|
| **Reconnaissance** | Understand the application's internal structure |
| **Code Review** | Find vulnerabilities in the original source |
| **Secret Discovery** | Locate hardcoded API keys, endpoints, etc. |

## Example Output

```
  ╦ ╦╔╗╔╔╦╗╔═╗╔═╗╔═╗╔═╗╦═╗
  ║ ║║║║║║║╠═╣╠═╝╠═╝║╣ ╠╦╝
  ╚═╝╝╚╝╩ ╩╩ ╩╩  ╩  ╚═╝╩╚═ v1.1.0
  ─────────────────────────────────────
  JavaScript Source Map Reverser
  Extract source code from .js.map files
  For authorized security testing only

[*] Scanning recursively for .map files in: ./target.com
[+] Found 5 source map file(s)
[*] Output directory: ./sources
══════════════════════════════════════════════════
[✓] main.js.map ──────────────────── 12 files
[✓] vendor.js.map ────────────────── 45 files
[✓] polyfills.js.map ─────────────── 3 files
[✓] runtime.js.map ───────────────── 1 files
[✗] styles.js.map ────────────────── no_sources
══════════════════════════════════════════════════

  SUMMARY
  ├─ Processed: 4/5 maps
  ├─ Extracted: 61 source files
  ├─ Errors: 1
  └─ Output: ./sources
```

## API

```javascript
const { extractFromFile, findMapFiles, extractBatch } = require('unmapper')

// Extract from a single file
const result = await extractFromFile('app.js.map', './output')

// Find all map files in a directory
const files = await findMapFiles('./js', true) // true = recursive

// Batch process with progress
const stats = await extractBatch(files, './output', null, (current, total, file, result) => {
  console.log(`Processing ${current}/${total}: ${file}`)
})
```

## License

MIT License - Felipe Fortunato
