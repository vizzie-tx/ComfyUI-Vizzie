import { subgraphWidgetForWidget } from "./utils.js";

const hooks = new WeakMap();
const hookedWidgets = new WeakSet();

export function hookedPromotedWidget(widget) {
    return hooks.get(widget)?.promoted;
}

export function unhookPromotedWidget(widget) {
    const hook = hooks.get(widget);
    if (!hook) return;

    const { promoted, setter, hadOwnSetter } = hook;
    if (hadOwnSetter) promoted.setValue = setter;
    else delete promoted.setValue;
    hookedWidgets.delete(promoted);
    hooks.delete(widget);
}

export function hookPromotedWidget(node, widget, onEdit) {
    if (!widget) return;

    const promoted = subgraphWidgetForWidget(node, widget);
    if (promoted && promoted === hookedPromotedWidget(widget)) return;

    unhookPromotedWidget(widget);
    if (!promoted || hookedWidgets.has(promoted)) return;

    const setter = promoted.setValue;
    const hadOwnSetter = Object.hasOwn(promoted, "setValue");
    promoted.setValue = function (value, ...args) {
        return onEdit(value, (next) => setter?.call(this, next, ...args));
    };
    hooks.set(widget, { promoted, setter, hadOwnSetter });
    hookedWidgets.add(promoted);
    return promoted;
}
