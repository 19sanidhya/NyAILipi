import {test} from 'node:test'
import assert from 'node:assert/strict'
import {chromium} from 'playwright'

test('Chrome session, reviewed inputs, revision and export',{skip:!process.env.UI_TEST},async t=>{
  const browser=await chromium.launch({channel:'chrome',timeout:8000,headless:true})
  t.after(async()=>{await page.close();await browser.close()})
  const page=await browser.newPage()
  page.setDefaultTimeout(4000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e)})
  page.on('console',msg=>{if(msg.type()==='error')console.error(msg.text())})
  await page.goto('http://127.0.0.1:8772/')
  const button=name=>page.getByRole('button',{name}).first()
  await button(/Create new/).click()
  await button(/Processing/).click()
  await page.getByLabel(/OpenAI API key/).fill('synthetic-test-key')
  await button(/Done/).click()
  const upload=async(name)=>{
    const chooser=page.waitForEvent('filechooser',{timeout:4000})
    await button(/Add/).click()
    await (await chooser).setFiles({name,mimeType:'text/plain',buffer:Buffer.from('प्रकरण क्रमांक A/32\nआवेदक: राम')})
  }
  for(const width of [1440,900,720]){
    await page.setViewportSize({width,height:850})
    const left=await page.locator('#documents').boundingBox()
    const right=await page.locator('#order').boundingBox()
    assert.ok(left.x+left.width<right.x && Math.abs(left.y-right.y)<2)
    assert.ok(right.x+right.width<=width)
  }
  await page.setViewportSize({width:1280,height:900})
  await upload('IA.txt')
  await button(/^Transcribe/).click()
  await button(/^Review page/).click()
  assert.equal(await page.locator('input[required]').first().inputValue(),'A/32')
  await button(/^Replies/).click()
  await upload('duplicate.txt')
  await page.getByRole('alert').getByText(/Duplicate/).or(page.getByText(/Duplicate/)).first().waitFor()
  await button(/^Previous Ordersheets/).click()
  const picker=page.waitForEvent('filechooser')
  await button(/Add/).click()
  const files=await picker
  assert.ok(files.isMultiple())
  await files.setFiles([1,2].map(n=>({name:'prior'+n+'.txt',mimeType:'text/plain',buffer:Buffer.from('निर्देश '+n)})))
  for(const name of ['prior1.txt','prior2.txt']){
    await button(name).click()
    await button(/^Transcribe/).click()
    await button(/^Review page/).click()
  }
  const draft={ordersheet:'मसौदा\nआवेदन स्वीकार।'}
  const calls=[]
  await page.route('**/run',async route=>{
    const req=route.request().postDataJSON()
    calls.push(req)
    const checkpoint=req.entry==='revision'?{...draft,ordersheet:'संशोधित मसौदा'}:draft
    await route.fulfill({body:JSON.stringify({stage:'',checkpoint})+'\n'})
  })
  await button(/Generate draft/).click()
  await page.locator('.paper').waitFor()
  assert.ok(calls[0].documents[0].pages[0].reviewed)
  assert.deepEqual(calls[0].documents.map(d=>d.kind),['IA','prior_os','prior_os'])
  page.once('dialog',d=>d.accept('संशोधित करें'))
  await button(/General note/).click()
  await button(/Revise draft/).click()
  await button(/Discard/).waitFor()
  assert.ok(await button(/Copy/).isDisabled())
  await button(/Discard/).click()
  await button(/Revise draft/).click()
  await button(/Accept/).click()
  assert.equal(await page.locator('.paper').innerText(),'संशोधित मसौदा')
  const download=page.waitForEvent('download',{timeout:4000})
  await button(/Download DOCX/).click()
  assert.equal((await download).suggestedFilename(),'ordersheet.docx')
  assert.deepEqual(errors,[])
})

test('online OCR uses the supplied key only for processing', {skip:!process.env.UI_TEST}, async t=>{
  const browser=await chromium.launch({channel:'chrome',headless:true})
  t.after(()=>browser.close())
  const page=await browser.newPage()
  page.setDefaultTimeout(5000)
  const button=name=>page.getByRole('button',{name}).first()
  const requests=[]
  await page.route('**/ocr',async route=>{
    requests.push(route.request().headers())
    await route.fulfill({json:{text:'प्रकरण क्रमांक A/32'}})
  })
  await page.goto('http://127.0.0.1:8772/')
  await button(/Create new/).click()
  await button(/Processing/).click()
  assert.ok(await page.getByLabel(/OpenAI API key/).isVisible())
  await button(/Done/).click()
  const chooser=page.waitForEvent('filechooser')
  await button(/Add/).click()
  await (await chooser).setFiles('assets/nyailipi-logo.png')
  await button(/^Transcribe/).click()
  await page.getByRole('alert').getByText(/API key/).or(page.getByText(/Enter an OpenAI API key/)).first().waitFor()
  assert.equal(requests.length,0)
  await button(/Processing/).click()
  await page.getByLabel(/OpenAI API key/).fill('synthetic-test-key')
  await button(/Done/).click()
  await button(/^Retry/).click()
  await button(/^Review page/).click()
  assert.equal(requests[0].authorization,'Bearer synthetic-test-key')
  assert.equal(requests[0]['x-provider'],'openai')
  await page.route('**/run',async route=>{
    requests.push(route.request().headers())
    assert.ok(!route.request().postData().includes('synthetic-test-key'))
    await route.fulfill({body:JSON.stringify({stage:'',checkpoint:{ordersheet:'मसौदा'}})+'\n'})
  })
  await button(/^Generate draft/).click()
  await page.locator('.paper').waitFor()
  assert.equal(requests[1].authorization,'Bearer synthetic-test-key')
})
