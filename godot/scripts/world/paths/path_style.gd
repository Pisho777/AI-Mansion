class_name PathStyle
extends RefCounted

## Looks of the procedural paths (PATH-PROC-01): material shape, colours and edge.
##
## A style is a Dictionary, so it is saved with the network and edited without new code.
## `layer` picks the shape textures of scripts/art/paths/make_path_textures.py, and `slot`
## says which side wins where two paths meet: "hard" (stones) lies over "soft" (earth).

const MATERIALS: Array[String] = ["stone", "earth", "gravel"]
const TEXTURE_PATH := "res://assets/environment/paths/%s_%s.res"
const MAX_STYLES := 24
const ROWS := 7

const DEFAULTS := {
	"material": "stone",
	"slot": "hard",
	"stone_size": 0.62, # metres from one stone to the next
	"rotation": 0.0, # degrees
	"seam": 0.055, # width of the joints, in stones
	"softness": 0.30, # metres over which stones give way to grass
	"irregularity": 0.55, # 0 even edge, 1 stones come and go
	"invasion": 0.45, # moss and grass in the joints near the edge
	"relief": 1.0,
	"variation": 1.0,
	"color_a": "d1c7b3",
	"color_b": "b3a899",
	"seam_color": "807361",
	"accent": "c7b894",
}

const PRESETS := {
	"flagstone": {},
	"road": {"stone_size": 0.84, "color_a": "bdb3a3", "color_b": "99918a", "seam_color": "5e574a", "accent": "a8967d", "softness": 0.38, "irregularity": 0.7},
	"plaza": {"stone_size": 0.72, "color_a": "ded1bd", "color_b": "cfc2ab", "seam_color": "a39478", "accent": "c9ba9e", "seam": 0.04, "softness": 0.24, "irregularity": 0.4},
	"trail": {"material": "earth", "slot": "soft", "stone_size": 0.32, "softness": 0.55, "irregularity": 0.8, "invasion": 0.6, "color_a": "8f7450", "color_b": "725b3d", "seam_color": "5a472f", "accent": "a59a86"},
	"gravel": {"material": "gravel", "slot": "soft", "stone_size": 0.13, "seam": 0.10, "softness": 0.35, "irregularity": 0.7, "color_a": "b9b0a0", "color_b": "8f887d", "seam_color": "6a6052", "accent": "a08e6e"},
}

static var _arrays: Array[Texture2DArray] = []


static func preset(id: String, changes: Dictionary = {}) -> Dictionary:
	var out := DEFAULTS.duplicate()
	out.merge(PRESETS.get(id, {}), true)
	out.merge(changes, true)
	return out


static func normalized(style: Dictionary) -> Dictionary:
	var out := DEFAULTS.duplicate()
	for k: String in DEFAULTS:
		if style.has(k):
			out[k] = style[k] if DEFAULTS[k] is String else float(style[k])
	if not MATERIALS.has(out["material"]):
		out["material"] = DEFAULTS["material"]
	return out


static func layer_of(style: Dictionary) -> int:
	return maxi(0, MATERIALS.find(str(style["material"])))


## Shape and relief of every material, one layer each. Shared by all ground materials.
static func texture_arrays() -> Array[Texture2DArray]:
	if _arrays.is_empty():
		for suffix: String in ["shape", "relief"]:
			var images: Array[Image] = []
			for m in MATERIALS:
				var img := Image.new()
				img.load_png_from_buffer(load(TEXTURE_PATH % [m, suffix]).get_meta("png"))
				img.convert(Image.FORMAT_RGBA8)
				img.generate_mipmaps()
				images.append(img)
			var t := Texture2DArray.new()
			t.create_from_images(images)
			_arrays.append(t)
	return _arrays


## The styles as the shader reads them: ROWS vectors for each one.
static func pack(styles: Array) -> PackedVector4Array:
	var out := PackedVector4Array()
	out.resize(MAX_STYLES * ROWS)
	for i in mini(styles.size(), MAX_STYLES):
		var s: Dictionary = styles[i]
		var o := i * ROWS
		# Stones per texture tile: see `cells` in make_path_textures.py.
		var cells: float = [10.0, 24.0, 26.0][layer_of(s)]
		out[o] = Vector4(layer_of(s), maxf(0.03, float(s["stone_size"])), deg_to_rad(float(s["rotation"])), float(s["seam"]))
		out[o + 1] = Vector4(maxf(0.02, float(s["softness"])), float(s["irregularity"]), float(s["invasion"]), float(s["relief"]))
		out[o + 2] = Vector4(cells, float(s["variation"]), 1.0 if s["material"] == "earth" else 0.0, 0.0)
		var row := 3
		for k: String in ["color_a", "color_b", "seam_color", "accent"]:
			var c := Color.html(str(s[k])).srgb_to_linear()
			out[o + row] = Vector4(c.r, c.g, c.b, 1.0)
			row += 1
	return out
