// Single series charts: one hue, no legend (the heading names the series),
// hover tooltips, one y axis per chart.
import React, { useMemo } from 'react';
import VegaPlot from '../components/health/VegaPlot';
import { formatDuration } from './vlog';
import { useVlogChartColors, vegaAxisConfig } from './theme';

// Vega expression turning seconds into m:ss
const MMSS = "floor(datum.value / 60) + ':' + (datum.value % 60 < 10 ? '0' : '') + floor(datum.value % 60)";

export interface TrendPoint {
    date: string;
    title: string;
    value: number;
    label: string;   // value as shown in the tooltip
}

/** One measure across activities, e.g. distance per run */
export const TrendChart: React.FC<{
    points: TrendPoint[];
    unit: string;
    // Pace: show m:ss ticks, and faster (smaller) at the top
    duration?: boolean;
    zero?: boolean;
}> = ({ points, unit, duration, zero = false }) => {
    const colors = useVlogChartColors();
    const color = colors.series;
    const config = useMemo(() => vegaAxisConfig(colors), [colors]);
    const spec = useMemo(() => ({
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        width: 'container',
        height: 180,
        autosize: { type: 'fit', contains: 'padding' },
        data: { values: points },
        encoding: {
            x: {
                // Dates are calendar days: keep them in UTC so they don't shift a day
                field: 'date', type: 'temporal', title: null, scale: { type: 'utc' },
                axis: { format: '%b %d', grid: false, tickCount: 5, labelOverlap: 'greedy', labelFlush: true },
            },
            y: {
                field: 'value',
                type: 'quantitative',
                // The unit is in the chart heading
                title: null,
                scale: { zero, reverse: !!duration },
                axis: { tickCount: 4, minExtent: 40, ...(duration ? { labelExpr: MMSS } : {}) },
            },
            tooltip: [
                { field: 'date', title: 'Date' },
                { field: 'title', title: 'Activity' },
                { field: 'label', title: unit },
            ],
        },
        layer: [
            { mark: { type: 'line', color, strokeWidth: 2 } },
            { mark: { type: 'point', color, filled: true, size: 70 } },
        ],
    }), [points, unit, duration, zero, color]);

    return <VegaPlot spec={spec} height="200px" configOverrides={config} />;
};

/** Heart rate during one activity */
export const HeartRateChart: React.FC<{ samples: Array<[number, number]> }> = ({ samples }) => {
    const colors = useVlogChartColors();
    const color = colors.series;
    const config = useMemo(() => vegaAxisConfig(colors), [colors]);
    const spec = useMemo(() => ({
        $schema: 'https://vega.github.io/schema/vega-lite/v5.json',
        width: 'container',
        height: 200,
        autosize: { type: 'fit', contains: 'padding' },
        data: { values: samples.map(([t, bpm]) => ({ t, bpm, time: formatDuration(t) || '0:00' })) },
        encoding: {
            x: { field: 't', type: 'quantitative', title: 'Time', axis: { labelExpr: MMSS, grid: false, tickCount: 6 } },
            y: { field: 'bpm', type: 'quantitative', title: 'bpm', scale: { zero: false }, axis: { tickCount: 4 } },
        },
        layer: [
            { mark: { type: 'line', color, strokeWidth: 2, interpolate: 'monotone' } },
            {
                // Invisible, oversized points give the tooltip a hit target
                mark: { type: 'point', opacity: 0, size: 300 },
                encoding: {
                    tooltip: [
                        { field: 'time', title: 'Time' },
                        { field: 'bpm', title: 'bpm', format: '.0f' },
                    ],
                },
            },
        ],
    }), [samples, color]);

    return <VegaPlot spec={spec} height="220px" configOverrides={config} />;
};
