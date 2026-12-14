import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { channel } from './release-channel.mjs'

// Only level-two version headings delimit entries. Never interpolate the log into shell code.
export function entry(text, version) {
  const entries = new Map()
  let current
  let fence
  for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (marker?.startsWith(fence) && marker === line.trim()) fence = undefined
    } else if (marker) {
      fence = marker
    } else if (/^ {0,3}##(?:\s|$)/.test(line)) {
      const heading = /^## \[([^\]]+)\](?: - (\d{4}-\d\d-\d\d))?$/.exec(line.trim())
      if (!heading) throw Error('更新日志版本标题格式错误：' + line)
      const key = heading[1]
      if (key !== 'Unreleased') channel(key, 'v' + key)
      if (entries.has(key)) throw Error('更新日志版本重复：' + key)
      current = []
      entries.set(key, current)
      continue
    }
    current?.push(line)
  }
  if (fence) throw Error('更新日志中有未闭合的代码块')
  if (!entries.has(version) || version === 'Unreleased') throw Error('更新日志缺少版本 ' + version)
  const body = entries.get(version).join('\n').replace(/<!--[\s\S]*?-->/g, '').trim()
  if (!/^[-*] +\S/m.test(body)) throw Error('更新日志需要至少一条变更：' + version)
  return body
}

export function releaseNotes(text, pkg, tag) {
  const distTag = channel(pkg.version, tag)
  const changes = entry(text, pkg.version)
  const install = distTag === 'latest'
    ? '在 DeepSeek Harness 的「插件 → 添加插件」中选择 npm 官方源，输入 `' + pkg.name + '`。'
    : '这是预发布版本。请下载本页的 `.tgz`，在 DeepSeek Harness 的「插件 → 添加插件」中选择该文件。'
  return [
    '## ' + pkg.name + ' · ' + tag, changes,
    '### 安装与校验', install,
    '指定版本安装：`' + pkg.name + '@' + pkg.version + '`。npm 分发标签为 `' + distTag + '`。',
    '本页附带安装包和 `SHA256SUMS`。安装前可用 SHA-256 核对下载文件。'
  ].join('\n\n') + '\n'
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
  const pkg = JSON.parse(read('package.json'))
  process.stdout.write(releaseNotes(read('CHANGELOG.md'), pkg, process.argv[2] ?? 'v' + pkg.version))
}
