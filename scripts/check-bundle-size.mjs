import { readFileSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = resolve(__dirname, '..')

function parseArgs(argv) {
  let maxRawKb = 850
  let maxGzipKb = 180
  let maxInitialJsRawKb = 2400
  let maxInitialJsGzipKb = 520
  let maxCssRawKb = 200
  let maxCssGzipKb = 45

  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--max-raw-kb' && i + 1 < argv.length) {
      maxRawKb = Number(argv[++i])
    } else if (argv[i] === '--max-gzip-kb' && i + 1 < argv.length) {
      maxGzipKb = Number(argv[++i])
    } else if (argv[i] === '--max-initial-js-raw-kb' && i + 1 < argv.length) {
      maxInitialJsRawKb = Number(argv[++i])
    } else if (argv[i] === '--max-initial-js-gzip-kb' && i + 1 < argv.length) {
      maxInitialJsGzipKb = Number(argv[++i])
    } else if (argv[i] === '--max-css-raw-kb' && i + 1 < argv.length) {
      maxCssRawKb = Number(argv[++i])
    } else if (argv[i] === '--max-css-gzip-kb' && i + 1 < argv.length) {
      maxCssGzipKb = Number(argv[++i])
    }
  }

  return {
    maxRawKb,
    maxGzipKb,
    maxInitialJsRawKb,
    maxInitialJsGzipKb,
    maxCssRawKb,
    maxCssGzipKb,
  }
}

const budgets = parseArgs(process.argv.slice(2))

const distDir = resolve(root, 'dist')
const assetsDir = resolve(distDir, 'assets')
let files
try {
  files = readdirSync(assetsDir).filter(
    (f) => f.startsWith('index-') && f.endsWith('.js'),
  )
} catch {
  console.error(
    'ERROR: dist/assets/ directory not found. Run `npm run build` first.',
  )
  process.exit(1)
}

if (files.length === 0) {
  console.error(
    'ERROR: No index-*.js bundle found in dist/assets/. Run `npm run build` first.',
  )
  process.exit(1)
}

const measureAsset = (assetName) => {
  const raw = readFileSync(resolve(assetsDir, assetName))
  const gzipped = gzipSync(raw)
  return {
    name: assetName,
    rawKb: raw.length / 1024,
    gzipKb: gzipped.length / 1024,
  }
}

const entry = measureAsset(files[0])
const rawOk = entry.rawKb <= budgets.maxRawKb
const gzipOk = entry.gzipKb <= budgets.maxGzipKb

console.log(`Entry JS: ${entry.name}`)
console.log(
  `  Raw:  ${entry.rawKb.toFixed(2)} KiB (budget: ${budgets.maxRawKb} KiB) ${
    rawOk ? 'OK' : 'EXCEEDED'
  }`,
)
console.log(
  `  Gzip: ${entry.gzipKb.toFixed(2)} KiB (budget: ${budgets.maxGzipKb} KiB) ${
    gzipOk ? 'OK' : 'EXCEEDED'
  }`,
)

// Parse dist/index.html to inspect ALL eagerly loaded / modulepreloaded assets
let indexHtml = ''
try {
  indexHtml = readFileSync(resolve(distDir, 'index.html'), 'utf8')
} catch {
  console.error('ERROR: dist/index.html not found. Run `npm run build` first.')
  process.exit(1)
}

const extractAssetNames = (pattern) => {
  const names = new Set()
  for (const match of indexHtml.matchAll(pattern)) {
    const assetName = match[1]
    if (assetName) names.add(assetName)
  }
  return [...names]
}

const initialJsNames = extractAssetNames(
  /(?:src|href)=["']\/assets\/([^"']+\.js)["']/g,
)
const initialCssNames = extractAssetNames(
  /href=["']\/assets\/([^"']+\.css)["']/g,
)

const forbiddenEagerChunks = initialJsNames.filter(
  (name) =>
    name.startsWith('demo-') ||
    name.startsWith('game-demo-') ||
    name.includes('test-state-runtime') ||
    name.startsWith('MockupGallery-') ||
    name.startsWith('ai-') ||
    name.startsWith('tournament-'),
)

const initialJsAssets = initialJsNames.map(measureAsset)
const initialJsRawKb = initialJsAssets.reduce((sum, item) => sum + item.rawKb, 0)
const initialJsGzipKb = initialJsAssets.reduce(
  (sum, item) => sum + item.gzipKb,
  0,
)
const initialJsRawOk = initialJsRawKb <= budgets.maxInitialJsRawKb
const initialJsGzipOk = initialJsGzipKb <= budgets.maxInitialJsGzipKb

console.log(`Initial JS (${initialJsAssets.length} chunks in index.html):`)
for (const item of initialJsAssets) {
  console.log(
    `  - ${item.name}: ${item.rawKb.toFixed(2)} KiB raw / ${item.gzipKb.toFixed(2)} KiB gzip`,
  )
}
console.log(
  `  Total Raw:  ${initialJsRawKb.toFixed(2)} KiB (budget: ${budgets.maxInitialJsRawKb} KiB) ${
    initialJsRawOk ? 'OK' : 'EXCEEDED'
  }`,
)
console.log(
  `  Total Gzip: ${initialJsGzipKb.toFixed(2)} KiB (budget: ${budgets.maxInitialJsGzipKb} KiB) ${
    initialJsGzipOk ? 'OK' : 'EXCEEDED'
  }`,
)

const initialCssAssets = initialCssNames.map(measureAsset)
const cssRawKb = initialCssAssets.reduce((sum, item) => sum + item.rawKb, 0)
const cssGzipKb = initialCssAssets.reduce((sum, item) => sum + item.gzipKb, 0)
const cssRawOk = cssRawKb <= budgets.maxCssRawKb
const cssGzipOk = cssGzipKb <= budgets.maxCssGzipKb

console.log(`Initial CSS (${initialCssAssets.length} files in index.html):`)
console.log(
  `  Total Raw:  ${cssRawKb.toFixed(2)} KiB (budget: ${budgets.maxCssRawKb} KiB) ${
    cssRawOk ? 'OK' : 'EXCEEDED'
  }`,
)
console.log(
  `  Total Gzip: ${cssGzipKb.toFixed(2)} KiB (budget: ${budgets.maxCssGzipKb} KiB) ${
    cssGzipOk ? 'OK' : 'EXCEEDED'
  }`,
)

if (forbiddenEagerChunks.length > 0) {
  console.error(
    `ERROR: Test/demo chunks eagerly loaded in dist/index.html: ${forbiddenEagerChunks.join(', ')}`,
  )
}

if (
  !rawOk ||
  !gzipOk ||
  !initialJsRawOk ||
  !initialJsGzipOk ||
  !cssRawOk ||
  !cssGzipOk ||
  forbiddenEagerChunks.length > 0
) {
  process.exit(1)
}
