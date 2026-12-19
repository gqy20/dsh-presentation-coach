import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

// Minimal in-memory IndexedDB with fault injection: quota failures abort the
// transaction, so committed records must survive exactly as they were.
function fakeIndexedDB() {
  const data = new Map()
  const faults = { quota: false }
  const tick = queueMicrotask
  function request(run) {
    const req = { onsuccess: null, onerror: null, result: undefined }
    tick(() => { try { run(req) } catch (error) { req.error = error; req.onerror?.({ target: req }) } })
    return req
  }
  const db = {
    createObjectStore() {},
    transaction() {
      const tx = { oncomplete: null, onabort: null, error: null, aborted: false }
      const ops = []
      const settle = () => {
        tick(() => {
          if (tx.aborted) return
          if (faults.quota) {
            tx.error = new DOMException('quota exceeded', 'QuotaExceededError')
            tx.aborted = true
            tx.onabort?.()
            return
          }
          for (const op of ops) op()
          tx.oncomplete?.()
        })
      }
      tx.abort = () => { tx.aborted = true; tick(() => tx.onabort?.()) }
      tx.objectStore = () => ({
        get(key) {
          return request(req => { req.result = data.has(key) ? structuredClone(data.get(key)) : undefined; req.onsuccess?.() })
        },
        put(value, key) {
          const clone = structuredClone(value)
          ops.push(() => data.set(key, clone))
          settle()
          return request(req => { req.onsuccess?.() })
        },
        delete(key) {
          ops.push(() => data.delete(key))
          settle()
          return request(req => { req.onsuccess?.() })
        },
      })
      return tx
    },
  }
  globalThis.indexedDB = {
    open() {
      const req = { onupgradeneeded: null, onsuccess: null, onerror: null }
      tick(() => { req.result = db; req.onupgradeneeded?.(); tick(() => req.onsuccess?.()) })
      return req
    },
  }
  return { data, faults }
}

