class_name MansionMaterials
extends RefCounted

## Shared cached material palette for AI MANSION (Godot 4.7).
## Architectural surfaces use the painted procedural shader (stylized_surface.gdshader,
## VIS-B/VIS-C): each finish has its own pattern and palette, in world space, with no
## visible tiling. Texture-based materials use linear filtering with mipmaps; only the
## character sprites keep nearest filtering (ADR-004 rev. 06/12).

const TEX_DIR := "res://assets/textures/"
const SURFACE_SHADER := preload("res://shaders/stylized_surface.gdshader")
const PBR_SHADER := preload("res://shaders/pbr_surface.gdshader")

## Materials that light up at night (windows, lanterns). See apply_night_glow.
static var night_glow_materials: Array[StandardMaterial3D] = []
static var _last_night: float = 0.0


## Fades the registered night materials with the night factor (0 day .. 1 night).
static func apply_night_glow(night: float, only: Array = []) -> void:
	_last_night = night
	var list: Array = only if not only.is_empty() else night_glow_materials
	for m in list:
		var mat := m as StandardMaterial3D
		if mat == null:
			continue
		mat.albedo_color = (mat.get_meta("day_albedo", mat.albedo_color) as Color).lerp(mat.get_meta("night_albedo", mat.albedo_color), night)
		mat.emission_energy_multiplier = float(mat.get_meta("base_emission", 1.0)) * lerpf(0.04, 1.0, night)

