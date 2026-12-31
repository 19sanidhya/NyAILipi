export const groups = {
  IA:'Interim application (अंतरिम आवेदन)', plaint:'Plaint (वादपत्र)',
  reply:'Replies (उत्तर)', rd:'Relevant documents (संबंधित दस्तावेज़)',
  prior_os:'Previous Ordersheets (पूर्व आदेशपत्र)'
}
export const fields = {
  number:'Case number (प्रकरण क्रमांक) *', date:'Order date (आदेश दिनांक) *',
  court:'Court (न्यायालय)', applicant:'Applicant (आवेदक)', opposite:'Opposite party (अनावेदक)'
}
export function session(now=new Date()) {
  const date = new Date(now-now.getTimezoneOffset()*60000).toISOString().slice(0,10)
  return {docs:[], details:{number:'', date, court:'', applicant:'', opposite:''},
    manual:new Set(), instructions:'', current:null, page:0, query:'', hit:0,
    checkpoint:{}, entry:'draft', notes:[], answer:'', error:'', busy:false}
}
export function invalidate(s) {
  s.checkpoint={}
  s.entry='draft'
  s.notes=[]
  s.answer=''
  s.revising=false
  s.saved=null
  s.runError=false;s.error=''
}
export function extract(s) {
  const text=s.docs.find(d=>d.kind==='IA')?.pages.map(p=>p.text).join('\n') || ''
  const patterns={
    number:/^(?:प्रकरण|वाद|केस|case|civil suit)\s*(?:क्रमांक|क्र\.?|संख्या|नं\.?|no\.?|number|#)\s*[:।–-]?\s*([^\n]+)/im,
    court:/^((?:न्यायालय|समक्ष न्यायालय|in the court of|court)[^\n]*)/im,
    applicant:/^(?:आवेदक(?:गण)?|आवेदिका|applicant)\s*[:–-]\s*([^\n]+)/im,
    opposite:/^(?:अनावेदक(?:गण)?|अनावेदिका|respondent|opposite party)\s*[:–-]\s*([^\n]+)/im
  }
  for(const [key,pattern] of Object.entries(patterns))
    if(!s.manual.has(key)) s.details[key]=text.match(pattern)?.[1].trim() || ''
}
export function ready(s) {
  return Boolean(s.details.number.trim() && s.details.date &&
    s.docs.filter(d=>d.kind==='IA').length===1 &&
    s.docs.every(d=>d.pages.length && d.pages.every(p=>p.reviewed && p.text.trim())))
}
export function changePage(s,p,text) {
  p.text=text
  p.reviewed=false
  p.status='pending'
  invalidate(s)
  extract(s)
}
export function matches(s) {
  const hits=[], q=s.query.trim().toLowerCase()
  if(q) for(const doc of s.docs) doc.pages.forEach((p,page)=>{
    if(!p.reviewed) return
    const text=p.text.toLowerCase()
    for(let i=text.indexOf(q);i!==-1;i=text.indexOf(q,i+q.length))
      hits.push({doc,page,i})
  })
  return hits
}
export function providerHeaders(path,provider) {
  if(!['ocr','run'].includes(path))return {}
  const key=provider?.key?.trim() || ''
  if(!/^[!-~]+$/.test(key))throw Error('Enter an OpenAI API key in Processing settings.')
  return {'X-Provider':'openai',Authorization:'Bearer '+key}
}
export async function post(path,body,token='',provider) {
  const res=await fetch('/'+path,{method:'POST',body,headers:{'X-Workspace':'1','X-Job':token,...providerHeaders(path,provider)}})
  if(!res.ok) throw Error('Request failed (अनुरोध विफल)')
  return res
}
export async function media(path,body,token,provider) {
  const data=await (await post(path,body,token,provider)).json()
  if(data.error) throw Error(data.error)
  return data
}
export async function readFile(file,docs,token) {
  if(!file.size || file.size>20*1024*1024) throw Error('Choose a file up to 20 MB (२० एमबी तक)')
  const bytes=await file.arrayBuffer()
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('.')
  if(docs.some(d=>d.hash===hash)) throw Error('Duplicate file blocked (दस्तावेज़ पहले से है)')
  let sources
  if(/\.pdf$/i.test(file.name)) sources=(await media('pdf',file,token)).pages.map(p=>({
    image:'data:image/jpeg;base64,'+p.image,source:p.text}))
  else if(/\.txt$/i.test(file.name)) sources=[{source:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}]
  else if(/^image\/(jpeg|png|webp)$/.test(file.type)) sources=[{image:URL.createObjectURL(file)}]
  else throw Error('Unsupported file (असमर्थित फ़ाइल)')
  return {hash,name:file.name,pages:sources.map(p=>({...p,status:'uploaded',text:'',original:'',reviewed:false}))}
}
export async function stream(request,token,receive,provider) {
  const res=await post('run',JSON.stringify(request),token,provider)
  let pending='', done=false
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader()
  while(true){
    const chunk=await reader.read()
    if(chunk.done) break
    const lines=(pending+chunk.value).split('\n')
    pending=lines.pop()
    for(const line of lines){
      const event=JSON.parse(line)
      if(event.error) throw Error(event.error)
      receive(event)
      done=!event.stage
    }
  }
  if(!done) throw Error('Run interrupted (प्रक्रिया बाधित हुई)')
}
