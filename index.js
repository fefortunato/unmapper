/**
 * Unmapper - JavaScript Source Map Reverser
 * Extract original source code from .js.map files
 * 
 * @author Felipe Fortunato
 * @license MIT
 */

const path = require('path')
const fs = require('fs').promises
const { glob } = require('glob')

// ═══════════════════════════════════════════════════════════════════════════
// FILE OPERATIONS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Write content to a file, creating parent directories if needed.
 */
async function writeToPath(targetPath, content) {
  const parentDir = path.dirname(targetPath)
  await fs.mkdir(parentDir, { recursive: true })
  return fs.writeFile(targetPath, content)
}

/**
 * Sanitize a source path to prevent directory traversal attacks.
 */
function sanitizePath(rawPath) {
  let clean = rawPath.replace(/[\x00-\x1f\x80-\x9f\?\<\>\\:\*\|\"]/g, '')
  clean = clean.split('/').filter(segment => segment !== '..' && segment !== '.').join('/')
  return clean
}

// ═══════════════════════════════════════════════════════════════════════════
// SOURCE EXTRACTION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Extract a single source file from map data.
 */
async function extractSingleSource(sourceName, content, prefix, outputDir) {
  const cleanPath = sanitizePath(sourceName)

  if (!cleanPath) {
    return { ok: false, error: 'invalid_path', original: sourceName }
  }

  if (content === undefined || content === null) {
    return { ok: false, error: 'missing_content', original: sourceName }
  }

  const normalizedPath = path.normalize(cleanPath)
  const fullPath = path.join(outputDir, prefix || '', normalizedPath)

  await writeToPath(fullPath, content)

  return { ok: true, path: fullPath }
}

/**
 * Process a parsed source map object and extract all sources.
 */
async function extractFromMapData(mapData, outputDir) {
  const { sources, sourcesContent, sourceRoot } = mapData

  if (!sourcesContent || !Array.isArray(sourcesContent)) {
    return {
      ok: false,
      error: 'no_sources',
      hint: 'This map only contains mappings, not original source code'
    }
  }

  const tasks = sources.map((name, idx) =>
    extractSingleSource(name, sourcesContent[idx], sourceRoot || '', outputDir)
  )

  const outcomes = await Promise.all(tasks)

  return {
    ok: true,
    total: outcomes.length,
    extracted: outcomes.filter(r => r.ok).length,
    failed: outcomes.filter(r => !r.ok).length,
    files: outcomes
  }
}

/**
 * Read and extract sources from a source map file.
 */
async function extractFromFile(mapPath, outputDir, overrideRoot) {
  try {
    const rawContent = await fs.readFile(mapPath, 'utf8')
    const mapData = JSON.parse(rawContent)

    if (overrideRoot !== undefined) {
      mapData.sourceRoot = overrideRoot
    }

    const result = await extractFromMapData(mapData, outputDir)
    return { ...result, source: mapPath }
  } catch (err) {
    return {
      ok: false,
      source: mapPath,
      error: err.message
    }
  }
}

/**
 * Find all source map files in a directory.
 */
async function findMapFiles(targetDir, deep = false) {
  const globPattern = deep
    ? path.join(targetDir, '**', '*.map')
    : path.join(targetDir, '*.map')

  return glob(globPattern, { nodir: true })
}

/**
 * Process multiple source map files with progress tracking.
 */
async function extractBatch(mapFiles, outputDir, overrideRoot, onFileComplete) {
  const stats = {
    processed: 0,
    succeeded: 0,
    failed: 0,
    totalExtracted: 0,
    results: []
  }

  for (const mapFile of mapFiles) {
    const result = await extractFromFile(mapFile, outputDir, overrideRoot)

    stats.processed++

    if (result.ok) {
      stats.succeeded++
      stats.totalExtracted += result.extracted || 0
    } else {
      stats.failed++
    }

    stats.results.push(result)

    if (onFileComplete) {
      onFileComplete(stats.processed, mapFiles.length, mapFile, result)
    }
  }

  return stats
}

// ═══════════════════════════════════════════════════════════════════════════
// URL / REMOTE OPERATIONS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Parse sourceMappingURL from JavaScript content.
 * Supports both //# and //@ (deprecated) formats.
 * 
 * @param {string} jsContent - JavaScript file content
 * @returns {string|null} The source map URL or null if not found
 */
function parseSourceMapUrl(jsContent) {
  // Standard format: //# sourceMappingURL=<url>
  // Deprecated format: //@ sourceMappingURL=<url>
  const patterns = [
    /\/\/[#@]\s*sourceMappingURL\s*=\s*(\S+)\s*$/m,
    /\/\*[#@]\s*sourceMappingURL\s*=\s*(\S+)\s*\*\/\s*$/m,
  ]

  for (const pattern of patterns) {
    const match = jsContent.match(pattern)
    if (match && match[1]) {
      return match[1].trim()
    }
  }

  return null
}

/**
 * Resolve a source map URL relative to the JS file URL.
 * 
 * @param {string} jsUrl - URL of the JavaScript file
 * @param {string} mapUrl - Source map URL (may be relative or absolute)
 * @returns {string} Absolute URL to the source map
 */
function resolveMapUrl(jsUrl, mapUrl) {
  // If mapUrl is already absolute, return it
  if (mapUrl.startsWith('http://') || mapUrl.startsWith('https://')) {
    return mapUrl
  }

  // If it's a data URL, return as-is
  if (mapUrl.startsWith('data:')) {
    return mapUrl
  }

  // Resolve relative to the JS file URL
  const url = new URL(jsUrl)
  const basePath = url.pathname.substring(0, url.pathname.lastIndexOf('/') + 1)
  url.pathname = basePath + mapUrl

  return url.toString()
}

/**
 * Fetch content from a URL with proper error handling.
 * 
 * @param {string} url - URL to fetch
 * @param {object} options - Fetch options
 * @returns {Promise<object>} Result with ok, content, and status
 */
async function fetchUrl(url, options = {}) {
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), options.timeout || 30000)

    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': options.userAgent || 'Mozilla/5.0 (compatible; Unmapper/1.0)',
        ...options.headers
      }
    })

    clearTimeout(timeout)

    if (!response.ok) {
      return { ok: false, status: response.status, error: `HTTP ${response.status}` }
    }

    const content = await response.text()
    return { ok: true, status: response.status, content }
  } catch (err) {
    if (err.name === 'AbortError') {
      return { ok: false, error: 'Request timeout' }
    }
    return { ok: false, error: err.message }
  }
}

