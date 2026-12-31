import {test} from 'node:test'
import assert from 'node:assert/strict'
import {groups,session,extract,ready,changePage,invalidate,matches} from './workspace.js'

test('editing a reviewed page preserves other reviews and manual case details',()=>{
  const s=session()
  const pages=[{text:'प्रकरण क्रमांक क-१/०२',reviewed:true},{text:'आवेदक: राम',reviewed:true}]
  s.docs=[{kind:'IA',pages}]
  extract(s)
  assert.equal(s.details.number,'क-१/०२')
  assert.equal(s.details.applicant,'राम')
  assert.ok(ready(s))
  s.details.number='custom'
  s.manual.add('number')
  s.checkpoint={facts:'a',research:'b',reasoning:{},ordersheet:'c'}
  changePage(s,pages[0],'संशोधन')
  assert.equal(s.details.number,'custom')
  assert.ok(!ready(s))
  assert.ok(pages[1].reviewed)
  assert.deepEqual(s.checkpoint,{})
  s.query='राम'
  assert.equal(matches(s)[0].page,1)
  s.query='संशोधन'
  assert.equal(matches(s).length,0)
})
test('previous orders are optional and editing them invalidates the draft',()=>{
  const s=session()
  s.details.number='1'
  s.docs=[{kind:'IA',pages:[{text:'आवेदन',reviewed:true}]}]
  assert.ok(ready(s))
  assert.match(groups.prior_os,/Previous Ordersheets/)
  const page={text:'निर्देश',reviewed:false}
  s.docs.push({kind:'prior_os',pages:[page]})
  assert.ok(!ready(s))
  page.reviewed=true
  assert.ok(ready(s))
  s.checkpoint={facts:'draft',ordersheet:'draft'}
  changePage(s,page,'बदला निर्देश')
  assert.deepEqual(s.checkpoint,{})
  assert.equal(s.entry,'draft')
  assert.ok(!ready(s))
})

test('online mode requires a key and keeps it out of case data', async()=>{
  const {providerHeaders}=await import('./workspace.js')
  assert.throws(()=>providerHeaders('ocr',{online:true,key:' '}),/API key/)
  assert.deepEqual(providerHeaders('pdf',{online:true,key:'secret'}),{})
  assert.throws(()=>providerHeaders('run'),/API key/)
  assert.equal(providerHeaders('run',{online:true,key:'secret'}).Authorization,'Bearer secret')
})
