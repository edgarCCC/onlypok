'use client'
import { useMemo } from 'react'

/* ─── Palette per branch index ─── */
const PALETTE = [
  { bg: 'color-mix(in srgb, var(--brand) 22%, transparent)', border: 'color-mix(in srgb, var(--brand) 55%, transparent)', text: 'var(--brand)', line: 'var(--brand)' },
  { bg: 'color-mix(in srgb, var(--brand) 18%, transparent)',  border: 'color-mix(in srgb, var(--brand) 50%, transparent)',   text: 'var(--brand)', line: 'var(--brand)' },
  { bg: 'color-mix(in srgb, var(--gain) 18%, transparent)', border: 'color-mix(in srgb, var(--gain) 50%, transparent)', text: 'var(--gain)', line: 'var(--gain)' },
  { bg: 'color-mix(in srgb, var(--brand) 18%, transparent)', border: 'color-mix(in srgb, var(--brand) 50%, transparent)', text: 'var(--brand)', line: 'var(--brand)' },
  { bg: 'color-mix(in srgb, var(--error) 18%, transparent)',  border: 'color-mix(in srgb, var(--error) 50%, transparent)',  text: 'var(--error)', line: 'var(--error)' },
  { bg: 'color-mix(in srgb, var(--brand) 18%, transparent)', border: 'color-mix(in srgb, var(--brand) 50%, transparent)', text: 'var(--brand)', line: 'var(--brand)' },
]
const ROOT_P = { bg: 'color-mix(in srgb, var(--overlay) 7%, transparent)', border: 'color-mix(in srgb, var(--overlay) 18%, transparent)', text: 'var(--text)', line: 'color-mix(in srgb, var(--overlay) 31%, transparent)' }

/* ─── Types ─── */
interface MNode { content: string; depth: number; children: MNode[]; colorIdx: number }
interface PNode { node: MNode; x: number; y: number; w: number; h: number; parentIdx: number | null }

