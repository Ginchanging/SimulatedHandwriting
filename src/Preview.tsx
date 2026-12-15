import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize, Minimize, Minus, Plus, Scan, Eye } from 'lucide-react'
import { sheet, type Page, type Settings } from './engine/layout.ts'
import { paint } from './engine/ink.ts'
import { papers, ready } from './export'

type Props = { pages:Page[], settings:Settings, index:number, change:(n:number)=>void }
export function Preview({pages,settings,index,change}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [expanded, expand] = useState(false)
  const [mode,setMode] = useState<'auto'|'fit'|number>('auto')
  const [size, resize] = useState([900,800])
  const [loaded,setLoaded] = useState<boolean|null>(null)
  const page = pages[index]
  const normal = sheet.width * 4/3
  const margin = size[0] <= 600 ? 24 : 80
  const maxWidth = (size[0]-margin)/normal*100
  const zoom = typeof mode === 'number' ? mode : Math.max(25,Math.floor(
    mode === 'fit' ? Math.min(maxWidth,(size[1]-84)*75/sheet.height) :
      Math.min(maxWidth, size[0] > 1100 ? 105 : 90)
  ))
  useEffect(()=> {
    ready.then(()=>setLoaded(true),()=>setLoaded(false))
    const el = viewport.current!
    const observer = new ResizeObserver(() => resize([el.clientWidth,el.clientHeight]))
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    const key = (ev:KeyboardEvent)=>{ if(ev.key==='Escape') expand(false) }
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[])
  useLayoutEffect(()=>{
    if(!loaded || !canvas.current) return
    const ctx = canvas.current.getContext('2d',{alpha:false})
    if(ctx) paint(ctx,page,settings,papers[page.template],4)
    else setLoaded(false)
  },[page,settings,loaded])
  useLayoutEffect(()=>{
    viewport.current?.scrollTo({top:0,left:0})
  },[index])
  const resizeBy = (amount:number) => {
    const next = Math.max(25,Math.min(250,zoom+amount))
    const view = viewport.current!
    const paper = canvas.current!
    const rel = (view.scrollTop+view.clientHeight/2)/paper.clientHeight
    const fx = (view.scrollLeft+view.clientWidth/2 - Math.max(0,(view.clientWidth-paper.clientWidth)/2))/paper.clientWidth
    setMode(next)
    requestAnimationFrame(()=>{
      view.scrollTop = Math.max(0,rel*paper.clientHeight-view.clientHeight/2)
      view.scrollLeft = Math.max(0,fx*paper.clientWidth-view.clientWidth/2)
    })
  }

  return <section className={'preview'+(expanded?' expanded':'')} aria-label="手写预览">
    <div className="preview-tools">
      <div className="preview-name"><Eye size={18} />实时预览</div>
      <div className="tools">
        <button className="icon" aria-label="缩小" title="缩小" disabled={zoom<=25} onClick={()=>resizeBy(-10)}><Minus/></button>
        <button className="percent" title="恢复默认宽度" onClick={()=>setMode('auto')}>{zoom}%</button>
        <button className="icon" aria-label="放大" title="放大" disabled={zoom>=250} onClick={()=>resizeBy(10)}><Plus/></button>
        <i/>
        <button className="icon" aria-label="适合整页" title="适合整页" aria-pressed={mode==='fit'} onClick={()=>setMode(mode==='fit'?'auto':'fit')}><Scan/></button>
        <button className="icon" aria-label={expanded?'退出全屏预览':'全屏预览'} title={expanded?'退出全屏预览 (Esc)':'全屏预览'} onClick={()=>expand(!expanded)}>{expanded?<Minimize/>:<Maximize/>}</button>
      </div>
    </div>
    <div className="scroll-paper" ref={viewport} tabIndex={0} aria-label="预览画布">
      <div className="paper-wrap">
        <canvas ref={canvas} className="paper" style={{width:normal*zoom/100}} role="img" aria-label={'手写稿第 '+(index+1)+' 页'}
          width={sheet.width*4} height={sheet.height*4}/>
        {loaded===false && <p role="alert">模板加载失败，请重新打开页面。</p>}
      </div>
    </div>
    <nav className="pager" aria-label="翻页">
      <button className="icon" aria-label="上一页" disabled={!index} onClick={()=>change(index-1)}><ChevronLeft/></button>
      <span aria-live="polite"><b>{index+1}</b><em>/</em>{pages.length}</span>
      <button className="icon" aria-label="下一页" disabled={index===pages.length-1} onClick={()=>change(index+1)}><ChevronRight/></button>
    </nav>
  </section>
}