/**
 * Probe a JavaScript URL for its source map.
 * First looks for sourceMappingURL comment, then tries common patterns.
 * 
 * @param {string} jsUrl - URL of the JavaScript file
 * @param {object} options - Options (timeout, userAgent, tryPatterns)
 * @returns {Promise<object>} Result with mapUrl and mapContent if found
 */
async function probeJsUrl(jsUrl, options = {}) {
  // Fetch the JS file
  const jsResult = await fetchUrl(jsUrl, options)

  if (!jsResult.ok) {
    return { ok: false, jsUrl, error: `Failed to fetch JS: ${jsResult.error}` }
  }

  // Try to find sourceMappingURL in the content
  let mapUrl = parseSourceMapUrl(jsResult.content)
  let mapSource = 'sourceMappingURL'

  // If no sourceMappingURL found, try common patterns
  if (!mapUrl && options.tryPatterns !== false) {
    const patterns = [
      jsUrl + '.map',                           // app.js -> app.js.map
      jsUrl.replace(/\.js$/, '.js.map'),        // app.js -> app.js.map
      jsUrl.replace(/\.min\.js$/, '.min.js.map'), // app.min.js -> app.min.js.map
      jsUrl.replace(/\.js$/, '.map'),           // app.js -> app.map
    ]

    for (const patternUrl of patterns) {
      if (patternUrl === jsUrl) continue

      const testResult = await fetchUrl(patternUrl, { ...options, timeout: 5000 })
      if (testResult.ok && testResult.content.startsWith('{')) {
        try {
          JSON.parse(testResult.content)
          mapUrl = patternUrl
          mapSource = 'pattern_guess'
          break
        } catch {
          // Not valid JSON, continue
        }
      }
    }
  }

  if (!mapUrl) {
    return { ok: false, jsUrl, error: 'No source map found' }
  }

  // Resolve the map URL
  const absoluteMapUrl = resolveMapUrl(jsUrl, mapUrl)

  // Fetch the source map (if we didn't already from pattern guessing)
  let mapContent
  if (mapSource === 'pattern_guess') {
    // We already have it from the pattern test
    const cachedResult = await fetchUrl(absoluteMapUrl, options)
    mapContent = cachedResult.content
  } else {
    const mapResult = await fetchUrl(absoluteMapUrl, options)
    if (!mapResult.ok) {
      return { ok: false, jsUrl, mapUrl: absoluteMapUrl, error: `Failed to fetch map: ${mapResult.error}` }
    }
    mapContent = mapResult.content
  }

  // Validate it's a source map
  try {
    const mapData = JSON.parse(mapContent)
    if (!mapData.version || !mapData.sources) {
      return { ok: false, jsUrl, mapUrl: absoluteMapUrl, error: 'Invalid source map format' }
    }

    return {
      ok: true,
      jsUrl,
      mapUrl: absoluteMapUrl,
      mapSource,
      mapData,
      hasSourcesContent: !!(mapData.sourcesContent && mapData.sourcesContent.length > 0)
    }
  } catch (err) {
    return { ok: false, jsUrl, mapUrl: absoluteMapUrl, error: `Invalid JSON: ${err.message}` }
  }
}

