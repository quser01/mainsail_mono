import { describe, expect, it } from 'vitest'
import {
    LANE_MIN_SPAN,
    laneGrid,
    laneLabel,
    laneScale,
    laneSmoothed,
    namedSensorColor,
    sensorKind,
    smooth,
} from '@/plugins/tempChartLanes'
import { buildSeries } from '@/store/printer/tempHistory/helpers'
import { themes } from '@/store/variables'

describe('plugins/tempChartLanes', () => {
    it.each([
        ['stepper_x', 'stepper'],
        ['Stepper X1', 'stepper'],
        ['tmc5160_y', 'stepper'],
        ['mcu', 'chip'],
        ['EBB36', 'chip'],
        ['raspberry_pi', 'chip'],
        ['host', 'chip'],
        ['beacon_coil', null],
        ['chamber', null],
        ['pid_test', null], // "pi" must be a whole word
    ])('recognizes %s as %s', (name, kind) => {
        expect(sensorKind(name)).toBe(kind)
    })

    it('smooths only steppers and boards, not heaters or other sensors', () => {
        expect(laneSmoothed('temperature_sensor stepper_x')).toBe(true)
        expect(laneSmoothed('temperature_sensor EBB36')).toBe(true)
        expect(laneSmoothed('temperature_sensor beacon_coil')).toBe(false)
        expect(laneSmoothed('extruder')).toBe(false)
        expect(laneSmoothed('heater_generic mcu_heater')).toBe(false)
    })

    it('flattens reading noise and keeps the gaps', () => {
        const noisy: (number | null)[] = Array.from({ length: 120 }, (_, i) => 50 + (i % 2 ? 0.5 : -0.5))
        noisy[60] = null
        const smoothed = smooth(noisy)

        expect(smoothed[60]).toBeNull()
        const inner = smoothed.slice(20, 100).filter((v): v is number => v !== null)
        expect(Math.max(...inner) - Math.min(...inner)).toBeLessThan(0.1)
    })

    it('does not lag behind a ramp', () => {
        const ramp = Array.from({ length: 100 }, (_, i) => i)
        const smoothed = smooth(ramp)

        expect(smoothed[50]).toBeCloseTo(50, 5)
        expect(smooth([1], 30)).toEqual([1])
        expect(smooth([1, 2, 3], 1)).toEqual([1, 2, 3])
    })

    it('scales a band around values and target, at least LANE_MIN_SPAN wide', () => {
        const [low, high] = laneScale([55, 55.5, 56])
        expect(high - low).toBeGreaterThanOrEqual(LANE_MIN_SPAN)
        expect((low + high) / 2).toBeCloseTo(55.5)

        const [lowT, highT] = laneScale([200, 210], 245)
        expect(lowT).toBeLessThan(200)
        expect(highT).toBeGreaterThan(245)

        expect(laneScale([null, null])).toEqual([0, LANE_MIN_SPAN])
    })

    it('puts the bands in two columns from 6 sensors on', () => {
        expect(laneGrid(0, 600, 300)).toEqual([])

        const one = laneGrid(5, 600, 400)
        expect(new Set(one.map((box) => box.left)).size).toBe(1)

        const two = laneGrid(9, 600, 400)
        expect(new Set(two.map((box) => box.left)).size).toBe(2)
        two.forEach((box) => {
            expect(box.width).toBeGreaterThan(0)
            expect(box.top + box.height).toBeLessThanOrEqual(400)
        })
    })

    it('makes readable labels', () => {
        expect(laneLabel('temperature_sensor stepper_x1')).toBe('Stepper X1')
        expect(laneLabel('temperature_sensor EBB36')).toBe('EBB36')
        expect(laneLabel('heater_bed')).toBe('Heater Bed')
    })

    it('picks theme colors by the first matching word of the name', () => {
        const rules = { mcu: '#CC5DE8', ebb: '#FFD43B' }

        expect(namedSensorColor('temperature_sensor mcu', rules)).toBe('#CC5DE8')
        expect(namedSensorColor('temperature_sensor ebb_mcu', rules)).toBe('#FFD43B')
        expect(namedSensorColor('temperature_sensor xmcu', rules)).toBeNull()
        expect(namedSensorColor('temperature_sensor mcu', undefined)).toBeNull()
        // a key with "_" is matched on the whole name
        expect(namedSensorColor('heater_bed', { heater_bed: '#4DABF7' })).toBe('#4DABF7')
        expect(namedSensorColor('heater_generic heater_bed_2', { heater_bed: '#4DABF7' })).toBe('#4DABF7')
    })

    it('gives the monolith-v3 colors to new series, but a stored color wins', () => {
        const theme = themes.find((t) => t.name === 'monolith-v3')
        expect(theme?.chartLanes).toBe(true)

        const keys = [
            'extruder-temperature',
            'extruder-target',
            'heater_bed-temperature',
            'temperature_sensor mcu-temperature',
            'temperature_sensor stepper_x-temperature',
            'temperature_sensor stepper_y-temperature',
        ]
        const stored = (name: string) => (name === 'extruder' ? '#123456' : null)
        const series = buildSeries(keys, stored, theme?.chartColors)
        const color = (name: string) => series.find((s) => s.name === name)?.lineStyle.color

        expect(color('extruder-temperature')).toBe('#123456')
        expect(color('heater_bed-temperature')).toBe('#4DABF7')
        expect(color('temperature_sensor mcu-temperature')).toBe('#CC5DE8')
        expect(color('temperature_sensor stepper_x-temperature')).toBe(theme?.chartColors?.palette?.[0])
        expect(color('temperature_sensor stepper_y-temperature')).toBe(theme?.chartColors?.palette?.[1])
    })

    it('keeps the usual Mainsail colors without a theme', () => {
        const series = buildSeries(['heater_bed-temperature', 'temperature_sensor mcu-temperature'], () => null)

        expect(series[0].lineStyle.color).toBe('#2196F3')
        expect(series[1].lineStyle.color).toBe('#F44336')
    })
})
