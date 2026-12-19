// PowerPoint itself must recognize every transition and the click animation we
// write into PPTX. Runs on a Windows runner with Office and needs no private
// example decks, so CI can execute it without the layout corpus.
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {renderPptx} from '../workspace-assets/studio.js'
import {transitionProbe} from './transitions-probe.mjs'

if(process.platform!=='win32')throw Error('需要 Windows 与 PowerPoint')
await mkdir('.build-tmp',{recursive:true})
const output=await mkdtemp(resolve('.build-tmp','transitions-'))
const probe=transitionProbe()
await writeFile(resolve(output,'transitions.pptx'),new Uint8Array(await renderPptx(probe.deck)))
await writeFile(resolve(output,'expectations.json'),JSON.stringify(probe.expectations))
console.log('Transition probe',output)
execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',resolve('scripts/check-powerpoint.ps1'),output],{stdio:'inherit',windowsHide:true})
