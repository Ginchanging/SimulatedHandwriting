import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check, CheckCheck, CircleAlert, Download, FileImage, FileText, ChevronDown, RotateCcw,
  PenLine, Redo2, Shuffle, Trash2, Undo2, Upload, X, LoaderCircle, Feather,
} from 'lucide-react'
import { layout, restoreDraft, styleNames, switchStyle, type Draft } from './engine/layout.ts'
import { example } from './example'
import { Preview } from './Preview'
import { Controls } from './Controls'
import { saveFile, type Output } from './export'

const draftKey = 'mojian.public.v1'
function load(): Draft {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey) ?? 'null')
    if (typeof draft?.body==='string' && typeof draft.title==='string' && draft.settings?.color)
      return restoreDraft(draft)
  } catch { /* Some browsers block storage for local files. */ }
  return example
}

export default function App() {
  const [draft,setDraft] = useState(load)
  const [index,setIndex] = useState(0)
  const [saved,setSaved] = useState<boolean|null>(null)
  const [status,setStatus] = useState('')
  const [type,setType] = useState<Output>('pdf')
  const [a4,setA4] = useState(false)
  const [progress,setProgress] = useState('')
  const [failure,setFailure] = useState('')
  const [previewMobile,setPreviewMobile] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const undo = useRef<Draft[]>([]), redo = useRef<Draft[]>([])
  const last = useRef({time:0,key:''})
  const {pages,missing} = useMemo(()=>layout(draft),[draft])
  const current = Math.min(index,pages.length-1)
  const empty = !(draft.title.trim()||draft.body.trim())
  const canShuffle = draft.settings.variation>0 ||
    (['authentic','flow','lively'].includes(draft.settings.style) && draft.settings.rhythmStrength>0)
  const count = draft.body.match(/\S+/g)?.length||0

  function update(patch: Partial<Draft>,key='') {
    const time = Date.now()
    if (!key || key!==last.current.key || time-last.current.time>650) {
      undo.current.push(draft)
      if (undo.current.length>60) undo.current.shift()
    }
    last.current = {time,key}
    redo.current=[]
    setDraft({...draft,...patch})
    setSaved(null)
  }
  function moveHistory(back:boolean) {
    const prev = (back ? undo : redo).current.pop()
    if (!prev) return
    const target = back ? redo : undo
    target.current.push(draft)
    last.current.key = ''
    setDraft(prev)
  }

  useEffect(()=>{
    if (index!==current) setIndex(current)
  },[index,current])
  useEffect(()=>{
    const persist = () => {
      try {
        localStorage.setItem(draftKey,JSON.stringify(draft))
        setSaved(true)
      } catch { setSaved(false) }
    }
    const timer = window.setTimeout(persist,240)
    window.addEventListener('pagehide',persist)
    return ()=>{ clearTimeout(timer); window.removeEventListener('pagehide',persist) }
  },[draft])
  useEffect(()=>{
    if(!status) return
    const id = setTimeout(()=>setStatus(''),2900)
    return ()=>clearTimeout(id)
  },[status])

  async function importFile(input:HTMLInputElement) {
    const selected = input.files?.[0]
    if (!selected) return
    input.value=''
    try {
      if (!/\.txt$/i.test(selected.name)) throw new Error()
      const body = new TextDecoder('utf-8',{fatal:true}).decode(await selected.arrayBuffer())
      update({body})
      setIndex(0)
      setStatus('正文已导入，标题可单独修改')
    } catch { setStatus('无法读取文件，请导入 UTF-8 编码的 TXT 文本') }
  }
  async function download() {
    setFailure('')
    setProgress('正在准备…')
    try {
      await saveFile(draft.title,pages,draft.settings,type,a4,(i,n)=>setProgress('正在生成 '+i+' / '+n))
      dialog.current?.close()
      setStatus('文件已生成，请查看浏览器下载')
    } catch (error) {
      console.error(error)
      setFailure('生成失败，请缩短文稿后重试，或切换导出格式。')
    } finally { setProgress('') }
  }
  return <div className={'app'+(previewMobile?' mobile-preview':'')}>
    <header>
      <div className="brand">
        <span className="brand-icon"><Feather size={24}/><span/></span>
        <h1>墨笺</h1><i/><span className="brand-desc">英文手写生成器</span>
      </div>
      <div className="actions">
        <span className="saved"><CheckCheck size={16}/>{saved===null?'正在保存':saved?'已保存到本地':'仅本次有效'}</span>
        <button className="secondary" title="保留文稿，随机调整笔迹细节" disabled={empty || !canShuffle}
          onClick={()=>{update({seed:crypto.getRandomValues(new Uint32Array(1))[0]});setStatus('已更新笔迹，可撤销查看上一版')}}><Shuffle/>换一版笔迹</button>
        <button className="primary" disabled={empty} onClick={()=>{setFailure('');dialog.current?.showModal()}}>
          <Download/>导出<ChevronDown size={15}/>
        </button>
      </div>
    </header>
    <div className="mobile-tabs">
      <button aria-pressed={!previewMobile} onClick={()=>setPreviewMobile(false)}>编辑</button>
      <button aria-pressed={previewMobile} onClick={()=>setPreviewMobile(true)}>手写预览</button>
    </div>
    <main>
      <aside>
        <section className="editor">
          <div className="section-title">
            <h2><PenLine/>文稿内容</h2>
            <button className="import" onClick={()=>file.current?.click()}><Upload/>导入 TXT</button>
            <input ref={file} type="file" hidden accept=".txt,text/plain" onChange={e=>importFile(e.currentTarget)}/>
          </div>
          <label className="field-title" htmlFor="title">标题</label>
          <input className="title-input" id="title" placeholder="输入英文标题（可选）" lang="en" spellCheck={false}
            value={draft.title} onChange={e=>{update({title:e.target.value},'title');setIndex(0)}}/>
          <div className="body-label"><label className="field-title" htmlFor="body">正文</label>
            <div className="edit-buttons">
              <button className="icon" aria-label="撤销" title="撤销" disabled={!undo.current.length} onClick={()=>moveHistory(true)}><Undo2/></button>
              <button className="icon" aria-label="重做" title="重做" disabled={!redo.current.length} onClick={()=>moveHistory(false)}><Redo2/></button>
              <i/>
              <button className="icon" aria-label="清空文稿" title="清空标题和正文" disabled={empty} onClick={()=>{update({title:'',body:''});setIndex(0)}}><Trash2/></button>
            </div>
          </div>
          <div className="body-input">
            <textarea id="body" placeholder="粘贴英文正文，按 Enter 开始新段落" spellCheck={false} lang="en"
              value={draft.body} onChange={e=>{update({body:e.target.value},'body'); if(!e.target.value) setIndex(0)}}/>
            <div className="counts">
              <span>{count} 词</span>
              {empty ? <button className="plain" onClick={()=>update({title:example.title,body:example.body})}><RotateCcw/>载入示例</button> :
              <span>{draft.body.split(/\r\n?|\n/).filter(p=>p.trim()).length} 段</span>}
            </div>
          </div>
          {!!missing.length && <p className="warning" role="alert">请替换不支持的字符（预览中显示为 ?） {missing.slice(0,16).join(' ')}</p>}
        </section>
        <Controls settings={draft.settings}
          choose={style=>{if(style!==draft.settings.style) update(switchStyle(draft,style))}}
          change={settings=>update({settings},Object.keys(settings).find(k=>settings[k as keyof typeof settings]!==draft.settings[k as keyof typeof settings]))}/>
        <div className="paper-info"><FileText size={16}/>{styleNames[draft.settings.style]}<span>·</span>{draft.settings.paperTexture==='scanned'?'扫描质感':'纯净打印'}<span>·</span>四线三格<span>·</span>A4</div>
      </aside>
      <Preview pages={pages} settings={draft.settings} index={current} change={setIndex}/>
    </main>
    <dialog ref={dialog} onCancel={e=>{if(progress)e.preventDefault()}} aria-label="导出文稿">
      <div className="section-title">
        <h2>导出文稿</h2>
        <button className="icon" aria-label="关闭" disabled={!!progress} onClick={()=>dialog.current?.close()}><X/></button>
      </div>
      <p className="file-info">{draft.title||'英文手写'} · {styleNames[draft.settings.style]} · 共 {pages.length} 页</p>
      <div className="formats">
        {(['pdf','png'] as const).map(fmt=><button key={fmt} aria-pressed={type===fmt} disabled={!!progress} onClick={()=>setType(fmt)}>
          {fmt==='pdf'?<FileText/>:<FileImage/>}
          <span><strong>{fmt==='pdf'?'PDF 文档':'PNG 图片'}</strong>
          <small>{fmt==='pdf'?'矢量笔迹，适合打印':pages.length>1?'所有页面打包为 ZIP':'2380 × 3368 像素'}</small></span>
          {type===fmt&&<Check/>}
        </button>)}
      </div>
      {type==='pdf' && <label className="paper-option">纸张尺寸
        <select disabled={!!progress} value={a4?'a4':'original'} onChange={e=>setA4(e.target.value==='a4')}>
          <option value="original">原稿尺寸 · 595 × 842 pt</option>
          <option value="a4">标准 A4 · 等比居中</option>
        </select>
      </label>}
      {(failure||missing.length>0)&&<p className="warning" role="alert"><CircleAlert size={16}/>{failure||'请先替换正文或标题里不支持的字符。'}</p>}
      <button className="primary confirm" disabled={!!progress||!!missing.length} onClick={download}>
        {progress?<><LoaderCircle className="spin"/>{progress}</>:<><Download/>导出 {type==='png'&&pages.length>1?'ZIP':type.toUpperCase()}</>}
      </button>
    </dialog>
    {status && <div className="toast" role="status">{status}</div>}
  </div>
}
