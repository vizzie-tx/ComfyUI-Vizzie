export function setNumericWidgetOptions(widget, { min, max, step }) {
    Object.assign(widget.options, {
        min,
        max,
        // Legacy LiteGraph divides its step option by 10.
        step: step * 10,
        step2: step,
    });
}

const initialPrecision = new WeakMap();

function decimals(value) {
    const [mantissa, exponent = "0"] = String(value).split("e");
    const fraction = mantissa.split(".")[1] ?? "";
    return Math.max(0, fraction.length - Number(exponent));
}

function gridPrecision(grid) {
    return Math.max(decimals(grid.min), decimals(grid.step));
}

export function automaticPrecision(widget, grid) {
    if (!widget) return Math.min(100, gridPrecision(grid));
    const options = widget.options;
    if (!initialPrecision.has(options)) initialPrecision.set(options, options.precision ?? 0);
    return Math.min(100, Math.max(initialPrecision.get(options), gridPrecision(grid)));
}

export function synchronizeWidget(widget, grid, snapValue) {
    setNumericWidgetOptions(widget, grid);
    const options = widget.options;
    if (Number.isInteger(grid.precision)) {
        options.precision = grid.precision;
        // Comfy's float callback applies toFixed(precision) whenever round is enabled.
        // Our callback already snaps to the grid, including offsets from zero.
        options.round = undefined;
    }
    const value = widget.value;
    const snapped = snapValue(value, grid);
    if (Number.isFinite(snapped) && snapped !== value) widget.value = snapped;
}