## Painted finishes: pattern, scale (m), color_a, color_b, seam, accent, seam width,
## bump, roughness, specular.
const FINISHES := {
	"flagstone": [0, 1.0, Color(0.82, 0.78, 0.70), Color(0.70, 0.66, 0.60), Color(0.50, 0.45, 0.38), Color(0.78, 0.72, 0.58), 0.035, 0.9, 0.86, 0.3],
	"cobble": [1, 1.0, Color(0.70, 0.67, 0.62), Color(0.58, 0.55, 0.52), Color(0.40, 0.36, 0.31), Color(0.66, 0.60, 0.50), 0.03, 1.2, 0.85, 0.3],
	"oak_planks": [2, 1.0, Color(0.68, 0.48, 0.31), Color(0.58, 0.40, 0.25), Color(0.30, 0.20, 0.13), Color(0.76, 0.56, 0.37), 0.012, 0.6, 0.62, 0.35],
	"walnut_parquet": [10, 1.0, Color(0.47, 0.29, 0.18), Color(0.38, 0.23, 0.14), Color(0.20, 0.12, 0.08), Color(0.56, 0.36, 0.22), 0.015, 0.5, 0.48, 0.45],
	"marble_cream": [3, 1.0, Color(0.94, 0.91, 0.85), Color(0.88, 0.84, 0.77), Color(0.80, 0.76, 0.70), Color(0.70, 0.66, 0.64), 0.006, 0.3, 0.22, 0.55],
	"marble_checker": [4, 1.0, Color(0.93, 0.90, 0.84), Color(0.28, 0.27, 0.33), Color(0.70, 0.66, 0.60), Color(0.62, 0.60, 0.64), 0.006, 0.3, 0.24, 0.55],
	"terracotta": [5, 1.0, Color(0.80, 0.48, 0.33), Color(0.70, 0.41, 0.28), Color(0.86, 0.80, 0.70), Color(0.75, 0.45, 0.30), 0.02, 0.6, 0.8, 0.3],
	"plaster_ivory": [6, 1.0, Color(0.95, 0.92, 0.85), Color(0.90, 0.86, 0.78), Color(0.80, 0.76, 0.70), Color(0.9, 0.86, 0.8), 0.0, 0.25, 0.9, 0.2],
	"plaster_sage": [6, 1.0, Color(0.80, 0.86, 0.76), Color(0.74, 0.80, 0.70), Color(0.66, 0.70, 0.62), Color(0.8, 0.84, 0.76), 0.0, 0.25, 0.9, 0.2],
	"plaster_rose": [6, 1.0, Color(0.94, 0.84, 0.80), Color(0.89, 0.78, 0.74), Color(0.78, 0.68, 0.64), Color(0.9, 0.8, 0.76), 0.0, 0.25, 0.9, 0.2],
	"plaster_sky": [6, 1.0, Color(0.82, 0.87, 0.94), Color(0.76, 0.81, 0.89), Color(0.66, 0.70, 0.78), Color(0.8, 0.85, 0.92), 0.0, 0.25, 0.9, 0.2],
	"wood_panel": [2, 1.4, Color(0.40, 0.25, 0.15), Color(0.34, 0.21, 0.13), Color(0.18, 0.11, 0.07), Color(0.48, 0.31, 0.19), 0.01, 0.5, 0.5, 0.4],
	"ashlar": [7, 1.0, Color(0.90, 0.85, 0.76), Color(0.82, 0.76, 0.66), Color(0.64, 0.58, 0.50), Color(0.78, 0.74, 0.68), 0.025, 0.9, 0.88, 0.25],
	"slate_roof": [8, 1.0, Color(0.40, 0.46, 0.62), Color(0.33, 0.38, 0.53), Color(0.20, 0.22, 0.30), Color(0.4, 0.46, 0.6), 0.0, 0.8, 0.62, 0.4],
	"soil": [9, 1.0, Color(0.62, 0.50, 0.36), Color(0.52, 0.41, 0.29), Color(0.40, 0.31, 0.22), Color(0.78, 0.74, 0.66), 0.0, 0.7, 0.95, 0.2],
	"calacatta_oro": [3, 1.4, Color(0.95, 0.93, 0.89), Color(0.89, 0.85, 0.78), Color(0.76, 0.65, 0.44), Color(0.82, 0.70, 0.46), 0.004, 0.22, 0.16, 0.65],
	"basalt_dark": [3, 1.2, Color(0.20, 0.21, 0.24), Color(0.16, 0.17, 0.20), Color(0.32, 0.30, 0.28), Color(0.55, 0.48, 0.34), 0.006, 0.45, 0.55, 0.38],
	"travertine_warm": [0, 1.2, Color(0.87, 0.82, 0.74), Color(0.81, 0.76, 0.67), Color(0.68, 0.62, 0.53), Color(0.79, 0.73, 0.62), 0.012, 0.4, 0.45, 0.42],
	"nero_marquina": [3, 1.2, Color(0.13, 0.13, 0.15), Color(0.10, 0.10, 0.12), Color(0.72, 0.62, 0.42), Color(0.86, 0.84, 0.80), 0.004, 0.2, 0.18, 0.68],
	"cinema_carpet": [6, 1.0, Color(0.22, 0.13, 0.16), Color(0.18, 0.10, 0.13), Color(0.15, 0.08, 0.10), Color(0.45, 0.28, 0.22), 0.0, 0.65, 0.92, 0.08],
	"gym_rubber": [6, 0.8, Color(0.17, 0.18, 0.20), Color(0.14, 0.15, 0.17), Color(0.12, 0.12, 0.14), Color(0.32, 0.34, 0.38), 0.0, 0.5, 0.82, 0.15],
	"cedar_sauna": [2, 1.0, Color(0.62, 0.41, 0.24), Color(0.55, 0.36, 0.20), Color(0.32, 0.20, 0.11), Color(0.70, 0.48, 0.28), 0.01, 0.5, 0.65, 0.30],
}
## Lawn tint on top of grass_warm.png, a warmer spring-green recolor of grass.png
## (VIS-AFK-01). Kept as a constant so the estate lots use the same lawn.
## Slightly deeper than the texture so the 3D tufts (VIS-B) read on top of it.
const GRASS_TINT := Color(0.80, 0.86, 0.72)

