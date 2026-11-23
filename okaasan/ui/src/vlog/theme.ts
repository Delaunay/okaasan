// Read the vlog palette (vlog.css) from JavaScript, for what CSS can't style
// directly: Vega charts need actual colour values.
import { useEffect, useState } from 'react';
import { useColorMode } from '@/components/ui/color-mode';

export interface VlogChartColors {
    series: string;
    grid: string;
    axis: string;
}

// Used until the page has a .vlog element to read from
const FALLBACK: VlogChartColors = { series: '#2a78d6', grid: '#e8ecf1', axis: '#5f6b7a' };

function readVar(style: CSSStyleDeclaration, name: string, fallback: string): string {
    return style.getPropertyValue(name).trim() || fallback;
}

function readColors(): VlogChartColors {
    const root = document.querySelector('.vlog');
    if (!root) return FALLBACK;
    const style = getComputedStyle(root);
    return {
        series: readVar(style, '--vlog-chart-series', FALLBACK.series),
        grid: readVar(style, '--vlog-chart-grid', FALLBACK.grid),
        axis: readVar(style, '--vlog-chart-axis', FALLBACK.axis),
    };
}

/** Chart colours for the current light/dark mode */
export function useVlogChartColors(): VlogChartColors {
    const { colorMode } = useColorMode();
    const [colors, setColors] = useState<VlogChartColors>(readColors);
    useEffect(() => {
        // next-themes swaps the class on <html> around the same render:
        // read on the next frame, once the new variables apply
        const frame = requestAnimationFrame(() => setColors(readColors()));
        return () => cancelAnimationFrame(frame);
    }, [colorMode]);
    return colors;
}

/** VegaPlot configOverrides that put the axes on the vlog palette */
export function vegaAxisConfig(colors: VlogChartColors) {
    return {
        // No frame around the plot, the axes are enough
        view: { stroke: null },
        axis: {
            labelColor: colors.axis,
            titleColor: colors.axis,
            gridColor: colors.grid,
            domainColor: colors.grid,
            tickColor: colors.grid,
        },
    };
}
