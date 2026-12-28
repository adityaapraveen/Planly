// Compare only explicit metric width declarations on the same page. Never
// infer units from drawing scale or combine numbers from adjacent text runs.
const declaration = /^(?:door\s+)?(D-?\d{1,5}[A-Z]?)\s+width\s*[:=]?\s*(\d{1,5}(?:\.\d{1,4})?)\s*(mm|cm|m)$/i
const unitScale = { mm: 1, cm: 10, m: 1000 }

export function isDoorWidthPair(first, second) {
    const tag = declaration.exec(first)?.[1].toUpperCase()
    return !!tag && tag === declaration.exec(second)?.[1].toUpperCase()
}

export function checkDoorWidths(lines) {
    const doors = new Map()
    for (const line of lines) {
        const match = declaration.exec(line)
        if (!match) continue
        const [, tag, value, unit] = match
        const mm = Math.round(Number(value) * unitScale[unit.toLowerCase()] * 10000) / 10000
        if (mm <= 0) continue
        const id = tag.toUpperCase()
        if (!doors.has(id)) doors.set(id, new Map())
        if (!doors.get(id).has(mm)) doors.get(id).set(mm, line)
    }
    return [...doors].flatMap(([tag, widths]) => {
        if (widths.size < 2) return []
        const [first, second] = widths.values()
        return [{ tag, first, second }]
    })
}