/* ─── Parser ─── */
function parseMd(md: string): MNode | null {
  const lines = md.split('\n').map(l => l.trim()).filter(Boolean)
  const root: MNode = { content: '', depth: -1, children: [], colorIdx: -1 }
  const stack: MNode[] = [root]

  for (const line of lines) {
    let depth = -1, content = ''
    if (/^# [^#]/.test(line))  { depth = 0; content = line.replace(/^# /, '') }
    else if (/^## /.test(line)) { depth = 1; content = line.replace(/^## /, '') }
    else if (/^[-*+] /.test(line)) { depth = 2; content = line.replace(/^[-*+] /, '') }
    // Strip any leftover markdown symbols or emojis
    content = content.replace(/[#*_`]/g, '').trim()
    if (depth < 0 || !content) continue

    const node: MNode = { content, depth, children: [], colorIdx: -1 }
    while (stack.length > 1 && stack[stack.length - 1].depth >= depth) stack.pop()
    stack[stack.length - 1].children.push(node)
    stack.push(node)
  }

  const main = root.children[0]
  if (!main) return null
  main.children.forEach((child, i) => {
    child.colorIdx = i % PALETTE.length
    child.children.forEach(gc => { gc.colorIdx = i % PALETTE.length })
  })
  return main
}

/* ─── Layout constants ─── */
const NH = 38      // node height
const HGAP = 64    // horizontal gap between levels
const VGAP = 12    // vertical gap between siblings
const FONT_W = 7.8  // px per char at 13px — slightly generous so text never overflows
const PAD_X = 18    // horizontal padding inside node

function nodeW(content: string) {
  // No max cap — box always fits its text
  return Math.max(80, content.length * FONT_W + PAD_X * 2)
}

function subtreeH(node: MNode): number {
  if (!node.children.length) return NH
  return node.children.reduce((s, c) => s + subtreeH(c), 0) + VGAP * (node.children.length - 1)
}

function layout(node: MNode, x: number, cy: number, parentIdx: number | null, acc: PNode[]): void {
  const w = nodeW(node.content)
  const idx = acc.length
  acc.push({ node, x, y: cy - NH / 2, w, h: NH, parentIdx })

  if (!node.children.length) return

  const childX = x + w + HGAP
  const total = node.children.reduce((s, c) => s + subtreeH(c), 0) + VGAP * (node.children.length - 1)
  let curY = cy - total / 2

  for (const child of node.children) {
    const ch = subtreeH(child)
    layout(child, childX, curY + ch / 2, idx, acc)
    curY += ch + VGAP
  }
}

/* ─── Renderer ─── */
export default function MindMap({ markdown }: { markdown: string }) {
  /* Mise en page calculée au rendu, mémorisée par contenu. */
  const { placed, vb } = useMemo(() => {
    const empty = { placed: [] as PNode[], vb: '0 0 800 500' }
    const tree = parseMd(markdown)
    if (!tree) return empty

    const acc: PNode[] = []
    layout(tree, 0, 0, null, acc)
    if (!acc.length) return empty

    const pad = 24
    const minX = Math.min(...acc.map(n => n.x)) - pad
    const minY = Math.min(...acc.map(n => n.y)) - pad
    const maxX = Math.max(...acc.map(n => n.x + n.w)) + pad
    const maxY = Math.max(...acc.map(n => n.y + n.h)) + pad

    return {
      placed: acc.map(n => ({ ...n, x: n.x - minX, y: n.y - minY })),
      vb: `0 0 ${maxX - minX} ${maxY - minY}`,
    }
  }, [markdown])

  return (
    <svg viewBox={vb} style={{ width: '100%', height: '100%' }} preserveAspectRatio="xMidYMid meet">
      <defs>
        {PALETTE.map((p, i) => (
          <filter key={i} id={`glow${i}`} x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        ))}
      </defs>

      {/* Edges */}
      {placed.map((pn, i) => {
        if (pn.parentIdx === null) return null
        const parent = placed[pn.parentIdx]
        const px = parent.x + parent.w
        const py = parent.y + parent.h / 2
        const cx2 = pn.x
        const cy2 = pn.y + pn.h / 2
        const mx = (px + cx2) / 2
        const pal = pn.node.colorIdx >= 0 ? PALETTE[pn.node.colorIdx] : ROOT_P
        return (
          <path
            key={`e${i}`}
            d={`M ${px} ${py} C ${mx} ${py}, ${mx} ${cy2}, ${cx2} ${cy2}`}
            fill="none"
            stroke={pal.line}
            strokeWidth={1.8}
            strokeOpacity={0.55}
          />
        )
      })}

      {/* Nodes */}
      {placed.map((pn, i) => {
        const pal = pn.node.depth === 0 ? ROOT_P : (PALETTE[pn.node.colorIdx] ?? PALETTE[0])
        const rx = pn.node.depth === 0 ? 14 : pn.node.depth === 1 ? 10 : 7
        const fs = pn.node.depth === 0 ? 14 : pn.node.depth === 1 ? 12 : 11
        const fw = pn.node.depth === 0 ? 700 : pn.node.depth === 1 ? 600 : 400
        const label = pn.node.content

        return (
          <g key={`n${i}`}>
            {/* Glow behind depth-0 and depth-1 nodes */}
            {pn.node.depth <= 1 && (
              <rect
                x={pn.x - 2} y={pn.y - 2}
                width={pn.w + 4} height={pn.h + 4}
                rx={rx + 2}
                fill={pal.line}
                opacity={0.08}
                style={{ filter: 'blur(6px)' }}
              />
            )}
            <rect
              x={pn.x} y={pn.y}
              width={pn.w} height={pn.h}
              rx={rx}
              fill={pal.bg}
              stroke={pal.border}
              strokeWidth={1}
            />
            <text
              x={pn.x + pn.w / 2}
              y={pn.y + pn.h / 2}
              textAnchor="middle"
              dominantBaseline="middle"
              fill={pal.text}
              fontSize={fs}
              fontWeight={fw}
              fontFamily="-apple-system, BlinkMacSystemFont, 'Inter', sans-serif"
            >
              {label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