## BK-ASSETS: finishes with a photographic texture set (scripts/art/blenderkit/surfaces.py):
## metres per repeat, tint, relief, roughness multiplier, specular, slab size in metres
## (0 = none), maps shared with another name. The maps are local files; without them the
## painted finish of the same name is used.
const TEXTURED := {
	"walnut_parquet": [2.0, Color(1.0, 0.98, 1.02), 1.0, 1.15, 0.40],
	"oak_planks": [2.0, Color(0.97, 0.90, 0.92), 0.8, 1.1, 0.35],
	"calacatta_oro": [2.4, Color(0.98, 0.95, 0.90), 1.0, 1.0, 0.6, 1.2],
	"marble_cream": [2.4, Color(0.98, 0.94, 0.86), 1.0, 1.0, 0.55, 1.0],
	"nero_marquina": [2.4, Color(1.0, 1.0, 1.0), 1.0, 0.7, 0.6, 1.2],
	"travertine_warm": [2.4, Color(1.0, 0.97, 0.92), 1.0, 1.4, 0.42, 1.2],
	"basalt_dark": [2.4, Color(1.0, 1.0, 1.0), 1.0, 0.9, 0.38],
	"plaster_ivory": [2.0, Color(1.03, 0.99, 0.90), 0.6, 1.4, 0.2, 0.0, "plaster"],
	"plaster_sage": [2.0, Color(0.87, 0.94, 0.82), 0.6, 1.4, 0.2, 0.0, "plaster"],
	"plaster_rose": [2.0, Color(1.03, 0.91, 0.86), 0.6, 1.4, 0.2, 0.0, "plaster"],
	"plaster_sky": [2.0, Color(0.89, 0.95, 1.02), 0.6, 1.4, 0.2, 0.0, "plaster"],
	"wood_panel": [1.4, Color(0.80, 0.56, 0.40), 1.0, 1.0, 0.4],
	"ashlar": [2.0, Color(1.0, 0.97, 0.92), 1.0, 1.0, 0.25],
	"terracotta": [1.6, Color(1.0, 1.0, 1.0), 1.0, 1.0, 0.3],
	"cinema_carpet": [0.8, Color(0.36, 0.14, 0.18), 1.0, 1.0, 0.08],
	"gym_rubber": [2.0, Color(1.6, 1.6, 1.65), 1.0, 1.0, 0.15],
	"flagstone": [2.4, Color(3.0, 2.8, 2.5), 1.0, 1.0, 0.3],
}

var _cache: Dictionary = {}

func get_pixel_mat(tex_name: String, uv_scale: Vector2 = Vector2.ONE, tint: Color = Color.WHITE, roughness: float = 0.85, metallic: float = 0.0) -> StandardMaterial3D:
	var key := "tex_%s_%s_%s_%.2f_%.2f" % [tex_name, str(uv_scale), tint.to_html(false), roughness, metallic]
	if _cache.has(key):
		return _cache[key]

	var mat := StandardMaterial3D.new()
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	mat.roughness = roughness
	mat.metallic = metallic
	mat.albedo_color = tint
	mat.uv1_scale = Vector3(uv_scale.x, uv_scale.y, 1.0)
	var path := TEX_DIR + tex_name
	if ResourceLoader.exists(path):
		mat.albedo_texture = load(path)
	_cache[key] = mat
	return mat

func get_pbr_mat(key_name: String, color: Color, roughness: float = 0.6, metallic: float = 0.0, emission: Color = Color.BLACK, emission_energy: float = 0.0) -> StandardMaterial3D:
	if _cache.has(key_name):
		return _cache[key_name]

	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	mat.roughness = roughness
	mat.metallic = metallic
	if emission_energy > 0.0:
		mat.emission_enabled = true
		mat.emission = emission
		mat.emission_energy_multiplier = emission_energy
	_cache[key_name] = mat
	return mat

## A painted procedural finish from FINISHES (shared, cached).
func finish(finish_id: String) -> ShaderMaterial:
	var key := "finish_" + finish_id
	if _cache.has(key):
		return _cache[key]
	var textured := _textured_finish(finish_id)
	if textured != null:
		_cache[key] = textured
		return textured
	var f: Array = FINISHES.get(finish_id, FINISHES["plaster_ivory"])
	var mat := ShaderMaterial.new()
	mat.shader = SURFACE_SHADER
	mat.set_shader_parameter("pattern", int(f[0]))
	mat.set_shader_parameter("scale", float(f[1]))
	mat.set_shader_parameter("color_a", f[2])
	mat.set_shader_parameter("color_b", f[3])
	mat.set_shader_parameter("seam_color", f[4])
	mat.set_shader_parameter("accent_color", f[5])
	mat.set_shader_parameter("seam_width", float(f[6]))
	mat.set_shader_parameter("bump", float(f[7]))
	mat.set_shader_parameter("roughness_base", float(f[8]))
	mat.set_shader_parameter("specular_amount", float(f[9]))
	mat.resource_name = finish_id
	_cache[key] = mat
	return mat

