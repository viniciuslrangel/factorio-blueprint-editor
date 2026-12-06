import { Container, Graphics, Text, TextStyle } from 'pixi.js'

/**
 * Drawing helpers that mimic the look of the Factorio GUI (beveled frames, inset "deep" panels,
 * shallow rows, gray buttons, the draggable title bar filler...).
 */

export const factorioColors = {
    frame: 0x313031,
    frameOuter: 0x000000,
    frameLight: 0x4b4a4b,
    frameDark: 0x1a1a1a,
    deep: 0x242324,
    deepShadow: 0x0f0f0f,
    deepLight: 0x464546,
    shallow: 0x403f40,
    shallowLight: 0x5c5b5c,
    shallowDark: 0x1e1e1e,
    row: 0x2d2c2d,
    subheader: 0x464546,
    button: 0x8e8e8e,
    buttonLight: 0xc2c2c2,
    buttonDark: 0x4a4a4a,
    buttonHover: 0xf0a33b,
    closeButton: 0x3c3b3c,
    title: 0xffe6c0,
    text: 0xffffff,
    buttonText: 0x000000,
}

/** Rectangle with a 1px bevel: `light` on the top/left edges, `dark` on the bottom/right ones */
export function bevelRect(
    g: Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    fill: number,
    light: number,
    dark: number
): Graphics {
    g.rect(x, y, w, h).fill(fill)
    g.rect(x, y, w, 1).fill(light)
    g.rect(x, y, 1, h).fill(light)
    g.rect(x, y + h - 1, w, 1).fill(dark)
    g.rect(x + w - 1, y, 1, h).fill(dark)
    return g
}

/** Outer window frame (black outline + light inner rim) */
export function drawFrame(g: Graphics, w: number, h: number): Graphics {
    g.rect(0, 0, w, h).fill(factorioColors.frameOuter)
    bevelRect(
        g,
        1,
        1,
        w - 2,
        h - 2,
        factorioColors.frame,
        factorioColors.frameLight,
        factorioColors.frameDark
    )
    return g
}

/** Dark inset panel ("inside deep frame") */
export function drawDeep(g: Graphics, x: number, y: number, w: number, h: number): Graphics {
    return bevelRect(
        g,
        x,
        y,
        w,
        h,
        factorioColors.deep,
        factorioColors.deepShadow,
        factorioColors.deepLight
    )
}

/** Lighter raised panel ("inside shallow frame") */
export function drawShallow(
    g: Graphics,
    x: number,
    y: number,
    w: number,
    h: number,
    fill = factorioColors.shallow
): Graphics {
    return bevelRect(g, x, y, w, h, fill, factorioColors.shallowLight, factorioColors.shallowDark)
}

/** Slightly inset row */
export function drawRow(g: Graphics, x: number, y: number, w: number, h: number): Graphics {
    return bevelRect(
        g,
        x,
        y,
        w,
        h,
        factorioColors.row,
        factorioColors.deepShadow,
        factorioColors.deepLight
    )
}

/** The ridged filler of a draggable title bar */
export function drawDragFiller(g: Graphics, x: number, y: number, w: number, h: number): Graphics {
    if (w <= 4) return g
    drawDeep(g, x, y, w, h)
    for (let ly = y + 3; ly < y + h - 2; ly += 4) {
        g.rect(x + 3, ly, w - 6, 1).fill(factorioColors.deepLight)
        g.rect(x + 3, ly + 1, w - 6, 1).fill(factorioColors.deepShadow)
    }
    return g
}

const buttonTextStyle = new TextStyle({
    fill: factorioColors.buttonText,
    fontFamily: "'Roboto', sans-serif",
    fontWeight: '700',
    fontSize: 14,
})
const closeTextStyle = new TextStyle({
    fill: factorioColors.text,
    fontFamily: "'Roboto', sans-serif",
    fontWeight: '700',
    fontSize: 14,
})

/** Gray (or dark, for frame actions like close) button with a text glyph */
export class FactorioButton extends Container {
    private readonly m_Bg = new Graphics()

    public constructor(
        private readonly m_Width: number,
        private readonly m_Height: number,
        text: string,
        private readonly m_Kind: 'normal' | 'frame-action' = 'normal'
    ) {
        super()
        this.eventMode = 'static'
        this.cursor = 'pointer'
        this.addChild(this.m_Bg)
        const t = new Text({
            text,
            style: m_Kind === 'normal' ? buttonTextStyle : closeTextStyle,
        })
        t.anchor.set(0.5)
        t.position.set(m_Width / 2, m_Height / 2)
        this.addChild(t)
        this.draw(false)
        this.on('pointerover', () => this.draw(true))
        this.on('pointerout', () => this.draw(false))
    }

    private draw(hover: boolean): void {
        const g = this.m_Bg.clear()
        g.rect(0, 0, this.m_Width, this.m_Height).fill(factorioColors.frameOuter)
        const fill = hover
            ? factorioColors.buttonHover
            : this.m_Kind === 'normal'
              ? factorioColors.button
              : factorioColors.closeButton
        bevelRect(
            g,
            1,
            1,
            this.m_Width - 2,
            this.m_Height - 2,
            fill,
            this.m_Kind === 'normal' ? factorioColors.buttonLight : factorioColors.shallowLight,
            factorioColors.buttonDark
        )
    }
}

/** Small gray "and" / "or" label button, like the compare type toggles of the schedule GUI */
export function createPill(text: string, w = 32, h = 18): Container {
    const c = new Container()
    const g = new Graphics()
    g.rect(0, 0, w, h).fill(factorioColors.frameOuter)
    bevelRect(
        g,
        1,
        1,
        w - 2,
        h - 2,
        factorioColors.button,
        factorioColors.buttonLight,
        factorioColors.buttonDark
    )
    const t = new Text({ text, style: buttonTextStyle })
    t.scale.set(0.85)
    t.anchor.set(0.5)
    t.position.set(w / 2, h / 2)
    c.addChild(g, t)
    return c
}
