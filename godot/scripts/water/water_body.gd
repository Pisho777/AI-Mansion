class_name WaterBody
extends RefCounted

## Shared water materials (ENV-WIND-WATER). Every water surface built by the pools
## (and, later, lakes, reflecting pools, fountains) asks for a material here, so one
## quality switch changes all of them and identical water shares one material.
##
## Quality: "low" uses water_body_lite.gdshader (plain alpha, no screen/depth copies);
## every other preset uses water_body.gdshader (refraction + real depth + caustics on
## the submerged geometry). The global shader uniform `water_quality` also trims the
## second caustic layer and the refraction amount on the lighter presets.

const FULL_SHADER := "res://shaders/water_body.gdshader"
const LITE_SHADER := "res://shaders/water_body_lite.gdshader"

## Styles: colours of the water body. "pool" = turquoise over a light lining.
const STYLES := {
	"pool": {
		"scatter_color": Color(0.05, 0.36, 0.46),
		"shallow_tint": Color(0.58, 0.94, 0.96),
		"absorption": Vector3(0.42, 0.085, 0.060),
		"clarity": 1.0,
	},
	"pond": {
		"scatter_color": Color(0.08, 0.26, 0.22),
		"shallow_tint": Color(0.62, 0.80, 0.66),
		"absorption": Vector3(0.75, 0.32, 0.38),
		"clarity": 0.6,
	},
}

static var lite: bool = false
static var _materials: Dictionary = {}


static func quality_value(preset: String) -> float:
	match preset:
		"low":
			return 0.0
		"medium":
			return 0.5
		_:
			return 1.0


## Applies a graphics quality preset to every water material (now and later).
static func set_quality(preset: String) -> void:
	lite = preset == "low"
	RenderingServer.global_shader_parameter_set("water_quality", quality_value(preset))
	var sh := _shader()
	for m in _materials.values():
		var mat := m as ShaderMaterial
		if mat != null and sh != null:
			mat.shader = sh


static func _shader() -> Shader:
	return load(LITE_SHADER if lite else FULL_SHADER) as Shader


## The shared material of a water style.
static func material(style: String = "pool") -> ShaderMaterial:
	if _materials.has(style):
		return _materials[style]
	var m := ShaderMaterial.new()
	m.resource_name = "WaterBody_%s" % style
	m.shader = _shader()
	var st: Dictionary = STYLES.get(style, STYLES["pool"])
	for k in st.keys():
		var v: Variant = st[k]
		m.set_shader_parameter(k, Vector3(v.r, v.g, v.b) if v is Color else v)
	_materials[style] = m
	return m
