import {h,render,Component} from '/preact.js'
import htm from '/htm.js'
import {Editor} from './editor.js'
import {session,groups,fields,ready,changePage,extract,invalidate,matches,
  readFile,media,stream,post} from './workspace.js'
const html=htm.bind(h)
const status={uploaded:'Uploaded (अपलोड हुआ)', running:'Transcribing (लिप्यंतरण जारी)',
  pending:'Pending review (समीक्षा लंबित)', failed:'Failed (विफल)', reviewed:'Reviewed (समीक्षित)'}
const accept='.pdf,.png,.jpg,.jpeg,.webp,.txt'
function dispose(doc){
  for(const p of doc.pages) if(p.image?.startsWith('blob:')) URL.revokeObjectURL(p.image)
}

class App extends Component {
  s=session()
  provider={key:''}
  started=false
  version=0
  refresh=()=>this.forceUpdate()
  componentDidMount(){
    window.onbeforeunload=e=>{
      if(this.started){e.preventDefault();e.returnValue=true}
    }
    window.addEventListener('pagehide',()=>{if(this.s.busy)this.stop()})
  }
  reset(){
    if(this.started && !confirm('Clear this case and all edits? (वर्तमान प्रकरण और सभी परिवर्तन हटाएँ?)')) return
    this.s.docs.forEach(dispose)
    this.s=session()
    this.provider={key:''}
    this.started=true
    this.refresh()
  }
  async task(work){
    const s=this.s
    if(s.busy) return
    const token=crypto.randomUUID()
    s.busy=token
    s.error=''
    this.refresh()
    try {await work(token)}
    catch(e){if(s.busy===token && !s.stopping){s.error=e.message;s.runError=!!s.running}}
    finally {
      if(s.busy===token && !s.stopping){
        s.busy=false
        s.running=''
        this.refresh()
      }
    }
  }
  async stop(){
    const s=this.s, token=s.busy
    if(!token) return
    s.stopping=true
    try {await post('stop','',token)}
    catch {s.error='Stop failed (रोकना विफल)';return}
    finally {s.stopping=false;this.refresh()}
    if(s.busy===token){
      for(const d of s.docs) for(const p of d.pages) if(p.status==='running') p.status='uploaded'
      s.busy=false
      s.running=''
      this.refresh()
    }
  }
  show(doc,page=0){
    Object.assign(this.s,{current:doc,page,group:doc?.kind || this.s.group})
    this.refresh()
  }
  changed(){
    invalidate(this.s)
    extract(this.s)
    this.s.query=''
    this.refresh()
  }
  upload(kind,old){
    const s=this.s
    const input=document.createElement('input')
    input.type='file'
    input.accept=accept
    input.multiple=!old && ['reply','rd','prior_os'].includes(kind)
    input.onchange=()=>this.task(async token=>{
      const errors=[]
      for(const file of input.files){
        if(s.busy!==token||s.stopping)return
        try {
          const doc=await readFile(file,s.docs,token)
          if(s.busy!==token||s.stopping){dispose(doc);return}
          Object.assign(doc,{kind,type:old?.type || ''})
          if(old){dispose(old);s.docs.splice(s.docs.indexOf(old),1,doc)}
          else s.docs.push(doc)
          const order=Object.keys(groups)
          s.docs.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind))
          this.show(doc)
          this.changed()
        }catch(e){errors.push(file.name+' · '+e.message)}
      }
      if(s.busy===token)s.error=errors.join('\n')
    })
    input.click()
  }
  remove(doc){
    dispose(doc)
    this.s.docs.splice(this.s.docs.indexOf(doc),1)
    this.show(this.s.docs.find(d=>d.kind===doc.kind))
    this.changed()
  }
  transcribe(doc,pages){
    const s=this.s
    this.task(async token=>{
      let failure
      for(const p of pages){
        if(p.reviewed || p.status==='pending') continue
        p.status='running'
        this.refresh()
        try{
          let text=p.source
          if(!text?.trim()){
            if(!p.image)throw Error()
            const blob=await (await fetch(p.image)).blob()
            if(s.busy!==token||s.stopping)return
            text=(await media('ocr',blob,token,this.provider)).text
          }
          if(s.busy!==token||s.stopping)return
          p.original=text
          changePage(s,p,text)
          p.revision=(p.revision||0)+1
        }catch(e){
          failure=e.message
          if(s.busy!==token||s.stopping)return
          p.status='failed'
        }
      }
      if(pages.some(p=>p.status==='failed'))s.error=(failure || '')+' · Retry or enter text manually (पुनः प्रयास करें या पाठ दर्ज करें)'
    })
  }
  jump(delta){
    const s=this.s,hits=matches(s)
    if(!hits.length){this.refresh();return}
    s.hit=(s.hit+delta+hits.length)%hits.length
    const {doc,page}=hits[s.hit]
    this.show(doc,page)
    requestAnimationFrame(()=>document.querySelector('mark.active')?.scrollIntoView({block:'center'}))
  }
  review(){
    const s=this.s,d=s.current,p=d?.pages[s.page]
    if(!p)return null
    const edit=text=>{changePage(s,p,text);this.refresh()}
    const hits=matches(s)
    const parts=[]
    let start=0
    hits.forEach((hit,i)=>{
      if(hit.doc===d && hit.page===s.page){
        const end=hit.i+s.query.trim().length
        parts.push(p.text.slice(start,hit.i),html`<mark class=${i===s.hit?'active':''}>${p.text.slice(hit.i,end)}</mark>`)
        start=end
      }
    })
    const action=cmd=>{this.area.focus();document.execCommand(cmd)}
    return html`<div class="row">
      <button disabled=${!s.page} onClick=${()=>this.show(d,s.page-1)}>‹</button>
      Page (पृष्ठ) ${s.page+1} / ${d.pages.length}
      <button disabled=${s.page===d.pages.length-1} onClick=${()=>this.show(d,s.page+1)}>›</button>
      <span>${status[p.reviewed?'reviewed':p.status]}</span>
      <button class="button export" disabled=${!d.pages.some(x=>['uploaded','failed'].includes(x.status))}
        onClick=${()=>this.transcribe(d,d.pages)}>${p.status==='failed'?'Retry (पुनः प्रयास)':'Transcribe (लिप्यंतरण)'}</button>
    </div>
    <div class="pages"><div class="source">${p.image?html`<img src=${p.image} alt="Original (मूल)"/>`:p.source}</div>
    <div><div class="tools"><button onClick=${()=>action('undo')}>↶</button><button onClick=${()=>action('redo')}>↷</button>
      <button disabled=${p.status==='uploaded'} onClick=${()=>edit(p.original)}>Reset (मूल पाठ)</button></div>
      <textarea key=${d.hash+'-'+s.page+'-'+p.revision} ref=${el=>this.area=el} disabled=${['uploaded','running'].includes(p.status)}
        aria-label="Transcription (लिप्यंतरण)" value=${p.text} onInput=${e=>edit(e.target.value)}></textarea>
    </div></div>
    ${parts.length?html`<div class="source results">${parts}${p.text.slice(start)}</div>`:null}
    <div class="row"><button disabled=${p.reviewed||!p.text.trim()} onClick=${()=>{p.reviewed=true;this.refresh()}}>Review page (पृष्ठ समीक्षित)</button>
      <button disabled=${d.pages.some(x=>!x.text.trim())||d.pages.every(x=>x.reviewed)}
      onClick=${()=>{d.pages.forEach(x=>x.reviewed=true);this.refresh()}}>Mark all pages reviewed (सभी पृष्ठ समीक्षित)</button></div>`
  }
  documents(){
    const s=this.s
    const kind=s.group || 'IA', docs=s.docs.filter(d=>d.kind===kind)
    const tabs={IA:'IA (आवेदन) *',plaint:'Plaint (वादपत्र)',reply:'Replies (उत्तर)',rd:'Other (संबंधित)',prior_os:groups.prior_os}
    return html`<section class="source-panel" id="documents">
      <div class="panel-heading"><div><span class="section-number">01</span>
        <h2>Source documents (दस्तावेज़)</h2><span class="count">${s.docs.length}</span></div></div>
      <nav class="document-tabs" aria-label="Documents">${Object.entries(tabs).map(([key,title])=>{
        const files=s.docs.filter(d=>d.kind===key)
        const reviewed=files.length && files.every(d=>d.pages.every(p=>p.reviewed))
        return html`<button class=${key===kind?'selected':''} aria-pressed=${key===kind}
          onClick=${()=>{s.group=key;this.show(files[0])}}>
          <span>${title}</span><small class=${reviewed?'present':''}>${reviewed?'✓ ':''}${files.length || '—'}</small></button>`
      })}</nav>
      <div class="card doc-body"><div class="group"><div class="row"><strong>${groups[kind]}${kind==='IA'?' *':''}</strong>
        ${!docs.length||['reply','rd','prior_os'].includes(kind)?html`<button onClick=${()=>this.upload(kind)}>+ Add (जोड़ें)</button>`:null}</div>
        ${docs.map(d=>html`<div class="row file"><button class=${s.current===d?'selected':''} onClick=${()=>this.show(d)}>${d.name}</button>
          ${d.pages.filter(p=>p.reviewed).length}/${d.pages.length}
          ${status[d.pages.every(p=>p.reviewed)?'reviewed':['running','failed','uploaded','pending'].find(k=>d.pages.some(p=>p.status===k))]}
          <button onClick=${()=>this.upload(kind,d)}>Replace (बदलें)</button><button onClick=${()=>this.remove(d)}>Remove (हटाएँ)</button>
          ${kind==='rd'?html`<input placeholder="Type, optional (प्रकार, वैकल्पिक)" value=${d.type} onInput=${e=>{d.type=e.target.value;this.changed()}}/>`:null}</div>`)}
      </div>
    ${s.docs.length?html`<div class="row"><input type="search" placeholder="Search reviewed pages (खोजें)" value=${s.query}
      onInput=${e=>{s.query=e.target.value;s.hit=0;this.jump(0)}}/>
      ${matches(s).length} <button onClick=${()=>this.jump(-1)}>↑</button><button onClick=${()=>this.jump(1)}>↓</button></div>`:null}
    ${docs.length?this.review():html`<button class="upload-zone" onClick=${()=>this.upload(kind)}>
      <svg><use href="#i-upload"/></svg><strong>Upload document (दस्तावेज़ जोड़ें)</strong>
      <span>PDF · JPG · PNG · WebP · TXT</span></button>`}</div></section>`
  }
  run(){
    const s=this.s
    this.task(async token=>{
      const documents=s.docs.map(d=>({kind:d.kind,type:d.type,pages:d.pages.map(({text,reviewed})=>({text,reviewed}))}))
      const request={documents,details:s.details,instructions:s.instructions,
        entry:s.entry,revision:s.revising?{draft:s.saved.text,notes:s.notes}:undefined}
      s.runError=false;s.running=s.entry
      this.refresh()
      await stream(request,token,event=>{
        if(s.busy!==token||s.stopping)return
        s.checkpoint=event.checkpoint
        s.entry=s.running=event.stage
        s.answer=''
        if(!s.entry && !s.revising)this.version++
        if(!s.entry && s.revising)s.addressed=s.notes.map(()=>true)
        this.refresh()
      },this.provider)
    })
  }
  bridge(){
    const s=this.s
    const label=s.running?'Processing…':s.runError?'Retry stage':
      !s.entry?'Draft ready':s.entry==='draft'?'Generate draft':'Continue'
    const hint=s.running?'प्रक्रिया जारी':s.runError?'पुनः प्रयास':
      !s.entry?'मसौदा तैयार':s.entry==='draft'?'मसौदा तैयार करें':'आगे बढ़ें'
    return html`<section class="bridge">
      <button class=${s.running?'draft-arrow is-loading':'draft-arrow'} aria-label=${label+' ('+hint+')'}
        disabled=${!s.entry||!ready(s)} onClick=${()=>this.run()}>
        <svg class="draft-arrow-shape" viewBox="0 0 64 48" aria-hidden="true">
          <path class="arrow-track" d="M6 16H34V5L58 24L34 43V32H6Z"/>
          <path class="arrow-loading" d="M6 16H34V5L58 24L34 43V32H6Z" pathLength="100"/>
        </svg>
      </button><span class="draft-arrow-label">${label}</span><small>${hint}</small>
    </section>`
  }
  workflow(){
    const s=this.s,c=s.checkpoint
    return html`<details><summary>Judge’s instructions (न्यायाधीश के निर्देश)</summary>
      <textarea value=${s.instructions} onInput=${e=>{s.instructions=e.target.value;invalidate(s);this.refresh()}}></textarea></details>
      <p class="step">This draft uses the documents you review. Check all facts and legal citations independently before use.</p>`
  }
  note(quote='',offset=null){
    const text=prompt('Note (टिप्पणी)')
    if(text?.trim())this.s.notes.push({quote,offset,text})
    this.refresh()
  }
  revise(){
    const s=this.s
    s.saved={checkpoint:s.checkpoint,text:this.editor.text()}
    s.revising=true
    s.entry='revision'
    this.run()
  }
  resolve(accept){
    const s=this.s
    if(accept){
      s.notes=s.notes.filter((_,i)=>!s.addressed[i])
      delete s.checkpoint.revision
      this.version++
    }else s.checkpoint=s.saved.checkpoint
    Object.assign(s,{saved:null,entry:'',revising:false,error:'',answer:''})
    this.refresh()
  }
  draft(){
    const s=this.s,c=s.checkpoint
    if(!c.ordersheet&&!s.saved)return null
    const preview=s.revising&&!s.entry
    return html`<h2>Draft order (आदेश का मसौदा)</h2>
    <div hidden=${!!preview}><${Editor} key=${this.version} text=${s.saved?.text||c.ordersheet} locked=${!!s.busy||!!s.revising}
      register=${el=>this.editor=el} note=${(q,i)=>this.note(q,i)}/></div>
    ${preview?html`<div class="paper">${Diff.diffWordsWithSpace(s.saved.text,c.ordersheet).map(part=>
      part.added?html`<ins>${part.value}</ins>`:part.removed?html`<del>${part.value}</del>`:part.value)}</div>
      <button class="button export" onClick=${()=>this.resolve(true)}>Accept (स्वीकार करें)</button>`:null}
    ${s.revising?html`<button onClick=${()=>this.resolve(false)}>Discard (अस्वीकार करें)</button>`:null}
    ${s.notes.map((n,i)=>html`<article>${preview?html`<label><input type="checkbox" checked=${s.addressed[i]}
        onChange=${e=>{s.addressed[i]=e.target.checked;this.refresh()}}/> Addressed (निराकृत)</label>`:null}${n.quote?html`<blockquote>${n.quote}</blockquote>`:null}
      <textarea disabled=${!!s.revising} value=${n.text} onInput=${e=>{n.text=e.target.value;this.refresh()}}></textarea>
      <button disabled=${!!s.revising} onClick=${()=>{s.notes.splice(i,1);this.refresh()}}>Delete (हटाएँ)</button></article>`)}
    <div class="row"><button disabled=${!!s.revising} onClick=${()=>this.note()}>+ General note (सामान्य टिप्पणी)</button>
      <button class="button export" disabled=${!!s.revising||!s.notes.length||s.notes.some(n=>!n.text.trim())}
        onClick=${()=>this.revise()}>Revise draft (संशोधन करें)</button></div>`
  }
  render(){
    const s=this.s
    if(!this.started)return html`<main class="welcome-screen"><div class="welcome-content">
      <img class="welcome-logo" src="/assets/nyailipi-logo.png" alt="Nyailipi"/>
      <div class="welcome-intro"><div class="welcome-rule"></div>
      <h1>अंतरिम आवेदन पर आदेश का मसौदा</h1><p class="welcome-english">Draft an order on an interim application</p>
      <button class="welcome-primary" onClick=${()=>this.reset()}>Create new case (नया प्रकरण) →</button></div></div></main>`
    const noExport=!!s.busy||!!s.revising||!s.checkpoint.ordersheet
    return html`<aside class="rail"><span class="logo-symbol"></span>
      ${[['grid','case'],['doc','documents'],['edit','order']].map(([icon,id])=>html`<a class="rail-button" href=${'#'+id} aria-label=${id}><svg><use href=${'#i-'+icon}/></svg></a>`)}
      <div class="rail-spacer"></div></aside>
    <div class="shell"><header class="topbar"><div class="brand"><span class="logo-wordmark"></span><span class="workspace-label">Case workspace (प्रकरण)</span></div>
    <div class="top-actions">
    ${s.busy?html`<button class="button stop" disabled=${s.stopping} onClick=${()=>this.stop()}>Stop (रोकें)</button>`:null}
    <button class="button" disabled=${!!s.busy} onClick=${()=>this.settings.showModal()}>
      Processing · OpenAI</button>
    <dialog class="provider-settings" ref=${el=>this.settings=el}>
      <h2>Processing settings</h2>
      <p>Online processing sends page images, case text, instructions and revision notes to OpenAI.
      Use only documents you have permission to share. API charges may apply.</p>
      <label>OpenAI API key
        <input type="password" autocomplete="off" spellcheck="false" value=${this.provider.key}
          onInput=${e=>{this.provider.key=e.target.value}}/></label>
        <p>Cleared when you start a new case or reload.</p>
      <button class="button export" onClick=${()=>this.settings.close()}>Done</button>
    </dialog>
    <button class="button new-case" disabled=${!!s.busy} onClick=${()=>this.reset()}>+ New case (नया प्रकरण)</button>
    <button class="button" disabled=${noExport} onClick=${()=>navigator.clipboard.writeText(this.editor.text())}>Copy (प्रतिलिपि)</button>
    <button class="button export" disabled=${noExport} onClick=${()=>this.editor.download().catch(e=>{s.error=e.message;this.refresh()})}>Download DOCX (डाउनलोड)</button></div></header>
    <main id="case">${s.error?html`<p role="alert" class="error">${s.error}</p>`:null}
    <fieldset disabled=${!!s.busy}><div class="case-bar card">${Object.entries(fields).map(([key,label])=>html`
      <label>${label}<input type=${key==='date'?'date':'text'} value=${s.details[key]}
        required=${['date','number'].includes(key)} onInput=${e=>{s.details[key]=e.target.value;s.manual.add(key);invalidate(s);this.refresh()}}/></label>`)}
    </div><div class="workspace">${this.documents()}${this.bridge()}
      <section id="order" class="order-panel">
        <div class="panel-heading"><div><span class="section-number">02</span><h2>Ordersheet (आदेशपत्र)</h2></div></div>
        <div class="order-paper card">
          <div class="paper-heading"><div class="court-emblem">न्याय</div>
            <div class="eyebrow">न्यायालय का आदेशपत्र</div><h2>ORDER SHEET</h2><div class="paper-rule"></div>
            <span>${[s.details.number,s.details.court].filter(Boolean).join(' · ')}</span>
          </div>
          ${this.workflow()}${this.draft()}
        </div>
      </section></div></fieldset>
    <footer class="workspace-footer">Session only (केवल इस सत्र में) · Draft for judicial review (न्यायिक समीक्षा हेतु मसौदा)</footer>
    </main></div>`
  }
}
render(html`<${App}/>`,document.getElementById('app'))
