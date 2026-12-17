from .nodes.configurable_combo import ConfigurableCombo
from .nodes.configurable_float import ConfigurableFloat
from .nodes.configurable_float_slider import ConfigurableFloatSlider
from .nodes.configurable_int import ConfigurableInt
from .nodes.configurable_int_slider import ConfigurableIntSlider
from .nodes.configurable_presets import ConfigurablePresets
from .nodes.configurable_seed import ConfigurableSeed

NODE_CLASS_MAPPINGS = {
    "Vizzie_ConfigurableCombo": ConfigurableCombo,
    "Vizzie_ConfigurableInt": ConfigurableInt,
    "Vizzie_ConfigurableIntSlider": ConfigurableIntSlider,
    "Vizzie_ConfigurableFloat": ConfigurableFloat,
    "Vizzie_ConfigurableFloatSlider": ConfigurableFloatSlider,
    "Vizzie_ConfigurablePresets": ConfigurablePresets,
    "Vizzie_ConfigurableSeed": ConfigurableSeed,
}

NODE_DISPLAY_NAME_MAPPINGS = {
    "Vizzie_ConfigurableCombo": "Configurable Combo",
    "Vizzie_ConfigurableInt": "Configurable Int",
    "Vizzie_ConfigurableIntSlider": "Configurable Int Slider",
    "Vizzie_ConfigurableFloat": "Configurable Float",
    "Vizzie_ConfigurableFloatSlider": "Configurable Float Slider",
    "Vizzie_ConfigurablePresets": "Configurable Presets",
    "Vizzie_ConfigurableSeed": "Configurable Seed",
}

WEB_DIRECTORY = "./web"

__all__ = ["NODE_CLASS_MAPPINGS", "NODE_DISPLAY_NAME_MAPPINGS", "WEB_DIRECTORY"]
