import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'

const run = promisify(execFile)
const powershell = join(process.env.SystemRoot ?? 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe')
function script(name: string) {
  if (process.platform !== 'win32') throw new Error('此功能需要 Windows 桌面端')
  return ['-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', join(__dirname, name)]
}

export async function importSlides(bytes: Buffer, format: string | null) {
  if (!format || !['pptx','ppt','pptm','ppsx'].includes(format)) throw new Error('请选择 PPTX 或 PPT')
  const directory = await mkdtemp(join(tmpdir(), 'dsh-coach-'))
  try {
    const source = join(directory, 'input.' + format)
    await writeFile(source, bytes)
    try {
      await run(powershell, [...script('import-powerpoint.ps1'), '-Source', source, '-Destination', directory],
        {windowsHide:true, timeout:120000})
    } catch { throw new Error('PowerPoint 未能打开课件。请确认已安装桌面版 PowerPoint，且课件可正常打开。') }
    const pdf = await readFile(join(directory, 'slides.pdf'))
    const notes: string[] = JSON.parse(await readFile(join(directory, 'notes.json'), 'utf8'))
    return { pdf:pdf.toString('base64'), notes }
  } finally { await rm(directory, {recursive:true, force:true, maxRetries:3, retryDelay:100}) }
}