## The photographic version of a finish, or null when it has none or its maps are missing.
func _textured_finish(finish_id: String) -> ShaderMaterial:
	if not ModelLibrary.enabled or not TEXTURED.has(finish_id):
		return null
	var t: Array = TEXTURED[finish_id]
	var base := TEX_DIR + "blenderkit/" + (str(t[6]) if t.size() > 6 else finish_id)
	for map: String in ["_color.png", "_normal.png", "_rough.png"]:
		if not ResourceLoader.exists(base + map):
			return null
	var tint: Color = t[1]
	var mat := ShaderMaterial.new()
	mat.shader = PBR_SHADER
	mat.set_shader_parameter("color_map", load(base + "_color.png"))
	mat.set_shader_parameter("normal_map", load(base + "_normal.png"))
	mat.set_shader_parameter("rough_map", load(base + "_rough.png"))
	mat.set_shader_parameter("tile", float(t[0]))
	mat.set_shader_parameter("tint", Vector3(tint.r, tint.g, tint.b))
	mat.set_shader_parameter("bump", float(t[2]))
	mat.set_shader_parameter("roughness_scale", float(t[3]))
	mat.set_shader_parameter("specular_amount", float(t[4]))
	mat.set_shader_parameter("slab", float(t[5]) if t.size() > 5 else 0.0)
	mat.resource_name = finish_id
	return mat

## The `uv` arguments are kept for call compatibility; procedural finishes are sized
## in world metres.
func ivory_wall(_uv: Vector2 = Vector2(2.0, 1.0)) -> Material:
	return finish("plaster_ivory")

func library_wood_wall(_uv: Vector2 = Vector2(2.0, 1.0)) -> Material:
	return finish("wood_panel")

func exterior_stone(_uv: Vector2 = Vector2(3.0, 1.5)) -> Material:
	return finish("ashlar")

func cream_marble(_uv: Vector2 = Vector2(5.0, 5.0)) -> Material:
	return finish("marble_cream")

func marble_checker(_uv: Vector2 = Vector2(4.0, 4.0)) -> Material:
	return finish("marble_checker")

## Inlaid marble medallion in the Grand Hall floor (painted, see rug()).
func marble_medallion() -> Material:
	return rug("marble_inlay")

func walnut_parquet(_uv: Vector2 = Vector2(4.0, 4.0)) -> Material:
	return finish("walnut_parquet")

func wood_floor(_uv: Vector2 = Vector2(4.0, 4.0)) -> Material:
	return finish("oak_planks")

const RUG_SHADER := preload("res://shaders/rug.gdshader")
## Painted rug palettes: field, border, trim, motif.
const RUGS := {
	"burgundy": [Color(0.50, 0.12, 0.17), Color(0.30, 0.07, 0.10), Color(0.86, 0.68, 0.30), Color(0.16, 0.24, 0.42)],
	"emerald": [Color(0.12, 0.38, 0.28), Color(0.07, 0.22, 0.17), Color(0.86, 0.70, 0.34), Color(0.60, 0.16, 0.20)],
	"crimson": [Color(0.66, 0.14, 0.24), Color(0.42, 0.08, 0.15), Color(0.90, 0.74, 0.36), Color(0.92, 0.86, 0.72)],
	"marble_inlay": [Color(0.93, 0.90, 0.84), Color(0.26, 0.30, 0.44), Color(0.84, 0.68, 0.34), Color(0.56, 0.20, 0.24)],
}

## Painted rug (rug.gdshader). The rug mesh gets its size through the instance
## uniform `half_size` (see MansionArchitecture._rug). The `uv` argument is kept for
## call compatibility; the original rug_*.png textures stay in assets/textures.
func rug(palette: String) -> ShaderMaterial:
	var key := "rug_" + palette
	if _cache.has(key):
		return _cache[key]
	var c: Array = RUGS.get(palette, RUGS["burgundy"])
	var mat := ShaderMaterial.new()
	mat.shader = RUG_SHADER
	mat.set_shader_parameter("field_color", c[0])
	mat.set_shader_parameter("border_color", c[1])
	mat.set_shader_parameter("trim_color", c[2])
	mat.set_shader_parameter("motif_color", c[3])
	if palette == "marble_inlay":
		mat.set_shader_parameter("roughness_value", 0.28)
		mat.set_shader_parameter("fibre", 0.0)
	mat.resource_name = key
	_cache[key] = mat
	return mat

