class_name WorldWind
extends RefCounted

## Shared wind for every vegetation shader (VIS-B). The values live in the global
## shader uniforms declared in project.godot ([shader_globals]), so grass, bushes and
## tree canopies sway with the same gusts and one setting changes all of them.
##
## strength: 0 = no wind, 1 = default breeze, 2 = strong. speed: gust speed multiplier.

const DEFAULT_DIRECTION := Vector2(0.94, 0.34)
const STRENGTH_PRESETS := {"calm": 0.35, "breeze": 1.0, "windy": 1.6}
const SPEED_PRESETS := {"slow": 0.6, "normal": 1.0, "fast": 1.6}

static var strength: float = 1.0
static var speed: float = 1.0


static func apply(p_strength: float, p_speed: float, direction: Vector2 = DEFAULT_DIRECTION) -> void:
	strength = clampf(p_strength, 0.0, 2.5)
	speed = clampf(p_speed, 0.1, 3.0)
	RenderingServer.global_shader_parameter_set("wind_strength", strength)
	RenderingServer.global_shader_parameter_set("wind_speed", speed)
	RenderingServer.global_shader_parameter_set("wind_direction", direction.normalized())


static func strength_for(preset: String) -> float:
	return float(STRENGTH_PRESETS.get(preset, 1.0))


static func speed_for(preset: String) -> float:
	return float(SPEED_PRESETS.get(preset, 1.0))
