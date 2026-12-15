import {parseArgs} from 'node:util'
import {readFileSync,writeFileSync,globSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {averageRuns,compareRuns,loadBaseline,renderSummary} from './live-metrics.mjs'

const {values}=parseArgs({options:{out:{type:'string'},baseline:{type:'string'}}})
if(!values.out)throw Error('需指定 --out <测试目录>')
const dir=resolve(values.out)
const runs=globSync(join(dir,'run-*','metrics.json')).map(file=>JSON.parse(readFileSync(file,'utf8')))
if(!runs.length)throw Error('目录中没有 run-*/metrics.json')
const comparison=values.baseline?compareRuns(runs,loadBaseline(values.baseline)):null
const report=renderSummary(runs,comparison,{build:runs[0].build,scenario:runs[0].scenario})
writeFileSync(join(dir,'summary.json'),JSON.stringify({scenario:runs[0].scenario,build:runs[0].build,
  average:averageRuns(runs),comparison,runs},null,2)+'\n')
writeFileSync(join(dir,'report.md'),report)
console.log(report)
