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
            "hidden": {"prompt": "PROMPT", "unique_id": "UNIQUE_ID"},
        }

    RETURN_TYPES = ("INT",)
    RETURN_NAMES = ("SEED",)
    FUNCTION = "execute"
    CATEGORY = "utilities/primitive"

    @classmethod
    def IS_CHANGED(cls, **inputs):
        # Advancing modes must emit an execution event even if the seed repeats.
        if inputs.get("control mode") in {
            None,  # Linked modes are unavailable until execution.
            "increment after generate",
            "decrement after generate",
            "randomize after generate",
        }:
            return float("nan")
        return None

    def execute(self, seed, prompt=None, unique_id=None, **kwargs):
        token = (prompt or {}).get(unique_id, {}).get("_meta", {}).get("vizzie_seed_execution")
        ui = {"seed": [seed]}
        if token:
            ui["execution_token"] = [token]
            if "control mode" in kwargs:
                ui["control_mode"] = [kwargs["control mode"]]
        return {"ui": ui, "result": (seed,)}
