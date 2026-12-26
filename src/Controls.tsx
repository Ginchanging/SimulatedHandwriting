import { Check, Palette, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { defaults, grids, layout, left, presets, styleDefaults, styleNames, type PaperTexture, type Settings, type Style } from './engine/layout.ts'
import { write } from './engine/ink.ts'

// Small style swatches drawn with the actual pens rather than installed fonts.
const hands = (Object.keys(styleNames) as Style[]).map(style => {
  const settings = styleDefaults(style)
  const [page] = layout({ title: '', body: 'Take it easy', seed: 37292, settings }).pages
  const marks = page.rows[0].marks
  const start = marks[0]?.x ?? left
  const end = marks[marks.length - 1]
  const viewBox = [start - 1.5, grids[0][0][0] - 0.5, end.x + end.advance - start + 3, 26.5].join(' ')
  const paths = [...write(page, settings)].map(({ outline }, i) =>
    <path key={i} d={'M' + outline.map(([x, y]) => x.toFixed(2) + ',' + y.toFixed(2)).join('L') + 'Z'} />)
  return { style, sample: <svg aria-hidden="true" viewBox={viewBox} fill="currentColor">{paths}</svg> }
})

const sliders = [
  ['size', '字母大小', 76, 112, 1, '%'],
  ['slant', '右倾角度', 0, 15, 1, '°'],
  ['weight', '笔画粗细', 0.7, 1.65, 0.05, ' pt'],
  ['variation', '自然程度', 0, 100, 1, '%'],
  ['shapeStrength', '字形变化', 0, 100, 1, '%'],
  ['rhythmStrength', '书写节奏', 0, 100, 1, '%'],
  ['pressure', '笔压变化', 0, 100, 1, '%'],
  ['links', '牵丝频率', 0, 100, 1, '%'],
  ['indent', '段首缩进', 0, 8, 0.5, ' 字符'],
] as const
const inks = [
  ['墨黑', defaults.color], ['藏蓝', '#193562'], ['蓝色', '#2049ab'], ['墨绿', '#175246'], ['暗红', '#90262d'],
]
const textures: readonly [PaperTexture, string, string][] = [
  ['scanned', '扫描质感', '模拟真实练习纸纤维、印刷格线与中性笔叠墨渗纸'],
  ['clean', '纯净打印', '保持纯净白底与清晰矢量轮廓，适合直接打印'],
]
type Props = { settings: Settings, change: (params: Settings) => void, choose: (style: Style) => void }
export function Controls({ settings, change, choose }: Props) {
  const custom = !inks.some(([, color]) => settings.color === color)
  return <section className="settings">
    <div className="section-title">
      <h2><SlidersHorizontal />笔迹设置</h2>
      <button className="plain" onClick={() => change(styleDefaults(settings.style))}><RotateCcw />重置</button>
    </div>
    <div className="style-switch" role="group" aria-label="笔迹风格">
      {hands.map(({ style, sample }) =>
        <button key={style} aria-pressed={settings.style === style}
          onClick={() => choose(style)}>
          {sample}{styleNames[style]}
        </button>
      )}
    </div>
    <div className="control-row preset-row">
      <span>书写规格</span>
      <div className="presets">{Object.entries(presets).map(([label, preset]) =>
        <button key={label} aria-pressed={settings.size === preset.size && settings.weight === preset.weight}
          title={preset.size + '% · ' + preset.weight + ' pt'}
          onClick={() => change({ ...settings, ...preset })}>{label}</button>
      )}</div>
    </div>
    <div className="control-row texture-row">
      <span>纸张质感</span>
      <div className="presets" role="group" aria-label="纸张质感">{textures.map(([value, label, tip]) =>
        <button key={value} aria-pressed={settings.paperTexture === value} title={tip}
          onClick={() => change({ ...settings, paperTexture: value })}>{label}</button>
      )}</div>
    </div>
    <div className="control-row color-row">
      <span>墨水颜色</span>
      <div className="colors">{inks.map(([label, color]) =>
        <button key={color} className="swatch" title={label} aria-label={label} aria-pressed={color === settings.color}
          style={{ backgroundColor: color, color }} onClick={() => change({ ...settings, color })}>
          {settings.color === color && <Check />}
        </button>
      )}
      <label className={'custom' + (custom ? ' selected' : '')} title="自定义墨水颜色" style={custom ? { background: settings.color, color: settings.color } : undefined}>
        {custom ? <Check /> : <Palette />}
        <input type="color" aria-label="自定义墨水颜色" value={settings.color} onChange={e => change({ ...settings, color: e.target.value })} />
      </label></div>
    </div>
    {sliders.map(([key, label, min, max, step, unit]) => {
      if (settings.style === 'classic' && (key === 'pressure' || key === 'links')) return null
      if (key === 'rhythmStrength' && settings.style !== 'flow' && settings.style !== 'lively' && settings.style !== 'authentic') return null
      if (key === 'shapeStrength' && settings.style !== 'lively' && settings.style !== 'authentic') return null
      const val = settings[key]
      const display = String(val) + unit
      return <label className="control-row" key={key}
        title={key === 'rhythmStrength' ? '调节词距、倾斜和基线的连续变化。' :
          key === 'shapeStrength' ? (settings.style === 'lively'
            ? '调整笔形、长短和收笔。设为 0% 可恢复相同参数的舒展衡水体。'
            : '调整字母变体、回锋与收笔笔势。') : undefined}>
        <span>{label}</span>
        <input aria-label={label} type="range" min={min} max={max} step={step} value={val}
          style={{ backgroundSize: (val - min) / (max - min) * 100 + '% 4px' }}
          aria-valuetext={display} onChange={e => change({ ...settings, [key]: Number(e.target.value) })} />
        <output>{display}</output>
      </label>
    })}
  </section>
}
