class_name MansionMaterials
extends RefCounted

## Shared cached material palette for AI MANSION (Godot 4.7).
## Enforces consistent aristocratic materials and nearest-neighbor pixel-art filtering
## without duplicating StandardMaterial3D instances across rooms.

const TEX_DIR := "res://assets/textures/"
## Lawn tint on top of grass_warm.png, a warmer spring-green recolor of grass.png
## (VIS-AFK-01). Kept as a constant so the estate lots use the same lawn.
const GRASS_TINT := Color(1.0, 1.0, 1.0)

var _cache: Dictionary = {}

func get_pixel_mat(tex_name: String, uv_scale: Vector2 = Vector2.ONE, tint: Color = Color.WHITE, roughness: float = 0.85, metallic: float = 0.0) -> StandardMaterial3D:
	var key := "tex_%s_%s_%s_%.2f_%.2f" % [tex_name, str(uv_scale), tint.to_html(false), roughness, metallic]
	if _cache.has(key):
		return _cache[key]

	var mat := StandardMaterial3D.new()
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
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

func ivory_wall(uv: Vector2 = Vector2(2.0, 1.0)) -> StandardMaterial3D:
	return get_pixel_mat("wall_interior.png", uv, Color.WHITE, 0.82)

func library_wood_wall(uv: Vector2 = Vector2(2.0, 1.0)) -> StandardMaterial3D:
	return get_pixel_mat("wall_library_wood.png", uv, Color.WHITE, 0.72)

func exterior_stone(uv: Vector2 = Vector2(3.0, 1.5)) -> StandardMaterial3D:
	return get_pixel_mat("stone_exterior.png", uv, Color(0.95, 0.92, 0.87), 0.88)

func cream_marble(uv: Vector2 = Vector2(5.0, 5.0)) -> StandardMaterial3D:
	return get_pixel_mat("marble_cream.png", uv, Color.WHITE, 0.35, 0.05)

func marble_checker(uv: Vector2 = Vector2(4.0, 4.0)) -> StandardMaterial3D:
	return get_pixel_mat("marble_checker.png", uv, Color.WHITE, 0.40, 0.04)

func marble_medallion() -> StandardMaterial3D:
	return get_pixel_mat("marble_medallion.png", Vector2.ONE, Color.WHITE, 0.30, 0.08)

func walnut_parquet(uv: Vector2 = Vector2(4.0, 4.0)) -> StandardMaterial3D:
	return get_pixel_mat("walnut_parquet.png", uv, Color.WHITE, 0.58)

func wood_floor(uv: Vector2 = Vector2(4.0, 4.0)) -> StandardMaterial3D:
	return get_pixel_mat("wood_floor.png", uv, Color.WHITE, 0.65)

func rug_burgundy(uv: Vector2 = Vector2.ONE) -> StandardMaterial3D:
	return get_pixel_mat("rug_burgundy.png", uv, Color.WHITE, 0.95)

func rug_emerald(uv: Vector2 = Vector2.ONE) -> StandardMaterial3D:
	return get_pixel_mat("rug_emerald.png", uv, Color.WHITE, 0.95)

func rug_crimson(uv: Vector2 = Vector2.ONE) -> StandardMaterial3D:
	return get_pixel_mat("rug_crimson.png", uv, Color.WHITE, 0.95)

func grass(uv: Vector2 = Vector2(8.0, 8.0)) -> StandardMaterial3D:
	# grass_warm.png is a local asset made by scripts/art/make_grass_warm.py; fall
	# back to the original lawn texture when it is missing.
	var tex := "grass_warm.png" if ResourceLoader.exists(TEX_DIR + "grass_warm.png") else "grass.png"
	var mat := get_pixel_mat(tex, uv, GRASS_TINT, 0.95)
	mat.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	mat.texture_repeat = true
	return mat

func cobble(uv: Vector2 = Vector2(4.0, 4.0)) -> StandardMaterial3D:
	return get_pixel_mat("cobble.png", uv, Color.WHITE, 0.85)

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

func tech_cyan_glow() -> StandardMaterial3D:
	return get_pbr_mat("tech_cyan_glow", Color(0.25, 0.85, 1.0), 0.25, 0.1, Color(0.20, 0.78, 0.98), 1.4)

func window_warm_glass() -> StandardMaterial3D:
	return get_pbr_mat("window_warm_glass", Color(0.98, 0.84, 0.56), 0.2, 0.0, Color(0.98, 0.78, 0.42), 1.2)
