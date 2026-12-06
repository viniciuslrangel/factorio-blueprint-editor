import { Container, Graphics, Text, TextStyle, TextStyleFontWeight } from 'pixi.js'
import G from '../common/globals'
import FD from '../core/factorioData'
import { Blueprint } from '../core/Blueprint'
import {
    findScheduleIndex,
    getInterrupts,
    getRecords,
    getTrainStock,
    parseRichText,
    RichTextSegment,
} from '../core/trainSchedule'
import { ICondition, IEntity, ISchedule, IScheduleRecord, ISignal, IWaitCondition } from '../types'
import { Dialog } from './controls/Dialog'
import { colors, styles } from './style'
import F from './controls/functions'
import {
    createPill,
    drawDeep,
    drawDragFiller,
    drawFrame,
    drawRow,
    drawShallow,
    FactorioButton,
    factorioColors,
} from './controls/factorioStyle'

/*
 * Read-only viewer for the train schedules (records + interrupts) of a blueprint.
 * It only reads `Blueprint.schedules` / `Blueprint.stockConnections`, which are readonly and frozen.
 */

const WIDTH = 660
const PADDING = 12
const LINE_HEIGHT = 26
const ICON_SIZE = 20
const INDENT = 20
/** inner padding of rows that have a background */
const ROW_PADDING = 8
const HEADER_HEIGHT = 42
const NAV_HEIGHT = 36
const SCROLLBAR_WIDTH = 12

const MUTED = 0xa0a0a0
const fontFamily = "'Roboto', sans-serif"

const textStyles = new Map<string, TextStyle>()
function getStyle(color: number, weight: TextStyleFontWeight, italic: boolean): TextStyle {
    const key = `${color}-${weight}-${italic}`
    if (!textStyles.has(key)) {
        textStyles.set(
            key,
            new TextStyle({
                fill: color,
                fontFamily,
                fontWeight: weight,
                fontStyle: italic ? 'italic' : 'normal',
                fontSize: 14,
            })
        )
    }
    return textStyles.get(key)
}

type Segment =
    | {
          readonly text: string
          readonly color?: number
          readonly bold?: boolean
          readonly italic?: boolean
      }
    | {
          /** name of an item / fluid / signal / recipe / entity */
          readonly icon: string
          readonly quality?: string
      }
    | {
          /** small gray button like the and/or toggles of the game */
          readonly pill: string
      }

/**
 * Background of a line, mimicking the schedule GUI of the game:
 * section = subheader bar, record/interrupt = raised station/interrupt row, condition = inset row
 */
type LineKind = 'section' | 'record' | 'interrupt' | 'condition'

interface Line {
    readonly indent: number
    readonly segments: readonly Segment[]
    /** extra space above the line */
    readonly gap?: number
    readonly kind?: LineKind
}

// ---------------------------------------------------------------------------------------------
// data -> lines

function iconAvailable(name: string): boolean {
    return !!(FD.items[name] || FD.fluids[name] || FD.signals[name] || FD.recipes[name])
}

/** Icon name to use for a rich text tag / signal, or undefined if there is none */
function resolveIconName(type: string, name: string): string | undefined {
    if (!name) return undefined
    switch (type) {
        case 'item':
            return FD.items[name] ? name : undefined
        case 'fluid':
            return FD.fluids[name] ? name : undefined
        case 'virtual-signal':
        case 'virtual':
            return FD.signals[name] ? name : undefined
        case 'recipe':
            return FD.recipes[name] ? name : undefined
        case 'entity': {
            if (FD.items[name]) return name
            const result = FD.entities[name]?.minable?.result
            return result && FD.items[result] ? result : undefined
        }
        default:
            return iconAvailable(name) ? name : undefined
    }
}

/** Wildcard signals (item/fluid/fuel/signal parameter, everything/anything/each) and parameter-N */
function wildcardLabel(name: string): string | undefined {
    if (
        /^signal-(item|fluid|fuel|signal)-parameter$/.test(name) ||
        /^parameter-\d+$/.test(name) ||
        name === 'signal-everything' ||
        name === 'signal-anything' ||
        name === 'signal-each'
    ) {
        const localised = FD.signals[name]?.localised_name || FD.items[name]?.localised_name
        return typeof localised === 'string' ? localised : name
    }
    return undefined
}

