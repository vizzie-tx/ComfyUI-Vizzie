class ConfigurableSeed:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "seed": ("INT", {
                    "default": 0,
                    "min": -1125899906842624,
                    "max": 1125899906842624,
                    "control_after_generate": False,
                }),
                "control mode": ("COMBO", {
                    "options": ["increment after generate",
                                "decrement after generate",
                                "randomize after generate",
                                "fixed",
                                "use last",
                                "use nonrandom value",
                                ],
                    "default": "increment after generate",
                }),
            },
        }

    RETURN_TYPES = ("INT",)
    RETURN_NAMES = ("SEED",)
    FUNCTION = "execute"
    CATEGORY = "utilities/primitive"

    def execute(self, seed, **kwargs):
        return {
            "ui": {"seed": [seed]},
            "result": (seed,),
        }
