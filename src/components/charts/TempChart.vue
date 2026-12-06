<template>
    <e-chart
        ref="tempchart"
        v-observe-visibility="visibilityChanged"
        :option="activeOptions"
        :init-options="initOptions"
        :autoresize="true"
        :style="tempchartStyle"
        class="w-100"
        @mouseenter.native="hoverChart = true"
        @mouseleave.native="hoverChart = false" />
</template>

<script lang="ts">
import { convertName } from '@/plugins/helpers'
import Component from 'vue-class-component'
import { Mixins, Ref, Watch } from 'vue-property-decorator'
import BaseMixin from '../mixins/base'
import { PrinterTempHistoryStateSerie, PrinterTempHistoryStateSourceEntry } from '@/store/printer/tempHistory/types'
import type { ECharts } from 'echarts/core'
import type { ECBasicOption, TopLevelFormatterParams, TooltipPositionCallback } from 'echarts/types/dist/shared.d'
import type { EChartRef } from '@/types/echarts'
import { mdiClock } from '@mdi/js'
import { datasetTypesInPercents, themes } from '@/store/variables'
import type { Theme } from '@/store/types'
import ThemeMixin from '../mixins/theme'
import {
    laneGrid,
    laneLabel,
    laneScale,
    laneSmoothed,
    LANE_MIN_HEIGHT,
    LANE_TWO_COLUMNS_FROM,
    smooth,
} from '@/plugins/tempChartLanes'

interface TempChartTooltipPosition {
    top: number
    left?: number
    right?: number
}

@Component
export default class TempChart extends Mixins(BaseMixin, ThemeMixin) {
    @Ref('tempchart') readonly tempchart!: EChartRef | undefined

    hoverChart = false
    isVisible = true
    /**
     * One object for the whole life of the chart: vue-echarts disposes and creates the chart again
     * whenever init-options changes, and an inline object is a new one at every render (in lanes
     * mode the component renders every second).
     */
    readonly initOptions = { renderer: 'svg' }
    /** lanes mode: the source drawn in the chart (not updated while the chart is hovered or hidden) */
    laneSource: PrinterTempHistoryStateSourceEntry[] = []
    laneWidth = 0
    laneResizeObserver: ResizeObserver | null = null

    get activeOptions(): ECBasicOption {
        return this.lanesMode ? this.laneOptions : this.chartOptions
    }

    /** One band per sensor, each with its own scale (theme option `chartLanes`) */
    get lanesMode(): boolean {
        return this.theme.chartLanes === true
    }

    /** Objects shown as bands: the visible `-temperature` series, in the order of the series */
    get laneObjects(): { name: string; color: string; hasTarget: boolean }[] {
        const selected = this.selectedLegends ?? {}

        return this.series
            .filter((serie) => serie.name.endsWith('-temperature') && selected[serie.name] !== false)
            .map((serie) => {
                const name = serie.name.slice(0, serie.name.lastIndexOf('-'))

                return {
                    name,
                    color: serie.lineStyle.color,
                    hasTarget: this.series.some((s) => s.name === `${name}-target`),
                }
            })
    }

