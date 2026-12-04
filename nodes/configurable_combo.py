class _ComboOutputType(str):
    def __ne__(self, other: object) -> bool:
        # ComfyUI checks inequality before resolving legacy dropdown lists.
        return not isinstance(other, list) and not self == other


class ConfigurableCombo:
    @classmethod
    def INPUT_TYPES(cls):
        # The frontend populates the options from the connected widget.
        return {"required": {"value": ("COMBO", {"options": [], "default": ""})}}

    RETURN_TYPES = (_ComboOutputType("COMBO"),)
    FUNCTION = "execute"
    CATEGORY = "utilities/primitive"

    @classmethod
    def VALIDATE_INPUTS(cls, value=None):
        # ComfyUI supplies literal values here. A linked value is resolved at execution.
        if value is None:
            return True
        return cls._validate_selection(value)

    @staticmethod
    def _validate_selection(value):
        if value == "(no match for filters)":
            return "No Configurable Combo options match the current filters."
        if not isinstance(value, str) or not value:
            return "Select a Configurable Combo option before queueing."
        return True

    def execute(self, value):
        validation = self._validate_selection(value)
        if validation is not True:
            raise ValueError(validation)
        return (value,)