const { data, faults } = fakeIndexedDB()
async function moduleOf(path) {
  const { outputFiles } = await build({ entryPoints: ['src/' + path + '.ts'], bundle: true, platform: 'node', format: 'esm', write: false })
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
}
const formats = await moduleOf('workspace/formats')
const model = await moduleOf('studio/model')
// One bundle: separate bundles would duplicate class identities across modules.
async function bundleOf(contents) {
  const { outputFiles } = await build({ stdin: { contents, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, platform: 'node', format: 'esm', write: false })
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
}
const { DraftQueue, createProject, getProject, getCover, EditJournal } = await bundleOf(
  "export { DraftQueue } from './src/studio/actions'; export { createProject, getProject, getCover } from './src/studio/library';export { EditJournal } from './src/studio/journal'")

function deckOf(...titles) {
  return { name: '观测', theme: 'jade', pages: titles.map(t => ({ ...model.blank(t), body: t + ' 正文' })) }
}
function editPage(deck, index, diff) {
  const pages = [...deck.pages]
  pages[index] = { ...pages[index], ...diff }
  return { ...deck, pages }
}

test('素材跨页和版本按内容去重，重开与冲突恢复不丢图',async()=>{
  const draft=deckOf('图一','图二')
  const pic={data:'data:image/png;base64,abcd',ratio:2}
  draft.pages[0].picture=pic
  draft.assets={figure:{...pic}}
  const initial=await createProject(draft,'带图')
  const raw=data.get('studio:project:'+initial.id)
  assert.ok(!JSON.stringify(raw).includes('base64'))
  assert.equal(raw.data.draft.pages[0].picture.data,raw.data.versions[0].deck.assets.figure.data)
  assert.equal(data.get(raw.data.draft.assets.figure.data),pic.data)
  assert.deepEqual((await getProject(initial.id)).draft.pages[0].picture,pic)
  await assert.rejects(new DraftQueue({...initial,revision:0}).save(initial),error=>error.saved.draft.assets.figure.data===pic.data)
  data.delete(raw.data.draft.assets.figure.data)
  await assert.rejects(getProject(initial.id),/素材缺失/)
})

test('项目格式：旧裸记录可读，带版本信封往返，更新格式拒绝，损坏不猜测', () => {
  const legacy = model.project(deckOf('第一页'))
  const revived = formats.unpackProject(legacy)
  assert.equal(revived.draft.pages[0].title, '第一页')
  const packed = formats.packProject(revived)
  assert.equal(packed.format, formats.projectFormat)
  assert.equal(formats.unpackProject(packed).id, legacy.id)
  assert.throws(() => formats.unpackProject({ format: formats.projectFormat + 1, data: legacy }), /更新的插件版本/)
  assert.throws(() => formats.unpackProject({ format: 1, data: { id: 'x' } }), /损坏/)
  assert.throws(() => formats.unpackProject(undefined), /找不到项目/)
  assert.equal(formats.unpackProject(legacy).id, legacy.id, '读取不改写原记录')
  assert.throws(() => formats.checkReport({ id: 'r', lines: [], visits: [], format: formats.reportFormat + 1 }), /更新的插件版本/)
  assert.throws(() => formats.checkReport({ id: 'r' }), /损坏/)
  assert.ok(formats.checkReport({ id: 'r', lines: [], visits: [] }), '旧报告无版本字段仍可读取')
})

test('未保存日志：崩溃后能解出草稿，基底版本不符或损坏则视为不可用', () => {
  const draft = deckOf('改到一半')
  const journal = formats.packPending(3, draft)
  const back = formats.unpackPending(structuredClone(journal))
  assert.equal(back.base, 3)
  assert.equal(back.draft.pages[0].title, '改到一半')
  assert.ok(formats.sameDeck(back.draft, draft))
  assert.ok(!formats.sameDeck(back.draft, {...draft,footer:'none'}))
  assert.ok(!formats.sameDeck(back.draft, deckOf('改到一半')))
  assert.equal(formats.unpackPending({ format: 999, base: 3, draft }), undefined)
  assert.equal(formats.unpackPending({ format: 1, base: 3, draft: { pages: [] } }), undefined)
  assert.equal(formats.unpackPending(undefined), undefined)
})

test('合并：同一页两边都改时按选择保留，不同页各改均不丢失', () => {
  const saved = deckOf('甲', '乙', '丙')
  const local = editPage(editPage(saved, 0, { body: '本地改甲' }), 1, { body: '本地改乙' })
  saved.pages[1].body = '另一窗口改乙'
  saved.pages[2].body = '另一窗口改丙'
  const diffs = model.diffDecks(local, saved)
  assert.deepEqual(diffs.map(d => d.kind), ['changed', 'changed'])
  const merged = model.mergeDecks(local, saved, { [saved.pages[1].id]: 'saved' })
  assert.equal(merged.pages[0].body, '本地改甲')
  assert.equal(merged.pages[1].body, '另一窗口改乙')
  assert.equal(merged.pages[2].body, '另一窗口改丙')
  const keepLocal = model.mergeDecks(local, saved, {})
  assert.equal(keepLocal.pages[1].body, '本地改乙')
  assert.equal(keepLocal.pages[2].body, '另一窗口改丙')
})

test('合并：本地新增页跟随本地前邻，已保存独有页默认保留，超页数拒绝', () => {
  const saved = deckOf('甲', '乙')
  const local = structuredClone(saved)
  const extra = { ...model.blank('本地新增'), body: '新' }
  local.pages.splice(1, 0, extra)
  const removed = saved.pages[1]
  local.pages = local.pages.filter(p => p.id !== removed.id)
  const merged = model.mergeDecks(local, saved, { [removed.id]: 'saved' })
  assert.deepEqual(merged.pages.map(p => p.title), ['甲', '本地新增', '乙'])
  const dropped = model.mergeDecks(local, saved, { [removed.id]: 'local' })
  assert.deepEqual(dropped.pages.map(p => p.title), ['甲', '本地新增'])
  const huge = { name: 'x', theme: 'jade', pages: Array.from({ length: 101 }, (_, i) => model.blank('P' + i)) }
  assert.throws(() => model.mergeDecks(huge, saved, {}), /1 至 100 页/)
})

test('提交失败注入：配额不足时拒绝保存，已提交记录保持原样', async () => {
  const created = await createProject(deckOf('初始'))
  const key = 'studio:project:' + created.id
  const committed = structuredClone(data.get(key))
  faults.quota = true
  const edited = { ...created, draft: editPage(created.draft, 0, { title: '配额失败前的修改' }) }
  await assert.rejects(DraftQueue.prototype.save.call(new DraftQueue(created), edited), /quota/i)
  faults.quota = false
  assert.deepEqual(data.get(key), committed, '失败的提交不得改动已保存记录')
  const reopened = await getProject(created.id)
  assert.equal(reopened.draft.pages[0].title, '初始')
})

test('崩溃恢复：重开读到的是最后一次成功提交，未提交草稿可从日志找回', async () => {
  const created = await createProject(deckOf('已提交'))
  const queue = new DraftQueue(created)
  const committed = { ...created, draft: editPage(created.draft, 0, { title: '第二次提交' }) }
  await queue.save(committed)
  const journal = formats.packPending(queue.base, editPage(committed.draft, 0, { title: '崩溃前的未保存稿' }))
  data.set(formats.pendingKey(created.id), journal)
  const reopened = await getProject(created.id)
  assert.equal(reopened.draft.pages[0].title, '第二次提交')
  const pending = formats.unpackPending(data.get(formats.pendingKey(created.id)))
  assert.equal(pending.base, reopened.revision)
  assert.equal(pending.draft.pages[0].title, '崩溃前的未保存稿')
  assert.ok(!formats.sameDeck(pending.draft, reopened.draft))
})

test('双窗口：同页与异页并发修改均触发冲突，冲突携带已保存稿用于合并', async () => {
  const created = await createProject(deckOf('甲', '乙'))
  const windowA = new DraftQueue(created)
  const windowB = new DraftQueue(created)
  const editA = { ...created, draft: editPage(created.draft, 0, { title: 'A 改甲' }) }
  await windowA.save(editA)
  const editB = { ...created, draft: editPage(created.draft, 1, { title: 'B 改乙' }) }
  await assert.rejects(windowB.save(editB), e => {
    assert.equal(e.name, 'Error')
    assert.ok(e.saved, '冲突须携带已保存稿')
    assert.equal(e.saved.draft.pages[0].title, 'A 改甲')
    return true
  })
  const saved = (await getProject(created.id))
  const merged = { ...saved, draft: model.mergeDecks(editB.draft, saved.draft, {}, created.draft) }
  windowB.reset(saved.revision)
  await windowB.save(merged)
  const final = await getProject(created.id)
  assert.equal(final.draft.pages[0].title, 'A 改甲')
  assert.equal(final.draft.pages[1].title, 'B 改乙')
})

test('三方合并：两边都改同一页时列入决策，仅一方改动自动采纳', () => {
  const base = deckOf('甲', '乙')
  const local = editPage(editPage(base, 0, { body: '本地改甲' }), 1, { body: '本地也改乙' })
  const saved = editPage(editPage(base, 0, { body: '另一窗口改甲' }), 1, { body: '另一窗口改乙' })
  const both = model.diffDecks(local, saved, base)
  assert.deepEqual(both.map(d => d.kind), ['changed', 'changed'])
  const oneSided = editPage(base, 1, { body: '本地改乙' })
  const auto = model.diffDecks(oneSided, saved, base)
  assert.deepEqual(auto.map(d => d.id), [saved.pages[1].id], '甲页本地未动，自动采纳另一窗口的修改，无需决策')
  const merged = model.mergeDecks(oneSided, saved, {}, base)
  assert.equal(merged.pages[0].body, '另一窗口改甲')
  assert.equal(merged.pages[1].body, '本地改乙')
})

test('日志写入配额失败保留此前草稿，后续重试只记录最新内容',async()=>{
  const original=deckOf('第一页')
  original.pages[0].picture={data:'data:image/png;base64,abcd',ratio:1}
  const saved=await createProject(original)
  const journal=new EditJournal(saved.id)
  await journal.write(saved.revision,{...original,name:'首稿'})
  assert.equal(data.get(journal.key).draft.name,'首稿')
  assert.ok(!JSON.stringify(data.get(journal.key)).includes('base64'))
  faults.quota=true
  try{await assert.rejects(journal.write(saved.revision,{...original,name:'失败'}),/quota/i)}
  finally{faults.quota=false}
  assert.equal(data.get(journal.key).draft.name,'首稿')
  await Promise.all(Array.from({length:50},(_,i)=>journal.write(saved.revision,{...original,name:String(i)})))
  assert.equal(data.get(journal.key).draft.name,'49')
  assert.equal((await getProject(saved.id)).draft.name,original.name)
  await journal.clear()
  assert.equal(data.has(journal.key),false)
})

test('首页封面不读取其他页面的素材，也不改变原项目',async()=>{
  const draft=deckOf('封面','正文')
  draft.pages[0].picture={data:'data:image/png;base64,AAA',ratio:1}
  draft.pages[1].picture={data:'data:image/png;base64,BBB',ratio:1}
  const saved=await createProject(draft)
  const cover=await getCover(saved.id)
  assert.equal(cover.pages.length,2)
  assert.equal(cover.pages[0].picture.data,draft.pages[0].picture.data)
  assert.equal(cover.pages[1].picture,undefined)
  assert.equal((await getProject(saved.id)).draft.pages[1].picture.data,draft.pages[1].picture.data)
})
