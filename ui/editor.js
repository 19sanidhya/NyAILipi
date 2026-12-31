import {h,Component} from '/preact.js'
import htm from '/htm.js'
import {post} from './workspace.js'
const html=htm.bind(h)

function blocks(el) {
  const result=[]
  let block
  function visit(node) {
    if(node.nodeType===3 || node.nodeName==='BR'){
      const css=getComputedStyle(node.parentElement)
      if(!block) {
        block={align:css.textAlign,runs:[]}
        result.push(block)
      }
      block.runs.push({text:node.nodeType===3?node.data:'\n',bold:Number(css.fontWeight)>=600,
        italic:css.fontStyle==='italic',underline:!!node.parentElement.closest('u')})
      return
    }
    const paragraph=/^(P|DIV)$/.test(node.nodeName)
    if(paragraph) block=null
    node.childNodes.forEach(visit)
    if(paragraph) block=null
  }
  visit(el)
  return result
}

export class Editor extends Component {
  componentDidMount(){this.props.register(this);this.el.innerText=this.props.text}
  text(){return this.el.innerText}
  async download(){
    const res=await post('docx',JSON.stringify(blocks(this.el)))
    const link=document.createElement('a')
    link.href=URL.createObjectURL(await res.blob())
    link.download='ordersheet.docx'
    link.click()
    setTimeout(()=>URL.revokeObjectURL(link.href),1000)
  }
  comment(){
    const selection=getSelection()
    if(!selection.rangeCount || !this.el.contains(selection.getRangeAt(0).commonAncestorContainer)
      || !selection.toString().trim()) return alert('Select text (पाठ चुनें)')
    const quote=selection.toString()
    const range=selection.getRangeAt(0).cloneRange()
    range.selectNodeContents(this.el)
    range.setEnd(selection.getRangeAt(0).startContainer,selection.getRangeAt(0).startOffset)
    this.props.note(quote,range.toString().length)
  }
  replace(){
    const find=prompt('Find (खोजें)')
    if(!find) return
    const replacement=prompt('Replace all (सभी बदलें)')
    if(replacement===null) return
    const walker=document.createTreeWalker(this.el,NodeFilter.SHOW_TEXT)
    const nodes=[]
    while(walker.nextNode()) nodes.push(walker.currentNode)
    for(const node of nodes.reverse()){
      const positions=Array.from(node.data.matchAll(new RegExp(RegExp.escape(find),'g')),m=>m.index)
      for(const i of positions.reverse()){
        const range=document.createRange()
        range.setStart(node,i)
        range.setEnd(node,i+find.length)
        getSelection().removeAllRanges()
        getSelection().addRange(range)
        document.execCommand('insertText',false,replacement)
      }
    }
  }
  render({locked}){
    const commands={bold:'B',italic:'I',underline:'U',justifyLeft:'⇤',justifyCenter:'↔',
      justifyRight:'⇥',justifyFull:'☰',undo:'↶',redo:'↷'}
    return html`<div class="tools">
      ${Object.entries(commands).map(([cmd,label])=>html`<button title=${cmd} disabled=${locked}
        onMouseDown=${e=>e.preventDefault()} onClick=${()=>{this.el.focus();document.execCommand(cmd)}}>${label}</button>`)}
      <button disabled=${locked} onClick=${()=>this.replace()}>Find & replace (खोजें और बदलें)</button>
      <button disabled=${locked} onMouseDown=${e=>e.preventDefault()} onClick=${()=>this.comment()}>Comment (टिप्पणी)</button>
    </div><div class="paper" role="textbox" lang="hi" contenteditable=${locked?'false':'true'}
      ref=${el=>this.el=el} onDrop=${e=>e.preventDefault()}
      onPaste=${e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))}}></div>`
  }
}
