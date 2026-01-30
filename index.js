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

/**
 * Write content to a file, creating parent directories if needed.
 * @param {string} targetPath - Full path to write
 * @param {string} content - Content to write
 */
async function writeToPath(targetPath, content) {
  const parentDir = path.dirname(targetPath)
  await fs.mkdir(parentDir, { recursive: true })
  return fs.writeFile(targetPath, content)
}

/**
 * Sanitize a source path to prevent directory traversal attacks.
 * @param {string} rawPath - Original path from source map
 * @returns {string} Sanitized path
 */
function sanitizePath(rawPath) {
  // Remove control characters and Windows-invalid chars
  let clean = rawPath.replace(/[\x00-\x1f\x80-\x9f\?\<\>\\:\*\|\"]/g, '')
  // Remove directory traversal sequences
  clean = clean.split('/').filter(segment => segment !== '..' && segment !== '.').join('/')
  return clean
}

/**
 * Extract a single source file from map data.
 * 
 * @param {string} sourceName - Name/path of the source file
 * @param {string} content - Source code content
 * @param {string} prefix - Path prefix (sourceRoot)
 * @param {string} outputDir - Output directory
 * @returns {Promise<object>} Extraction result
 */
async function extractSingleSource(sourceName, content, prefix, outputDir) {
  const cleanPath = sanitizePath(sourceName)

  if (!cleanPath) {
    return {
      ok: false,
      error: 'invalid_path',
      original: sourceName
    }
  }

  if (content === undefined || content === null) {
    return {
      ok: false,
      error: 'missing_content',
      original: sourceName
    }
  }

  const normalizedPath = path.normalize(cleanPath)
  const fullPath = path.join(outputDir, prefix || '', normalizedPath)

  await writeToPath(fullPath, content)

  return {
    ok: true,
    path: fullPath
  }
}

/**
 * Process a parsed source map object and extract all sources.
 * 
 * @param {object} mapData - Parsed source map JSON
 * @param {string} outputDir - Output directory
 * @returns {Promise<object>} Extraction results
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
 * 
 * @param {string} mapPath - Path to .js.map file
 * @param {string} outputDir - Output directory
 * @param {string} overrideRoot - Optional sourceRoot override
 * @returns {Promise<object>} Extraction results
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
 * 
 * @param {string} targetDir - Directory to scan
 * @param {boolean} deep - Whether to scan recursively
 * @returns {Promise<string[]>} Array of file paths
 */
async function findMapFiles(targetDir, deep = false) {
  const globPattern = deep
    ? path.join(targetDir, '**', '*.map')
    : path.join(targetDir, '*.map')

  return glob(globPattern, { nodir: true })
}

/**
 * Process multiple source map files with progress tracking.
 * 
 * @param {string[]} mapFiles - Array of file paths
 * @param {string} outputDir - Output directory
 * @param {string} overrideRoot - Optional sourceRoot override
 * @param {function} onFileComplete - Callback after each file
 * @returns {Promise<object>} Aggregate results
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

module.exports = {
  extractSingleSource,
  extractFromMapData,
  extractFromFile,
  findMapFiles,
  extractBatch,
  sanitizePath,
}
