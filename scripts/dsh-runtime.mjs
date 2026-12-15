import { existsSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const themePackage = '@deepseek-ai/dsh-client-ui-theme'
// DSH inlines CSS modules as string literals. 0.1.x emitted double-quoted
// strings; 0.2.2 emits template literals; 0.3.0 wraps CSS Modules in
// `"path.css":{text:context=>...}` (including `+ context.asset(...) +` chunks),
// so legacy and modern formats must both match.
const quotedCss = String.raw`(["'\x60])((?:\\.|(?!\1)[\s\S])*?)\1`
const cssModulePattern = new RegExp(String.raw`var \w+_css_default\s*=\s*${quotedCss};`, 'g')
const allCssModulePattern = new RegExp(String.raw`(?:var \w+_css_default|const css(?:\$\d+)?)\s*=\s*${quotedCss};`, 'g')
const modernCssHeaderPattern = /"[^"]+\.css"\s*:\s*\{\s*text\s*:\s*\w+\s*=>\s*/g

function readBalancedString(source, start) {
  const quote = source[start]
  let index = start + 1
  while (index < source.length) {
    if (source[index] === '\\') {
      index += 2
      continue
    }
    if (source[index] === quote) return index + 1
    index += 1
  }
  return source.length
}

function readBalancedParens(source, start) {
  let depth = 1
  let index = start + 1
  while (index < source.length && depth > 0) {
    const ch = source[index]
    if (ch === '"' || ch === "'" || ch === '`') {
      index = readBalancedString(source, index)
    } else {
      if (ch === '(') depth += 1
      else if (ch === ')') depth -= 1
      index += 1
    }
  }
  return index
}

function extractModernCssModules(source) {
  const chunks = []
  for (const match of source.matchAll(modernCssHeaderPattern)) {
    let index = match.index + match[0].length
    let css = ''
    while (index < source.length) {
      while (index < source.length && /\s/.test(source[index])) index += 1
      if (source[index] !== '`') break
      const end = readBalancedString(source, index)
      css += source
        .slice(index + 1, end - 1)
        .replaceAll('\\`', '`')
        .replaceAll('\\$', '$')
        .replaceAll('\\\\', '\\')
      index = end
      while (index < source.length && /\s/.test(source[index])) index += 1
      if (source[index] !== '+') break
      index += 1
      while (index < source.length && /\s/.test(source[index])) index += 1
      while (index < source.length && source[index] !== '+' && source[index] !== '}') {
        const ch = source[index]
        if (ch === '"' || ch === "'" || ch === '`') index = readBalancedString(source, index)
        else if (ch === '(') index = readBalancedParens(source, index)
        else index += 1
      }
      css += 'about:blank'
      if (source[index] !== '+') break
      index += 1
    }
    if (css.length > 0) chunks.push(css)
  }
  return chunks
}

function extractCssModules(source, pattern) {
  const legacy = [...source.matchAll(pattern)].map((match) =>
    match[2].replaceAll('\\"', '"').replaceAll("\\'", "'").replaceAll('\\`', '`').replaceAll('\\\\', '\\'),
  )
  const modern = extractModernCssModules(source)
  return [...legacy, ...modern].join('\n')
}

export const REQUIRED_RUNTIME_PATHS = [
  'node_modules/@deepseek-ai/dsh-web-frontend/dist/assets',
  'node_modules/@deepseek-ai/dsh-client-ui-theme/lib/client.js',
  'node_modules/@deepseek-ai/dsh-client-ui-sidebar/lib/client.js',
]

export function isDshRuntime(dsh) {
  return REQUIRED_RUNTIME_PATHS.every((path) => existsSync(join(dsh, path)))
}

/** Version of the DSH client the fixture renders against (web frontend, else runtime root). */
export async function readDshRuntimeVersion(dsh) {
  for (const candidate of [join(dsh, 'node_modules', '@deepseek-ai', 'dsh-web-frontend', 'package.json'), join(dsh, 'package.json')]) {
    if (!existsSync(candidate)) continue
    const packageJson = JSON.parse(await readFile(candidate, 'utf8'))
    if (typeof packageJson.version === 'string') return packageJson.version
  }
  return undefined
}

export function resolveDshPackage(name, requestedPackage) {
  if (requestedPackage === undefined) return dirname(require.resolve(`${name}/package.json`))
  const requestedPath = isAbsolute(requestedPackage) ? requestedPackage : resolve(process.cwd(), requestedPackage)
  const baseRoot = requestedPackage.endsWith('package.json') ? dirname(requestedPath) : requestedPath
  return join(dirname(dirname(baseRoot)), name)
}

export async function readDshPackageFile(name, file, requestedPackage) {
  return readFile(join(resolveDshPackage(name, requestedPackage), file), 'utf8')
}

export async function readDshClientDeclarations(name, requestedPackage) {
  const packageRoot = resolveDshPackage(name, requestedPackage)
  const packageJson = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))
  const clientExport = packageJson.exports?.['./client']
  const declarationFile = typeof clientExport === 'object' ? clientExport?.types : undefined
  if (typeof declarationFile !== 'string') {
    throw new Error(`${name} does not publish a ./client type declaration`)
  }
  const path = join(packageRoot, declarationFile)
  return { path, text: await readFile(path, 'utf8') }
}

export async function readDshFrontendCss(dsh) {
  const assets = join(dsh, 'node_modules', '@deepseek-ai', 'dsh-web-frontend', 'dist', 'assets')
  const files = (await readdir(assets)).filter((file) => file.endsWith('.css')).sort()
  const styles = await Promise.all(files.map((file) => readFile(join(assets, file), 'utf8')))
  return styles.join('\n')
}

/** Inline CSS modules a client bundle injects as `const css = "…"` strings. */
export async function readDshBundleCss(dsh, packageName) {
  for (const candidate of [join(dsh, 'node_modules', packageName, 'lib', 'client.js'), join(dsh, 'node_modules', packageName, 'client', 'client.js')]) {
    if (!existsSync(candidate)) continue
    const text = await readFile(candidate, 'utf8')
    return extractCssModules(text, allCssModulePattern)
  }
  throw new Error(`plugin CSS not found: ${packageName}`)
}

export async function readDshThemeBaseCss(dsh) {
  const client = await readFile(join(dsh, 'node_modules', themePackage, 'lib', 'client.js'), 'utf8')
  return extractCssModules(client, cssModulePattern)
}