func rug_burgundy(_uv: Vector2 = Vector2.ONE) -> Material:
	return rug("burgundy")

func rug_emerald(_uv: Vector2 = Vector2.ONE) -> Material:
	return rug("emerald")

func rug_crimson(_uv: Vector2 = Vector2.ONE) -> Material:
	return rug("crimson")

func grass(uv: Vector2 = Vector2(8.0, 8.0)) -> StandardMaterial3D:
	# grass_warm.png is a local asset made by scripts/art/make_grass_warm.py; fall
	# back to the original lawn texture when it is missing.
	var tex := "grass_warm.png" if ResourceLoader.exists(TEX_DIR + "grass_warm.png") else "grass.png"
	var mat := get_pixel_mat(tex, uv, GRASS_TINT, 0.95)
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	mat.texture_repeat = true
	return mat

func cobble(_uv: Vector2 = Vector2(4.0, 4.0)) -> Material:
	return finish("flagstone")

func water_glow() -> StandardMaterial3D:
	var mat := get_pixel_mat("water_glow.png", Vector2(2.0, 2.0), Color(0.75, 0.95, 1.0), 0.15, 0.1)
	mat.emission_enabled = true
	mat.emission = Color(0.28, 0.72, 0.95)
	mat.emission_energy_multiplier = 0.85
	return mat

func gold_trim() -> StandardMaterial3D:
	return get_pbr_mat("gold_trim", Color(0.82, 0.65, 0.22), 0.32, 0.78)

func brass() -> StandardMaterial3D:
	return get_pbr_mat("brass", Color(0.74, 0.56, 0.24), 0.38, 0.70)

func ivory_stone() -> StandardMaterial3D:
	return get_pbr_mat("ivory_stone", Color(0.89, 0.85, 0.78), 0.78, 0.02)

func walnut_wood() -> StandardMaterial3D:
	return get_pbr_mat("walnut_wood", Color(0.32, 0.19, 0.12), 0.55, 0.0)

func crimson_velvet() -> StandardMaterial3D:
	return get_pbr_mat("crimson_velvet", Color(0.48, 0.10, 0.18), 0.90, 0.0)

func champagne_metal() -> StandardMaterial3D:
	return get_pbr_mat("champagne_metal", Color(0.78, 0.66, 0.42), 0.28, 0.78)

func tech_cyan_glow() -> StandardMaterial3D:
	return get_pbr_mat("tech_cyan_glow", Color(0.25, 0.85, 1.0), 0.25, 0.1, Color(0.20, 0.78, 0.98), 1.4)

## Warm gate & garden lantern glass registered in night_glow_materials.
func lantern_warm_glass() -> StandardMaterial3D:
	var mat := get_pbr_mat("lantern_warm_glass", Color(1.0, 0.86, 0.55), 0.18, 0.05, Color(1.0, 0.76, 0.38), 1.6)
	if not mat.has_meta("night_glow"):
		mat.set_meta("night_glow", true)
		mat.set_meta("day_albedo", Color(0.88, 0.84, 0.74))
		mat.set_meta("night_albedo", Color(1.0, 0.88, 0.58))
		mat.set_meta("base_emission", 1.6)
		night_glow_materials.append(mat)
		apply_night_glow(_last_night, [mat])
	return mat

## Window glass: cool reflective glass by day, warm lit rooms at night. The glow
## follows the continuous night factor (apply_night_glow, VIS-D).
func window_warm_glass() -> StandardMaterial3D:
	var mat := get_pbr_mat("window_warm_glass", Color(0.98, 0.84, 0.56), 0.2, 0.0, Color(0.98, 0.78, 0.42), 1.2)
	if not mat.has_meta("night_glow"):
		mat.set_meta("night_glow", true)
		mat.set_meta("day_albedo", Color(0.62, 0.74, 0.84))
		mat.set_meta("night_albedo", Color(0.98, 0.84, 0.56))
		mat.set_meta("base_emission", 1.2)
		night_glow_materials.append(mat)
		apply_night_glow(_last_night, [mat])
	return mat
