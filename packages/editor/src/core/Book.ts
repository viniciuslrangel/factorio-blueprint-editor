import { IBlueprint, IBlueprintBook, IBlueprintBookEntry, IIcon } from '../types'
import { Blueprint, getFactorioVersion } from './Blueprint'

class Book {
    private _active: Blueprint
    private _activeIndex: number
    private readonly blueprints: IBlueprintBookEntry[]

    private readonly label?: string
    private readonly description?: string
    private readonly icons?: IIcon[]
    private readonly version?: number
    /** Top level book keys that FBE doesn't know about, kept verbatim */
    private readonly unknownData: Readonly<Record<string, unknown>> = {}
    /** Non fatal problems found while importing (unknown names, ...) */
    public readonly importWarnings: string[] = []

    public constructor(data: IBlueprintBook) {
        if (data) {
            this._activeIndex = getFlattenedActiveIndex(data.blueprints, data.active_index || 0)
            this.blueprints = data.blueprints || []
            this.label = data.label
            this.description = data.description
            this.icons = data.icons
            this.version = data.version
            this.unknownData = Object.fromEntries(
                Object.entries(data).filter(([k]) => !KNOWN_BOOK_KEYS.has(k))
            )
        } else {
            this._activeIndex = 0
            this.blueprints = []
        }
    }

    public get activeIndex(): number {
        return this._activeIndex
    }

    public get lastBookIndex(): number {
        return countNestedBlueprints(this.blueprints) - 1
    }

    private saveActiveBlueprint(): number {
        if (this._active) {
            const [, activeIndex] = saveBlueprint(
                this.blueprints,
                this._activeIndex,
                this._active.serialize()
            )
            return activeIndex
        }
        return 0
    }

    public selectBlueprint(index?: number): Blueprint {
        this.saveActiveBlueprint()

        if (index !== undefined) {
            this._activeIndex = index < 0 || index > this.lastBookIndex ? 0 : index
        }

        const blueprint = getBlueprintAtFlattenedActiveIndex(this.blueprints, this._activeIndex)
        const bp = new Blueprint(blueprint)
        this._active = bp
        return bp
    }

    public serialize(): IBlueprintBook {
        const activeIndex = this.saveActiveBlueprint()

        return {
            ...this.unknownData,
            blueprints: this.blueprints.map((v, index) => ({ ...v, index })),
            item: 'blueprint-book',
            active_index: activeIndex,
            version: Math.max(this.version || 0, getFactorioVersion()),
            label: this.label,
            description: this.description,
            icons: this.icons,
        }
    }
}

/** Top level book keys that are handled by the Book class */
const KNOWN_BOOK_KEYS = new Set<string>([
    'version',
    'item',
    'active_index',
    'blueprints',
    'label',
    'description',
    'icons',
])

function countNestedBlueprints(bps: IBlueprintBookEntry[] = [], includePlanners = false): number {
    return bps.reduce((count, { blueprint, blueprint_book }) => {
        if (blueprint_book) {
            return count + countNestedBlueprints(blueprint_book.blueprints, includePlanners)
        } else if (blueprint || includePlanners) {
            return count + 1
        } else {
            return count
        }
    }, 0)
}

function getFlattenedActiveIndex(bps: IBlueprintBookEntry[] = [], active_index: number): number {
    if (!bps[active_index]) return 0
    {
        const { upgrade_planner, deconstruction_planner, blueprint_book } = bps[active_index]

        if (
            upgrade_planner ||
            deconstruction_planner ||
            (blueprint_book && countNestedBlueprints(blueprint_book.blueprints) === 0)
        ) {
            return 0
        }
    }

    let res = active_index

    for (let i = 0; i < active_index; i++) {
        const { upgrade_planner, deconstruction_planner, blueprint_book } = bps[i]

        if (blueprint_book) {
            res += countNestedBlueprints(blueprint_book.blueprints) - 1
        } else if (upgrade_planner || deconstruction_planner) {
            res -= 1
        }
    }

    const { blueprint_book } = bps[active_index]

    if (blueprint_book) {
        res += getFlattenedActiveIndex(blueprint_book.blueprints, blueprint_book.active_index)
    }

    return res
}

function getBlueprintAtFlattenedActiveIndex(bps: IBlueprintBookEntry[], index: number): IBlueprint {
    const search = (bps: IBlueprintBookEntry[] = [], index: number): number | IBlueprint => {
        let i = index
        for (const { blueprint, blueprint_book } of bps) {
            if (blueprint) {
                if (i === 0) return blueprint
                i -= 1
            } else if (blueprint_book) {
                const ret = search(blueprint_book.blueprints, i)
                if (typeof ret === 'number') {
                    i = ret
                } else {
                    return ret
                }
            }
        }
        return i
    }

    const ret = search(bps, index)
    return typeof ret === 'number' ? undefined : ret
}

function saveBlueprint(
    bps: IBlueprintBookEntry[] = [],
    index: number,
    bp: IBlueprint
): [number, number] {
    let i = index
    for (let j = 0; j < bps.length; j++) {
        const { blueprint, blueprint_book } = bps[j]
        if (blueprint) {
            if (i === 0) {
                bps[j].blueprint = bp
                return [undefined, j]
            }
            i -= 1
        } else if (blueprint_book) {
            const [newI, activeIndex] = saveBlueprint(blueprint_book.blueprints, i, bp)
            if (newI === undefined) {
                blueprint_book.active_index = activeIndex
                return [undefined, j]
            } else {
                i = newI
            }
        }
    }
    return [i, undefined]
}

export { Book }