    get laneOptions(): ECBasicOption {
        const objects = this.laneObjects
        const source = this.laneSource
        const boxes = laneGrid(objects.length, this.laneWidth || 600, this.chartHeight, { gap: 12 })
        const rows = objects.length >= LANE_TWO_COLUMNS_FROM ? Math.ceil(objects.length / 2) : objects.length
        const dates = source.map((entry) => entry.date.getTime())
        const last = dates.length ? dates[dates.length - 1] : Date.now()
        const first = dates.length ? dates[0] : last - this.maxHistory * 1000
        const values = (name: string, type: string): (number | null)[] =>
            source.map((entry) => {
                const value = entry[`${name}-${type}`]

                return typeof value === 'number' ? value : null
            })

        const grid: Record<string, unknown>[] = []
        const xAxis: Record<string, unknown>[] = []
        const yAxis: Record<string, unknown>[] = []
        const series: Record<string, unknown>[] = []

        objects.forEach((object, index) => {
            const raw = values(object.name, 'temperature')
            const temps = laneSmoothed(object.name) ? smooth(raw) : raw
            const targets = object.hasTarget ? values(object.name, 'target') : []
            const target = [...targets].reverse().find((value) => value !== null) ?? null
            const showTarget = target !== null && target > 0
            const [low, high] = laneScale(temps, showTarget ? target : null)
            const current = [...raw].reverse().find((value) => value !== null) ?? null
            const lastRow = index % rows === rows - 1 || index === objects.length - 1

            let name = `${laneLabel(object.name)}  ${current !== null ? current.toFixed(1) + '°' : '--'}`
            if (showTarget) name += ` / ${Math.round(target)}°`

            grid.push({ ...boxes[index] })
            xAxis.push({
                type: 'time',
                gridIndex: index,
                min: first,
                max: last,
                splitNumber: 4,
                axisTick: { show: false },
                axisLine: { lineStyle: { color: this.fgColorFaint } },
                splitLine: { show: false },
                axisLabel: { show: lastRow, color: this.fgColorLow, formatter: this.timeFormat, hideOverlap: true },
            })
            yAxis.push({
                type: 'value',
                gridIndex: index,
                min: low,
                max: high,
                interval: high - low,
                name,
                nameLocation: 'end',
                nameGap: -14,
                nameTextStyle: { color: object.color, align: 'left', padding: [0, 0, 0, 6], fontWeight: 'bold' },
                splitLine: { show: true, lineStyle: { color: this.fgColorFaint } },
                axisLine: { show: false },
                axisLabel: {
                    color: this.fgColorMid,
                    fontSize: 10,
                    margin: 4,
                    formatter: (value: number) => Math.round(value).toString(),
                },
            })
            series.push({
                id: `${object.name}-temperature`,
                name: `${object.name}-temperature`,
                type: 'line',
                xAxisIndex: index,
                yAxisIndex: index,
                showSymbol: false,
                animation: false,
                silent: true,
                lineStyle: { color: object.color, width: 2 },
                itemStyle: { color: object.color },
                areaStyle: { color: object.color, opacity: 0.12 },
                data: dates.map((date, i) => [date, temps[i]]),
            })
            if (showTarget)
                series.push({
                    id: `${object.name}-target`,
                    name: `${object.name}-target`,
                    type: 'line',
                    xAxisIndex: index,
                    yAxisIndex: index,
                    showSymbol: false,
                    animation: false,
                    silent: true,
                    lineStyle: { color: object.color, width: 1, type: 'dashed', opacity: 0.7 },
                    data: dates.map((date, i) => [date, targets[i]]),
                })
        })

        return {
            renderer: 'svg',
            animation: false,
            tooltip: { show: false },
            grid,
            xAxis,
            yAxis,
            series,
        }
    }

    get chartOptions(): ECBasicOption {
        return {
            renderer: 'svg',
            animation: false,
            tooltip: this.tooltip,
            grid: {
                top: 35,
                right: this.gridRight,
                bottom: 30,
                left: 25,
            },
            legend: {
                animation: false,
                show: false,
                selected: this.selectedLegends,
            },
            xAxis: {
                type: 'time',
                splitNumber: 5,
                minInterval: 60 * 1000,
                splitLine: {
                    show: true,
                    lineStyle: {
                        color: this.fgColorFaint,
                    },
                },
                axisLabel: {
                    color: this.fgColorLow,
                    margin: 10,
                    formatter: this.timeFormat,
                },
            },
            yAxis: this.yAxis,
            media: this.media,
            dataset: {
                source: [],
            },
            series: this.series,
        }
    }

    get tooltip() {
        return {
            animation: false,
            trigger: 'axis',
            backgroundColor: this.bgColor(1),
            borderWidth: 0,
            textStyle: {
                color: this.fgColorHi,
                fontSize: '14px',
            },
            padding: 15,
            formatter: (params: TopLevelFormatterParams) => this.tooltipFormatter(params),
            confine: true,
            className: 'echarts-tooltip',
            position: this.tooltipPosition,
        }
    }

    get yAxis() {
        return [
            {
                name: this.$t('Panels.TemperaturePanel.TemperaturesInChart'),
                type: 'value',
                min: 0,
                max: (value: { max: number }) => {
                    if (!this.autoscale) return this.maxTemp

                    return Math.ceil((value.max + 5) / 20) * 20
                },
                minInterval: 20,
                maxInterval: 100,
                nameLocation: 'end',
                nameGap: 5,
                nameTextStyle: {
                    color: this.fgColorMid,
                    align: 'left',
                },
                splitLine: {
                    lineStyle: {
                        color: this.fgColorFaint,
                    },
                },
                axisLabel: {
                    color: this.fgColorMid,
                    formatter: '{value}',
                    rotate: 90,
                    //showMaxLabel: false,
                    showMinLabel: true,
                    margin: 5,
                },
                axisLine: {
                    show: true,
                    lineStyle: {
                        color: this.fgColorLow,
                    },
                },
            },
            {
                show: this.boolDisplayPwmAxis,
                name: 'PWM [%]',
                min: 0,
                max: 1,
                minInterval: 0.25,
                type: 'value',
                nameLocation: 'end',
                nameGap: 5,
                nameTextStyle: {
                    color: this.fgColorMid,
                    align: 'right',
                },
                splitLine: {
                    show: false,
                },
                axisLabel: {
                    color: this.fgColorMid,
                    formatter: (value: number) => {
                        return value * 100
                    },
                    showMinLabel: true,
                    rotate: 90,
                    margin: 5,
                },
                axisLine: {
                    show: true,
                    lineStyle: {
                        color: this.fgColorLow,
                    },
                },
            },
        ]
    }

