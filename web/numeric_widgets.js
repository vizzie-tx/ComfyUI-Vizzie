export function setNumericWidgetOptions(widget, { min, max, step }) {
    Object.assign(widget.options, {
        min,
        max,
        // Legacy LiteGraph divides its step option by 10.
        step: step * 10,
        step2: step,
    });
}

export function synchronizeWidget(widget, grid, snapValue) {
    setNumericWidgetOptions(widget, grid);
    const value = widget.value;
    const snapped = snapValue(value, grid);
    if (Number.isFinite(snapped) && snapped !== value) widget.value = snapped;
}
