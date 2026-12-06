/*
 * "Lanes" mode of the temperature chart (theme option `chartLanes`, used by monolith-v3).
 *
 * With one shared scale a stepper at 55 °C and a nozzle at 250 °C are both flat lines.
 * In lanes mode every visible sensor gets its own band with its own scale, tight around its
 * values and its target, so small changes are readable. Same rules as the KlipperScreen
 * monolith-v3 theme (ks_includes/widgets/heatergraph.py).
 */

/** °C: a 1 °C wobble must not fill the whole band */
export const LANE_MIN_SPAN = 6
/** room above and below the line */
export const LANE_MARGIN = 1.3
/** sensors: from here on the bands go in two columns */
export const LANE_TWO_COLUMNS_FROM = 6
/** px: smallest band height, so the scale values of two bands don't overlap */
export const LANE_MIN_HEIGHT = 56
/** steppers and boards are drawn as a moving average of this many samples (1 per second) */
export const LANE_SMOOTH_SAMPLES = 30

const STEPPER_WORDS = ['stepper', 'motor', 'tmc']
const CHIP_WORDS = ['mcu', 'ebb', 'host', 'rpi', 'cpu', 'chip', 'raspberry']

export const nameWords = (name: string): string[] =>
    name
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean)

/** 'stepper', 'chip' or null, from the words of the sensor name ("pi" must be a whole word) */
export const sensorKind = (name: string): 'stepper' | 'chip' | null => {
    const words = nameWords(name)
    if (words.some((w) => STEPPER_WORDS.some((p) => w.startsWith(p)))) return 'stepper'
    if (words.some((w) => w === 'pi' || CHIP_WORDS.some((p) => w.startsWith(p)))) return 'chip'

    return null
}

/**
 * Steppers and boards change slowly but read in coarse steps (0.5 °C or more): in a band
 * zoomed to a few degrees every step looks like a spike, so their line is a moving average.
 * Only plain temperature sensors: heaters and fans keep their real readings.
 */
export const laneSmoothed = (objectName: string): boolean => {
    const space = objectName.indexOf(' ')
    if (space === -1 || objectName.slice(0, space) !== 'temperature_sensor') return false

    return sensorKind(objectName.slice(space + 1)) !== null
}

/** Centered moving average; null (no reading) stays null and is not averaged in */
export const smooth = (values: (number | null)[], window = LANE_SMOOTH_SAMPLES): (number | null)[] => {
    if (window <= 1 || values.length < 2) return [...values]

    const sums = [0]
    const counts = [0]
    values.forEach((v, i) => {
        sums.push(sums[i] + (v ?? 0))
        counts.push(counts[i] + (v === null ? 0 : 1))
    })

    const half = Math.floor(window / 2)
    const n = values.length

    return values.map((v, i) => {
        if (v === null) return null
        const a = Math.max(0, i - half)
        const b = Math.min(n, i + half + 1)

        return (sums[b] - sums[a]) / (counts[b] - counts[a])
    })
}

/** [low, high] of a band: data and target in the middle, at least LANE_MIN_SPAN wide */
export const laneScale = (values: (number | null)[], target: number | null = null): [number, number] => {
    const vals = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
    if (target !== null && target > 0) vals.push(target)
    if (!vals.length) return [0, LANE_MIN_SPAN]

    const lo = Math.min(...vals)
    const hi = Math.max(...vals)
    const mid = (lo + hi) / 2
    const span = Math.max(LANE_MIN_SPAN, hi - lo) * LANE_MARGIN

    return [mid - span / 2, mid + span / 2]
}

export interface LaneBox {
    left: number
    top: number
    width: number
    height: number
}

/**
 * Position of each band in pixels. `labelWidth` is the room for the scale values on the left,
 * `bottom` the room for the time axis under the last row.
 */
export const laneGrid = (
    count: number,
    width: number,
    height: number,
    options: { labelWidth?: number; top?: number; bottom?: number; gap?: number; right?: number } = {}
): LaneBox[] => {
    if (count <= 0) return []

    const { labelWidth = 34, top = 8, bottom = 24, gap = 6, right = 8 } = options
    const cols = count >= LANE_TWO_COLUMNS_FROM ? 2 : 1
    const rows = Math.ceil(count / cols)
    const colWidth = (width - right) / cols
    const laneHeight = Math.max(1, (height - top - bottom - gap * (rows - 1)) / rows)

    return Array.from({ length: count }, (_, idx) => {
        const col = Math.floor(idx / rows)
        const row = idx % rows
        const x0 = col * colWidth + labelWidth
        const x1 = (col + 1) * colWidth - (cols > 1 && col === 0 ? gap * 2 : 0)

        return {
            left: x0,
            top: top + row * (laneHeight + gap),
            width: Math.max(1, x1 - x0),
            height: laneHeight,
        }
    })
}

/** 'temperature_sensor stepper_x' -> 'Stepper X' */
export const laneLabel = (objectName: string): string => {
    const name = objectName
        .slice(objectName.indexOf(' ') + 1)
        .replace(/_/g, ' ')
        .trim()
    const label = name
        .split(/\s+/)
        .map((w) => (w === w.toUpperCase() ? w : w.charAt(0).toUpperCase() + w.slice(1)))
        .join(' ')

    return label || objectName
}

/**
 * Color of a sensor from the theme rules: a key the whole name starts with (e.g. heater_bed),
 * otherwise the first word of the name that starts with a key (ebb_mcu is the EBB board)
 */
export const namedSensorColor = (objectName: string, rules: Record<string, string> | undefined): string | null => {
    if (!rules) return null

    const name = objectName.slice(objectName.indexOf(' ') + 1)
    const entries = Object.entries(rules).map(([key, color]) => [key.toLowerCase(), color] as const)
    const whole = entries.find(([key]) => /[^a-z0-9]/.test(key) && name.toLowerCase().startsWith(key))
    if (whole) return whole[1]

    for (const word of nameWords(name)) {
        const match = entries.find(([key]) => word.startsWith(key))
        if (match) return match[1]
    }

    return null
}