/**
 * Download and extract sources from a remote source map URL.
 * 
 * @param {string} mapUrl - URL of the source map
 * @param {string} outputDir - Output directory
 * @param {object} options - Options (timeout, userAgent)
 * @returns {Promise<object>} Extraction result
 */
async function extractFromUrl(mapUrl, outputDir, options = {}) {
  const result = await fetchUrl(mapUrl, options)

  if (!result.ok) {
    return { ok: false, source: mapUrl, error: result.error }
  }

  try {
    const mapData = JSON.parse(result.content)
    const extractResult = await extractFromMapData(mapData, outputDir)
    return { ...extractResult, source: mapUrl, remote: true }
  } catch (err) {
    return { ok: false, source: mapUrl, error: err.message }
  }
}

/**
 * Parse HTML and extract all script URLs.
 * 
 * @param {string} htmlContent - HTML content
 * @param {string} baseUrl - Base URL for resolving relative paths
 * @returns {string[]} Array of absolute script URLs
 */
function parseScriptUrls(htmlContent, baseUrl) {
  const scriptPattern = /<script[^>]+src\s*=\s*["']([^"']+)["'][^>]*>/gi
  const scripts = []
  let match

  while ((match = scriptPattern.exec(htmlContent)) !== null) {
    const src = match[1]

    // Skip inline data URIs and external analytics/tracking
    if (src.startsWith('data:')) continue
    if (src.includes('google') || src.includes('analytics') || src.includes('facebook')) continue

    try {
      const absoluteUrl = new URL(src, baseUrl).toString()
      // Only include JS files
      if (absoluteUrl.endsWith('.js') || absoluteUrl.includes('.js?')) {
        scripts.push(absoluteUrl)
      }
    } catch {
      // Invalid URL, skip
    }
  }

  return [...new Set(scripts)] // Remove duplicates
}

/**
 * Spider a webpage and find all source maps from linked scripts.
 * 
 * @param {string} pageUrl - URL of the HTML page
 * @param {object} options - Options (timeout, userAgent, maxScripts)
 * @param {function} onProgress - Progress callback
 * @returns {Promise<object>} Results with found source maps
 */
async function spiderPage(pageUrl, options = {}, onProgress) {
  const maxScripts = options.maxScripts || 50

  // Fetch the HTML page
  const pageResult = await fetchUrl(pageUrl, options)

  if (!pageResult.ok) {
    return { ok: false, pageUrl, error: `Failed to fetch page: ${pageResult.error}` }
  }

  // Parse script URLs
  const scriptUrls = parseScriptUrls(pageResult.content, pageUrl).slice(0, maxScripts)

  if (scriptUrls.length === 0) {
    return { ok: true, pageUrl, scripts: 0, found: [], notFound: [] }
  }

  const results = {
    ok: true,
    pageUrl,
    scripts: scriptUrls.length,
    found: [],
    notFound: []
  }

  // Probe each script for source maps
  for (let i = 0; i < scriptUrls.length; i++) {
    const scriptUrl = scriptUrls[i]

    if (onProgress) {
      onProgress(i + 1, scriptUrls.length, scriptUrl)
    }

    const probeResult = await probeJsUrl(scriptUrl, options)

    if (probeResult.ok) {
      results.found.push(probeResult)
    } else {
      results.notFound.push({ url: scriptUrl, error: probeResult.error })
    }
  }

  return results
}

module.exports = {
  // File operations
  extractSingleSource,
  extractFromMapData,
  extractFromFile,
  findMapFiles,
  extractBatch,
  sanitizePath,

  // URL operations
  parseSourceMapUrl,
  resolveMapUrl,
  fetchUrl,
  probeJsUrl,
  extractFromUrl,
  parseScriptUrls,
  spiderPage,
}
