import json
import math


DEFAULT_CONFIG = """{
  "outputs": ["width", "height", "steps", "cfg"],
  "settings": {
    "Draft": [768, 512, 12, 4],
    "Portrait": [832, 1216, 24, 5.5],
    "Square": [1024, 1024, 28, 6]
  }
}"""


class _PresetOutputs(tuple):
    # No fixed slots in object_info. ComfyUI indexes this tuple when checking links.
    def __getitem__(self, index):
        if isinstance(index, int) and index >= 0:
            return "*"
        return super().__getitem__(index)


def _value_type(value):
    if isinstance(value, bool):
        return "BOOLEAN"
    if isinstance(value, str):
        return "STRING"
    if isinstance(value, int):
        return "INT"
    if isinstance(value, float) and math.isfinite(value):
        return "INT" if value.is_integer() else "FLOAT"
    return None


def _resolve(config, preset):
    data = json.loads(config)
    outputs = data.get("outputs") if isinstance(data, dict) else None
    if not isinstance(outputs, list) or not outputs:
        raise ValueError("Provide a nonempty outputs array.")
    settings = data.get("settings")
    if not isinstance(settings, dict) or not settings:
        raise ValueError("Provide a nonempty settings object.")
    for key, row in settings.items():
        if not key.strip() or not isinstance(row, list) or len(row) != len(outputs):
            raise ValueError(f"Preset {key!r} needs a name and {len(outputs)} values.")
    if preset not in settings:
        raise ValueError("Select an available preset.")

    names = set()
    result = []
    for i, output in enumerate(outputs):
        if isinstance(output, str):
            output = {"name": output}
        if not isinstance(output, dict):
            raise ValueError(f"Invalid output at index {i}.")
        name = output.get("name", f"out_{i}")
        if not isinstance(name, str) or not name.strip() or name in names:
            raise ValueError(f"Invalid or duplicate output name at index {i}.")
        names.add(name)
        declared = output.get("type")
        if declared is None:
            declared = "*"
        if declared not in ("*", "INT", "FLOAT", "STRING", "BOOLEAN"):
            raise ValueError(f"Unsupported type for {name}.")
        kind = declared
        for key, row in settings.items():
            actual = _value_type(row[i])
            if kind == "*":
                kind = actual
            if declared == "*" and kind == "INT" and actual == "FLOAT":
                kind = "FLOAT"
            if not actual or (kind != actual and (kind, actual) != ("FLOAT", "INT")):
                raise ValueError(f"Preset {key!r} has an incompatible value for {name}.")
        value = settings[preset][i]
        result.append(float(value) if kind == "FLOAT" else int(value) if kind == "INT" else value)
    return tuple(result)


class ConfigurablePresets:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            "preset": ("COMBO", {"options": ["Draft", "Portrait", "Square"], "default": "Draft"}),
            "config": ("STRING", {"multiline": True, "default": DEFAULT_CONFIG}),
        }}

    RETURN_TYPES = _PresetOutputs()
    FUNCTION = "execute"
    CATEGORY = "utilities/primitive"

    @classmethod
    def VALIDATE_INPUTS(cls, config=None, preset=None):
        if config is None or preset is None:
            return True  # Linked inputs resolve at execution.
        try:
            _resolve(config, preset)
        except (ValueError, TypeError, OverflowError) as error:
            return str(error)
        return True

    def execute(self, config, preset):
        return _resolve(config, preset)