    get media() {
        return [
            {
                query: {
                    minWidth: 500,
                },
                option: {
                    grid: {
                        right: this.optionGridRight,
                        left: 40,
                    },
                    yAxis: [
                        {
                            maxInterval: 50,
                            axisLabel: {
                                showMinLabel: false,
                                showMaxLabel: true,
                                rotate: 0,
                            },
                        },
                        {
                            maxInterval: 25,
                            axisLabel: {
                                showMinLabel: false,
                                rotate: 0,
                            },
                        },
                    ],
                },
            },
        ]
    }

    /**
     * Method, not a getter: a getter is cached by Vue and $refs are not reactive, so if the chart
     * component were ever created again a getter would keep returning the old chart.
     */
    getChart(): ECharts | null {
        return this.tempchart?.chart ?? null
    }

    get maxHistory() {
        return this.$store.getters['printer/tempHistory/temperatureStoreSize']
    }

    get series(): PrinterTempHistoryStateSerie[] {
        return this.$store.state.printer.tempHistory.series ?? []
    }

    get source(): PrinterTempHistoryStateSourceEntry[] {
        return this.$store.state.printer.tempHistory.source ?? []
    }

    get autoscale() {
        return this.$store.state.gui.view.tempchart.autoscale ?? true
    }

    get maxTemp() {
        return this.$store.getters['printer/maxTemp'] ?? 300
    }

    get boolDisplayPwmAxis() {
        return this.$store.getters['printer/tempHistory/isPwmAxisVisible']
    }

    get selectedLegends() {
        return this.$store.getters['printer/tempHistory/selectedLegends']
    }

    get timeFormat() {
        return this.hours12Format ? '{hh}:{mm}' : '{HH}:{mm}'
    }

    get tempchartHeight() {
        return this.$store.state.gui.uiSettings.tempchartHeight ?? 250
    }

    /** lanes mode: at least LANE_MIN_HEIGHT pixels per band, so the scale values don't overlap */
    get chartHeight() {
        if (!this.lanesMode) return this.tempchartHeight

        const count = this.laneObjects.length
        const rows = count >= LANE_TWO_COLUMNS_FROM ? Math.ceil(count / 2) : count

        return Math.max(this.tempchartHeight, rows * LANE_MIN_HEIGHT + 40)
    }

    get tempchartStyle() {
        return {
            height: this.chartHeight + 'px',
        }
    }

    get gridRight() {
        return this.boolDisplayPwmAxis ? 25 : 15
    }

    get optionGridRight() {
        if (this.boolDisplayPwmAxis) return 35

        return 15
    }

    mounted() {
        this.laneSource = this.source

        // lanes mode needs the width in pixels to place the bands
        const el = this.$el
        if (!(el instanceof Element)) return

        this.laneWidth = el.clientWidth
        if (typeof ResizeObserver === 'undefined') return

        this.laneResizeObserver = new ResizeObserver(() => {
            this.laneWidth = el.clientWidth
        })
        this.laneResizeObserver.observe(el)
    }

    @Watch('lanesMode')
    lanesModeChanged() {
        this.laneSource = this.source
    }

    /**
     * vue-echarts applies a new option object with notMerge, which empties the dataset (the
     * options carry an empty source, the data is set apart in sourceChanged). Without this, the
     * chart stays empty until the next update, or for good if a new option object comes after
     * every update (e.g. back from the bands, or when Moonraker sends the heaters list again).
     */
    @Watch('activeOptions')
    activeOptionsChanged() {
        if (this.lanesMode) return

        // after vue-echarts has applied the new options
        this.$nextTick(() => {
            if (!this.lanesMode) this.getChart()?.setOption({ dataset: { source: this.source } })
        })
    }

    beforeDestroy() {
        this.laneResizeObserver?.disconnect()
        if (typeof window === 'undefined') return

        this.getChart()?.dispose()
    }

    visibilityChanged(isVisible: boolean) {
        this.isVisible = isVisible
    }

    // tooltip will be fixed on the right if mouse hovering on the left,
    // and on the left if hovering on the right.
    tooltipPosition: TooltipPositionCallback = (point, _params, _el, _rect, size) => {
        const position: TempChartTooltipPosition = { top: 60 }
        const side: 'left' | 'right' = point[0] < size.viewSize[0] / 2 ? 'right' : 'left'
        position[side] = 5

        return position
    }