const NAMED_COLORS: Record<string, number> = {
    default: colors.text.normal,
    white: 0xffffff,
    black: 0x000000,
    red: 0xff3333,
    green: 0x33ff33,
    blue: 0x6680ff,
    yellow: 0xffff33,
    orange: 0xff9933,
    pink: 0xff66cc,
    purple: 0xb366ff,
    cyan: 0x33ffff,
    acid: 0x9bff33,
    brown: 0xa0522d,
    gray: 0x808080,
    grey: 0x808080,
}

function parseColor(value?: string): number | undefined {
    if (!value) return undefined
    const v = value.trim().toLowerCase()
    if (NAMED_COLORS[v] !== undefined) return NAMED_COLORS[v]
    if (/^#?[0-9a-f]{6}$/.test(v)) return parseInt(v.replace('#', ''), 16)
    const parts = v.split(',').map(Number)
    if (parts.length >= 3 && parts.every(p => !isNaN(p))) {
        const scale = parts.slice(0, 3).some(p => p > 1) ? 1 : 255
        const [r, g, b] = parts.map(p => Math.max(0, Math.min(255, Math.round(p * scale))))
        return (r << 16) | (g << 8) | b
    }
    return undefined
}

function richTextSegments(text: string, color = colors.text.normal, bold = false): Segment[] {
    const out: Segment[] = []
    for (const s of parseRichText(text) as RichTextSegment[]) {
        const c = parseColor(s.color) ?? color
        if (s.kind === 'text') {
            out.push({ text: s.text, color: c, bold })
            continue
        }
        const icon = resolveIconName(s.type, s.name)
        if (icon) {
            out.push({ icon, quality: s.quality })
            const label = wildcardLabel(icon)
            if (label) out.push({ text: ` ‹${label}›`, color: MUTED, italic: true })
        } else {
            out.push({ text: `[${s.type}=${s.name}]`, color: colors.text.accent })
        }
    }
    return out
}

function signalSegments(signal?: ISignal): Segment[] {
    if (!signal || !signal.name) return [{ text: '(no signal)', color: MUTED, italic: true }]
    const icon = resolveIconName(signal.type || 'item', signal.name)
    const out: Segment[] = []
    if (icon) {
        out.push({ icon, quality: signal.quality })
        const label = wildcardLabel(icon)
        if (label) out.push({ text: ` ‹${label}›`, color: MUTED, italic: true })
    } else {
        out.push({ text: `[${signal.type || 'item'}=${signal.name}]`, color: colors.text.accent })
    }
    if (signal.quality && signal.quality !== 'normal') {
        out.push({ text: ` (${signal.quality})`, color: MUTED })
    }
    return out
}

function conditionSegments(condition?: Readonly<ICondition>): Segment[] {
    if (!condition) return [{ text: '(no condition)', color: MUTED, italic: true }]
    const right: Segment[] = condition.second_signal
        ? signalSegments(condition.second_signal)
        : [{ text: `${condition.constant ?? 0}`, bold: true }]
    return [
        ...signalSegments(condition.first_signal),
        { text: ` ${condition.comparator || '<'} ` },
        ...right,
    ]
}

const seconds = (ticks = 0): string => `${+(ticks / 60).toFixed(2)} s`

const humanize = (type: string): string => {
    const t = type.replace(/[_-]/g, ' ')
    return t.charAt(0).toUpperCase() + t.slice(1)
}

/** Text for a wait condition / interrupt condition, close to the in-game wording */
function waitConditionSegments(c: IWaitCondition): Segment[] {
    const type = (c.type || '').replace(/-/g, '_')
    const label = (text: string): Segment => ({ text })
    switch (type) {
        case 'time':
            return [label('Time passed: '), { text: seconds(c.ticks), bold: true }]
        case 'inactivity':
            return [label('Inactivity: '), { text: seconds(c.ticks), bold: true }]
        case 'full':
            return [label('Full cargo inventory')]
        case 'empty':
            return [label('Empty cargo inventory')]
        case 'not_empty':
            return [label('Has cargo')]
        case 'item_count':
            return [label('Item count: '), ...conditionSegments(c.condition)]
        case 'fluid_count':
            return [label('Fluid count: '), ...conditionSegments(c.condition)]
        case 'circuit':
            return [label('Circuit condition: '), ...conditionSegments(c.condition)]
        case 'fuel_item_count_all':
            return [label('Fuel item count (all): '), ...conditionSegments(c.condition)]
        case 'fuel_item_count_any':
            return [label('Fuel item count (any): '), ...conditionSegments(c.condition)]
        case 'fuel_full':
            return [label('Fuel full')]
        case 'robots_inactive':
            return [label('Robots inactive')]
        case 'passenger_present':
            return [label('Passenger present')]
        case 'passenger_not_present':
            return [label('Passenger not present')]
        case 'destination_full_or_no_path':
            return [label('Destination full or no path')]
        case 'specific_destination_full':
            return [label('Destination full: '), ...stationSegments(c.station)]
        case 'specific_destination_not_full':
            return [label('Destination not full: '), ...stationSegments(c.station)]
        case 'at_station':
            return [label('At station: '), ...stationSegments(c.station)]
        case 'not_at_station':
            return [label('Not at station: '), ...stationSegments(c.station)]
        case 'damage_taken':
            return [label('Damage taken: '), { text: `${c.damage ?? 0}`, bold: true }]
        default: {
            // unknown / newer condition type, show what we can
            const out: Segment[] = [label(humanize(c.type || 'unknown condition'))]
            if (c.condition) out.push(label(': '), ...conditionSegments(c.condition))
            if (c.station) out.push(label(': '), ...stationSegments(c.station))
            if (c.ticks !== undefined) out.push(label(`: ${seconds(c.ticks)}`))
            return out
        }
    }
}

function stationSegments(station?: string): Segment[] {
    if (station === undefined || station === '') {
        return [{ text: '(no station)', color: MUTED, italic: true }]
    }
    return richTextSegments(station, colors.text.normal, true)
}

function recordTitle(record: IScheduleRecord): Segment[] {
    if (record.station !== undefined) return stationSegments(record.station)
    if (record.rail) {
        return [
            {
                text: `Temporary stop (${record.rail.x}, ${record.rail.y})`,
                color: colors.text.normal,
                bold: true,
            },
        ]
    }
    return [{ text: '(no station)', color: MUTED, italic: true }]
}

/**
 * Wait conditions as lines. The first condition has no prefix, the others are prefixed with
 * "and" / "or" (in game "or" has lower precedence, so "or" lines start a new group).
 */
function waitConditionLines(
    conditions: readonly IWaitCondition[] | undefined,
    indent: number,
    emptyText: string
): Line[] {
    if (!conditions || conditions.length === 0) {
        return [
            {
                indent,
                kind: 'condition',
                gap: 2,
                segments: [{ text: emptyText, color: MUTED, italic: true }],
            },
        ]
    }
    return conditions.map((c, i) => {
        const compare = (c.compare_type || 'or').toLowerCase()
        const prefix: Segment[] = i === 0 ? [] : [{ pill: compare }, { text: '  ' }]
        return {
            indent: i !== 0 && compare === 'and' ? indent + 1 : indent,
            kind: 'condition',
            gap: i !== 0 && compare === 'or' ? 6 : 2,
            segments: [...prefix, ...waitConditionSegments(c)],
        }
    })
}

function sectionTitle(text: string, gap = 10): Line {
    return {
        indent: 0,
        gap,
        kind: 'section',
        segments: [{ text, color: colors.text.title, bold: true }],
    }
}

function getEntity(bp: Blueprint, entityNumber: number): Readonly<IEntity> | undefined {
    const e = bp.entities.get(entityNumber)
    if (e) return e.rawEntity
    return bp.unknownEntities.find(u => u.entity_number === entityNumber)
}

function stockSegments(bp: Blueprint, entityNumber: number): Segment[] {
    const e = getEntity(bp, entityNumber)
    const icon = e ? resolveIconName('entity', e.name) : undefined
    return [
        ...(icon ? [{ icon } as Segment] : [{ text: e ? e.name : '?', color: MUTED }]),
        { text: `#${entityNumber}  `, color: MUTED },
    ]
}

function scheduleLines(bp: Blueprint, schedule: ISchedule): Line[] {
    const lines: Line[] = []

    const train = getTrainStock(bp.stockConnections, schedule.locomotives[0])
    lines.push({
        indent: 0,
        segments: [
            { text: 'Train: ', color: colors.text.title, bold: true },
            ...train.flatMap(n => stockSegments(bp, n)),
        ],
    })
    lines.push({
        indent: 0,
        segments: [
            { text: 'Locomotives: ', color: colors.text.title, bold: true },
            ...schedule.locomotives.flatMap(n => stockSegments(bp, n)),
        ],
    })
    const group = !Array.isArray(schedule.schedule)
        ? (schedule.schedule as { group?: string }).group
        : undefined
    if (group) {
        lines.push({
            indent: 0,
            segments: [
                { text: 'Group: ', color: colors.text.title, bold: true },
                ...richTextSegments(group),
            ],
        })
    }

    const records = getRecords(schedule)
    lines.push(sectionTitle(`Stations (${records.length})`))
    if (records.length === 0) {
        lines.push({ indent: 0, segments: [{ text: 'No stations', color: MUTED, italic: true }] })
    }
    records.forEach((record, i) => {
        const flags: Segment[] = []
        if (record.temporary) flags.push({ text: '  temporary', color: MUTED, italic: true })
        if (record.created_by_interrupt) {
            flags.push({ text: '  created by interrupt', color: MUTED, italic: true })
        }
        if (record.allows_unloading === false) {
            flags.push({ text: '  unloading not allowed', color: MUTED, italic: true })
        }
        lines.push({
            indent: 0,
            gap: 6,
            kind: 'record',
            segments: [{ text: `${i + 1}.  `, color: MUTED }, ...recordTitle(record), ...flags],
        })
        lines.push(...waitConditionLines(record.wait_conditions, 1, 'No wait conditions'))
    })

    const interrupts = getInterrupts(schedule)
    lines.push(sectionTitle(`Interrupts (${interrupts.length})`))
    if (interrupts.length === 0) {
        lines.push({
            indent: 0,
            segments: [{ text: 'No interrupts', color: MUTED, italic: true }],
        })
    }
    for (const interrupt of interrupts) {
        lines.push({
            indent: 0,
            gap: 8,
            kind: 'interrupt',
            segments: [
                ...richTextSegments(
                    interrupt.name || '(unnamed interrupt)',
                    colors.text.title,
                    true
                ),
                {
                    text: interrupt.inside_interrupt
                        ? '   can trigger inside other interrupts'
                        : '   does not trigger inside other interrupts',
                    color: MUTED,
                    italic: true,
                },
            ],
        })
        lines.push({ indent: 1, segments: [{ text: 'Conditions', color: MUTED, bold: true }] })
        lines.push(...waitConditionLines(interrupt.conditions, 1, 'No conditions'))
        const targets = interrupt.targets || []
        lines.push({
            indent: 1,
            segments: [{ text: `Targets (${targets.length})`, color: MUTED, bold: true }],
        })
        if (targets.length === 0) {
            lines.push({
                indent: 1,
                kind: 'condition',
                segments: [{ text: 'No targets', color: MUTED, italic: true }],
            })
        }
        targets.forEach((target, i) => {
            lines.push({
                indent: 1,
                gap: 4,
                kind: 'record',
                segments: [{ text: `${i + 1}.  `, color: MUTED }, ...recordTitle(target)],
            })
            lines.push(...waitConditionLines(target.wait_conditions, 2, 'No wait conditions'))
        })
    }

    return lines
}

// ---------------------------------------------------------------------------------------------
// lines -> pixi

function drawLineBackground(
    g: Graphics,
    kind: LineKind,
    x: number,
    y: number,
    w: number,
    h: number
): void {
    switch (kind) {
        case 'section':
            drawShallow(g, x, y, w, h, factorioColors.subheader)
            break
        case 'record':
            drawShallow(g, x, y, w, h)
            break
        case 'interrupt':
            drawShallow(g, x, y, w, h, 0x4a4642)
            break
        case 'condition':
            drawRow(g, x, y, w, h)
            break
    }
}

function renderLines(lines: readonly Line[], width: number): Container {
    const root = new Container()
    const backgrounds = new Graphics()
    root.addChild(backgrounds)
    let y = 0
    for (const line of lines) {
        y += line.gap || 0
        const yStart = y
        const rowX = line.indent * INDENT
        const x0 = rowX + (line.kind ? ROW_PADDING : 0)
        const maxX = width - (line.kind ? ROW_PADDING : 0)
        let x = x0
        const newLine = (): void => {
            y += LINE_HEIGHT
            x = x0 + INDENT
        }
        for (const seg of line.segments) {
            if ('pill' in seg) {
                const pill = createPill(seg.pill)
                pill.position.set(x, y + (LINE_HEIGHT - pill.height) / 2)
                root.addChild(pill)
                x += pill.width
                continue
            }
            if ('icon' in seg) {
                if (x + ICON_SIZE > maxX) newLine()
                const icon = F.CreateIcon(seg.icon, ICON_SIZE, false)
                icon.position.set(x, y + (LINE_HEIGHT - ICON_SIZE) / 2)
                root.addChild(icon)
                x += ICON_SIZE + 2
                if (seg.quality && seg.quality !== 'normal') {
                    const q = new Text({
                        text: seg.quality.charAt(0).toUpperCase(),
                        style: getStyle(MUTED, '500', false),
                    })
                    q.position.set(x - 8, y + 8)
                    q.scale.set(0.7)
                    root.addChild(q)
                }
                continue
            }
            if (!seg.text) continue
            const style = getStyle(
                seg.color ?? colors.text.normal,
                seg.bold ? '500' : '300',
                !!seg.italic
            )
            // wrap long text at spaces
            const words = seg.text.split(/(?<= )/)
            let chunk = ''
            const flush = (): void => {
                if (!chunk) return
                const t = new Text({ text: chunk, style })
                t.position.set(x, y + (LINE_HEIGHT - t.height) / 2)
                root.addChild(t)
                x += t.width
                chunk = ''
            }
            for (const word of words) {
                const w = new Text({ text: chunk + word, style })
                const tooWide = x + w.width > maxX
                w.destroy()
                if (tooWide && (chunk || x > x0)) {
                    flush()
                    newLine()
                }
                chunk += word
            }
            flush()
        }
        y += LINE_HEIGHT
        if (line.kind) {
            drawLineBackground(backgrounds, line.kind, rowX, yStart, width - rowX, y - yStart)
        }
    }
    return root
}

// ---------------------------------------------------------------------------------------------

export class ScheduleViewer extends Dialog {
    private readonly m_Content: Container
    private readonly m_ViewportHeight: number
    private m_Scroll = 0

    /**
     * @param bp - blueprint to show the schedules of
     * @param index - index of the schedule to show
     * @param onNavigate - called with the new index when another schedule is selected
     * @param message - optional note shown above the schedule
     */
    public constructor(
        bp: Blueprint,
        index: number,
        onNavigate?: (index: number) => void,
        message?: string
    ) {
        const schedules = bp.schedules
        const schedule = schedules[index]
        const lines: Line[] = []
        if (message) {
            lines.push({ indent: 0, segments: [{ text: message, color: MUTED, italic: true }] })
        }
        if (schedule) {
            lines.push(...scheduleLines(bp, schedule))
        } else if (!message) {
            lines.push({
                indent: 0,
                segments: [
                    { text: 'This blueprint has no train schedules.', color: MUTED, italic: true },
                ],
            })
        }
        const hasNav = schedules.length > 1
        const top = HEADER_HEIGHT + (hasNav ? NAV_HEIGHT : 0)
        const maxHeight = Math.max(240, G.app.screen.height - 40)
        // inner content box (inside the deep panel)
        const innerX = PADDING + 4
        const innerWidth = WIDTH - innerX * 2
        let content = renderLines(lines, innerWidth)
        const overflows = top + content.height + PADDING * 2 + 8 > maxHeight
        if (overflows) {
            content.destroy({ children: true })
            content = renderLines(lines, innerWidth - SCROLLBAR_WIDTH - 4)
        }
        const height = Math.min(maxHeight, top + content.height + PADDING * 2 + 8)

        super(WIDTH, height)

        // frame + title bar
        const frame = drawFrame(new Graphics(), WIDTH, height)
        this.addChild(frame)

        const title = new Text({ text: 'Train schedule', style: styles.dialog.title })
        title.position.set(PADDING, 8)
        const ro = new Text({ text: '(read-only)', style: getStyle(MUTED, '300', true) })
        ro.position.set(title.x + title.width + 8, 14)
        this.addChild(title, ro)

        const close = new FactorioButton(24, 24, '✕', 'frame-action')
        close.position.set(WIDTH - PADDING - 24, 9)
        close.on('pointerdown', e => {
            e.stopPropagation()
            this.close()
        })
        const fillerX = ro.x + ro.width + 10
        drawDragFiller(frame, fillerX, 11, close.x - 8 - fillerX, 20)
        this.addChild(close)

        if (hasNav) {
            const label = new Text({
                text: `Schedule ${index + 1} of ${schedules.length}`,
                style: getStyle(colors.text.normal, '500', false),
            })
            const prev = new FactorioButton(28, 26, '◀')
            const next = new FactorioButton(28, 26, '▶')
            prev.position.set(PADDING, HEADER_HEIGHT)
            label.position.set(PADDING + 38, HEADER_HEIGHT + 4)
            next.position.set(PADDING + 48 + label.width, HEADER_HEIGHT)
            const go = (i: number): void => {
                if (onNavigate) onNavigate((i + schedules.length) % schedules.length)
            }
            prev.on('pointerdown', e => {
                e.stopPropagation()
                go(index - 1)
            })
            next.on('pointerdown', e => {
                e.stopPropagation()
                go(index + 1)
            })
            this.addChild(prev, label, next)
        }

        // inset panel holding the (scrollable) content
        const panelHeight = height - top - PADDING
        drawDeep(frame, PADDING, top, WIDTH - PADDING * 2, panelHeight)
        const viewportTop = top + 4
        this.m_ViewportHeight = panelHeight - 8
        this.m_Content = content
        content.position.set(innerX, viewportTop)
        const mask = new Graphics()
            .rect(innerX, viewportTop, innerWidth, this.m_ViewportHeight)
            .fill(0xffffff)
        this.addChild(mask, content)
        content.mask = mask

        if (overflows) {
            const trackX = innerX + innerWidth - SCROLLBAR_WIDTH
            const track = drawDeep(
                new Graphics(),
                trackX,
                viewportTop,
                SCROLLBAR_WIDTH,
                this.m_ViewportHeight
            )
            const thumbHeight = Math.max(
                24,
                (this.m_ViewportHeight * this.m_ViewportHeight) / content.height
            )
            const thumb = drawShallow(
                new Graphics(),
                0,
                0,
                SCROLLBAR_WIDTH - 2,
                thumbHeight,
                factorioColors.button
            )
            thumb.position.set(trackX + 1, viewportTop)
            this.addChild(track, thumb)

            // scroll with the mouse wheel
            const max = Math.max(0, content.height - this.m_ViewportHeight)
            this.on('wheel', e => {
                e.stopPropagation()
                this.m_Scroll = Math.max(
                    0,
                    Math.min(max, this.m_Scroll + Math.sign(e.deltaY) * LINE_HEIGHT * 2)
                )
                content.position.y = viewportTop - this.m_Scroll
                thumb.position.y =
                    viewportTop + (this.m_Scroll / max) * (this.m_ViewportHeight - thumbHeight)
            })
        }
    }

    /** Opens the viewer for the train the given rolling stock belongs to (or the first schedule) */
    public static forEntity(
        bp: Blueprint,
        entityNumber?: number
    ): { index: number; message?: string } {
        if (entityNumber === undefined) return { index: 0 }
        const index = findScheduleIndex(bp.schedules, bp.stockConnections, entityNumber)
        if (index !== -1) return { index }
        return { index: -1, message: `Train with #${entityNumber} has no schedule.` }
    }
}
