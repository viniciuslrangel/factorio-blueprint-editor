export function publicPath(path: string): string {
    const base = import.meta.env.BASE_URL || '/'
    const root = base.endsWith('/') ? base : `${base}/`
    return `${root}${path.replace(/^\//, '')}`
}
