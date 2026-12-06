/**
 * Read-only helpers for train schedules (2.0 format).
 *
 * Nothing in here mutates the blueprint or its schedules: everything takes readonly data and returns
 * new readonly values. Editing schedules is not supported yet.
 */
import {
    IScheduleInterrupt,
    IScheduleRecord,
    ISchedule,
    IStockConnection,
    ITrainSchedule,
} from '../types'

const ROLLING_STOCK_TYPES = new Set([
    'locomotive',
    'cargo-wagon',
    'fluid-wagon',
    'artillery-wagon',
    'infinity-cargo-wagon',
])

export function isRollingStock(type: string): boolean {
    return ROLLING_STOCK_TYPES.has(type)
}

/** 2.0 schedules are `{ records, interrupts }`, pre 2.0 the schedule was the list of records */
export function normalizeSchedule(schedule: ISchedule): ITrainSchedule {
    const s = schedule.schedule
    if (Array.isArray(s)) return { records: s as readonly IScheduleRecord[] }
    return (s || {}) as ITrainSchedule
}

export function getRecords(schedule: ISchedule): readonly IScheduleRecord[] {
    return normalizeSchedule(schedule).records || []
}

export function getInterrupts(schedule: ISchedule): readonly IScheduleInterrupt[] {
    return normalizeSchedule(schedule).interrupts || []
}

/**
 * Returns the rolling stock (entity numbers) coupled with the given one, in coupling order.
 * Uses the blueprint's `stock_connections`; a lone stock returns just itself.
 */
export function getTrainStock(
    stockConnections: readonly IStockConnection[],
    entityNumber: number
): readonly number[] {
    const neighbours = new Map<number, Set<number>>()
    const link = (a: number, b: number): void => {
        if (a === undefined || b === undefined) return
        if (!neighbours.has(a)) neighbours.set(a, new Set())
        if (!neighbours.has(b)) neighbours.set(b, new Set())
        neighbours.get(a).add(b)
        neighbours.get(b).add(a)
    }
    for (const c of stockConnections) {
        link(c.stock, c.front)
        link(c.stock, c.back)
    }

    // connected component
    const component = new Set<number>([entityNumber])
    const queue = [entityNumber]
    while (queue.length) {
        const n = queue.pop()
        for (const m of neighbours.get(n) || []) {
            if (!component.has(m)) {
                component.add(m)
                queue.push(m)
            }
        }
    }
    if (component.size === 1) return [entityNumber]

    // walk the chain from one of its ends
    const ends = [...component].filter(n => neighbours.get(n).size <= 1)
    const start = ends.length ? Math.min(...ends) : entityNumber
    const ordered: number[] = []
    const seen = new Set<number>()
    let current = start
    while (current !== undefined && !seen.has(current)) {
        ordered.push(current)
        seen.add(current)
        current = [...neighbours.get(current)].find(n => !seen.has(n))
    }
    // in case the chain is not linear, still list everything
    for (const n of component) {
        if (!seen.has(n)) ordered.push(n)
    }
    return ordered
}

/** Index of the schedule that belongs to the train containing the given rolling stock, or -1 */
export function findScheduleIndex(
    schedules: readonly ISchedule[],
    stockConnections: readonly IStockConnection[],
    entityNumber: number
): number {
    const train = new Set(getTrainStock(stockConnections, entityNumber))
    return schedules.findIndex(s => s.locomotives.some(l => train.has(l)))
}

export type RichTextSegment =
    | { readonly kind: 'text'; readonly text: string; readonly color?: string }
    | {
          readonly kind: 'icon'
          /** rich text tag type, ex: item, fluid, virtual-signal, entity, recipe, quality */
          readonly type: string
          readonly name: string
          readonly quality?: string
          readonly color?: string
      }

const ICON_TAGS = new Set([
    'item',
    'fluid',
    'virtual-signal',
    'entity',
    'recipe',
    'technology',
    'tile',
    'item-group',
    'achievement',
    'equipment',
    'quality',
    'planet',
    'space-location',
    'space-age',
    'asteroid-chunk',
    'img',
    'armor',
    'train',
    'train-stop',
    'gps',
    'special-item',
    'shortcut',
    'tooltip',
])

/**
 * Splits factorio rich text into text and icon segments.
 * `[color=...]`/`[font=...]` are applied/stripped, `[item=iron-plate,quality=rare]` keeps the quality.
 */
export function parseRichText(text: string): readonly RichTextSegment[] {
    const out: RichTextSegment[] = []
    const colorStack: string[] = []
    const color = (): string | undefined => colorStack[colorStack.length - 1]
    const re = /\[(\/?)([a-z-]+)(?:=([^\]]*))?\]/g
    let last = 0
    let m: RegExpExecArray
    const pushText = (t: string): void => {
        if (!t) return
        const prev = out[out.length - 1]
        if (prev && prev.kind === 'text' && prev.color === color()) {
            out[out.length - 1] = { ...prev, text: prev.text + t }
        } else {
            out.push({ kind: 'text', text: t, color: color() })
        }
    }
    while ((m = re.exec(text)) !== null) {
        const [whole, closing, tag, value] = m
        const isColor = tag === 'color'
        const isFont = tag === 'font'
        if (!isColor && !isFont && (closing || !ICON_TAGS.has(tag) || value === undefined)) {
            continue // not a rich text tag, keep it as text
        }
        pushText(text.slice(last, m.index))
        last = m.index + whole.length
        if (isColor) {
            if (closing) colorStack.pop()
            else colorStack.push(value)
        } else if (isFont) {
            // fonts are ignored
        } else {
            const [name, ...rest] = value.split(',')
            const quality = rest.map(r => r.split('=')).find(([k]) => k === 'quality')?.[1]
            out.push({ kind: 'icon', type: tag, name, quality, color: color() })
        }
    }
    pushText(text.slice(last))
    return out
}

/** Plain text version of a rich text string, ex: `[item=iron-plate] Iron` -> `[iron-plate] Iron` */
export function richTextToPlain(text: string): string {
    return parseRichText(text)
        .map(s => (s.kind === 'text' ? s.text : `[${s.name}]`))
        .join('')
}
