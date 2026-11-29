import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')
const PROMPTS_DIR = path.join(ROOT_DIR, 'prompts')
const DEFAULT_OUT_PATH = path.join(ROOT_DIR, 'prompts-dist', 'prompts-bundle.json')
const SCHEMA_VERSION = 1

const REQUIRED_FILES = [
  '01. 보도자료자동제작/프롬프트.txt',
  '02. 카드뉴스자동제작/프롬프트.txt',
  '02. 카드뉴스자동제작/03. 시스템및세부규칙/시스템지침.txt',
  '04. 숏폼동영상자동제작/프롬프트.txt',
  '04. 숏폼동영상자동제작/움직이는배경동영상프롬프트.txt'
]

/**
 * 각 항목의 배열은 AND 조건이며, 파이프('|')는 OR 조건입니다.
 */
const REQUIRED_PLACEHOLDERS = {
  '01. 보도자료자동제작/프롬프트.txt': ['{기본정보}|{주요내용}'],
  '02. 카드뉴스자동제작/프롬프트.txt': ['{카드뉴스비율}', '{카드뉴스장수}', '{전체장수}', '{본문장수}', '{디자인유형정의}'],
  '02. 카드뉴스자동제작/03. 시스템및세부규칙/시스템지침.txt': ['{전체장수}', '{본문장수}', '{장면지속시간}'],
  '04. 숏폼동영상자동제작/프롬프트.txt': ['{장면지속시간}', '{카드뉴스데이터}'],
  '04. 숏폼동영상자동제작/움직이는배경동영상프롬프트.txt': ['{지속시간}']
}

function parseOutArg(argv) {
  const idx = argv.indexOf('--out')
  if (idx !== -1 && argv[idx + 1]) {
    return path.resolve(ROOT_DIR, argv[idx + 1])
  }
  const eqArg = argv.find((a) => a.startsWith('--out='))
  if (eqArg) {
    return path.resolve(ROOT_DIR, eqArg.slice('--out='.length))
  }
  return DEFAULT_OUT_PATH
}

function collectTxtFiles(dir, baseDir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  const collected = []
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      collected.push(...collectTxtFiles(fullPath, baseDir))
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.txt')) {
      const relPath = path.relative(baseDir, fullPath).split(path.sep).join('/')
      collected.push({ relPath, fullPath })
    }
  }
  return collected
}

function validateCollectedFiles(filesMap) {
  const errors = []

  for (const reqFile of REQUIRED_FILES) {
    const content = filesMap[reqFile]
    if (typeof content !== 'string' || !content.trim()) {
      errors.push(`필수 프롬프트 파일 누락 또는 빈 파일: ${reqFile}`)
      continue
    }
    const rules = REQUIRED_PLACEHOLDERS[reqFile] || []
    for (const rule of rules) {
      const variants = rule.split('|')
      const matched = variants.some((token) => content.includes(token))
      if (!matched) {
        errors.push(`필수 플레이스홀더 누락 (${reqFile}): ${variants.join(' 또는 ')}`)
      }
    }
  }

  for (const [relPath, content] of Object.entries(filesMap)) {
    if (!content.trim()) {
      errors.push(`빈 프롬프트 파일 발견: ${relPath}`)
    }
  }

  if (errors.length > 0) {
    throw new Error(`프롬프트 유효성 검증 실패:\n- ${errors.join('\n- ')}`)
  }
}

function main() {
  if (!fs.existsSync(PROMPTS_DIR)) {
    throw new Error(`prompts 폴더를 찾을 수 없습니다: ${PROMPTS_DIR}`)
  }

  const pkgPath = path.join(ROOT_DIR, 'package.json')
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  const minAppVersion = String(pkg.version || '1.1.0').trim()

  const fileEntries = collectTxtFiles(PROMPTS_DIR, PROMPTS_DIR)
  fileEntries.sort((a, b) => a.relPath.localeCompare(b.relPath, 'en'))

  const filesMap = {}
  const hash = crypto.createHash('sha256')

  for (const { relPath, fullPath } of fileEntries) {
    const normalized = fs.readFileSync(fullPath, 'utf8').replace(/\r\n/g, '\n')
    filesMap[relPath] = normalized
    hash.update(relPath, 'utf8')
    hash.update('\0', 'utf8')
    hash.update(normalized, 'utf8')
    hash.update('\0', 'utf8')
  }

  validateCollectedFiles(filesMap)

  const contentHash = hash.digest('hex')
  const now = new Date()
  const dateTag = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, '0'),
    String(now.getUTCDate()).padStart(2, '0')
  ].join('.')
  const version = `${dateTag}-${contentHash.slice(0, 8)}`

  const bundle = {
    schemaVersion: SCHEMA_VERSION,
    minAppVersion,
    version,
    generatedAt: now.toISOString(),
    contentHash,
    fileCount: fileEntries.length,
    files: filesMap
  }

  const outPath = parseOutArg(process.argv.slice(2))
  const outDir = path.dirname(outPath)
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), 'utf8')
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8')

  console.log(`[build:prompts] Generated ${outPath}`)
  console.log(`[build:prompts] files=${bundle.fileCount}, version=${bundle.version}, hash=${bundle.contentHash}`)
}

main()