    tooltipFormatter(params: TopLevelFormatterParams): string {
        const entries = Array.isArray(params) ? params : [params]
        if (!entries.length) return ''

        let outputTime = ''
        const axisPayload = entries[0] as { axisValue?: string | number; axisValueLabel?: string }

        if (typeof axisPayload.axisValue === 'number') outputTime = this.formatTime(axisPayload.axisValue)
        else if (typeof axisPayload.axisValue === 'string') {
            const parsedAxisDate = Date.parse(axisPayload.axisValue)
            outputTime = Number.isNaN(parsedAxisDate) ? axisPayload.axisValue : this.formatTime(parsedAxisDate)
        } else if (typeof axisPayload.axisValueLabel === 'string') outputTime = axisPayload.axisValueLabel

        let outputRows = ''

        for (const entry of entries) {
            if (
                typeof entry.seriesName !== 'string' ||
                typeof entry.marker !== 'string' ||
                typeof entry.value !== 'object' ||
                entry.value === null ||
                !entry.seriesName.endsWith('-temperature')
            )
                continue

            const value = entry.value as Record<string, number | null>
            const baseSeriesName = entry.seriesName.substring(0, entry.seriesName.lastIndexOf('-'))
            let displayName = baseSeriesName
            if (displayName.indexOf(' ') !== -1) displayName = displayName.substring(displayName.indexOf(' ') + 1)

            outputRows += '<div class="row">'
            outputRows += `<div class="col-auto py-0">${entry.marker}<span class='ml-2'>${convertName(displayName)}:</span></div>`
            outputRows += '<div class="col text-right py-0 font-weight-bold">'

            const seriesNameTemperature = `${baseSeriesName}-temperature`
            const seriesNameTarget = `${baseSeriesName}-target`

            if (seriesNameTemperature in value) {
                const temperatureValue = value[seriesNameTemperature]
                outputRows += temperatureValue !== null ? temperatureValue.toFixed(1) : '--'
            }
            if (seriesNameTarget in value) {
                outputRows += ' / '
                const targetValue = value[seriesNameTarget]
                outputRows += targetValue !== null ? targetValue.toFixed(1) : '--'
            }
            outputRows += '°C'

            datasetTypesInPercents.forEach((attrKey) => {
                const seriesName = `${baseSeriesName}-${attrKey}`
                if (!(seriesName in value) || value[seriesName] === null) return

                outputRows += ` [ ${((value[seriesName] ?? 0) * 100).toFixed(0)}% ]`
            })

            outputRows += '</div>'
            outputRows += '</div>'
        }

        if (!outputRows) return ''

        const theme = this.$vuetify.theme.dark ? 'theme-dark' : ''

        const header =
            '<div class="row">' +
            '<div class="col py-1" style=\'border-bottom: 1px solid rgba(255, 255, 255, 0.24);\'>' +
            `<span class="v-icon mdi ${theme}" style="margin-right: 5px;">` +
            '<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true" viewBox="0 0 24 24" class="v-icon__svg" style="font-size: 12px; width: 12px; height: 12px;">' +
            `<path d="${mdiClock}"></path>` +
            '</svg>' +
            '</span>' +
            `<span class="font-weight-bold">${outputTime}</span>` +
            '</div>' +
            '</div>'

        return header + outputRows
    }

    @Watch('selectedLegends')
    selectedLegendsChanged(newVal: Record<string, boolean>) {
        if (this.getChart()?.isDisposed() === true || this.lanesMode) return

        this.getChart()?.setOption({ legend: { selected: newVal } })
    }

    /** a theme can set the default colors of the series: rebuild them when those colors change */
    @Watch('themeName')
    themeNameChanged(newVal: string, oldVal: string) {
        const colors = (name: string) => JSON.stringify(themes.find((t: Theme) => t.name === name)?.chartColors ?? {})
        if (colors(newVal) === colors(oldVal)) return

        this.$store.dispatch('printer/tempHistory/init')
    }

    @Watch('source')
    sourceChanged(newVal: PrinterTempHistoryStateSourceEntry[]) {
        // break if the chart isn't initialized or not visible, or is hovered (the tooltip is
        // read there; the bands have no tooltip, so they keep moving)
        if (!this.getChart() || !this.isVisible || (this.hoverChart && !this.lanesMode)) return

        if (this.lanesMode) this.laneSource = newVal
        else this.getChart()?.setOption({ dataset: { source: newVal } })

        const limitDate = new Date(Date.now() - this.maxHistory * 1000)
        const newSource = newVal.filter((entry: PrinterTempHistoryStateSourceEntry) => {
            return entry.date >= limitDate
        })

        // reset tempHistory if working sources are smaller than 80%
        if (newVal.length > 0 && newSource.length < this.maxHistory * 0.8) {
            this.$store.dispatch('printer/tempHistory/init')
        }
    }
}
</script>
