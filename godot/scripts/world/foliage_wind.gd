class_name FoliageWind
extends RefCounted

## Gives the nature models (trees, bushes, flowers) the shared wind (VIS-E).
## The imported StandardMaterial3D of each surface is swapped for a foliage_wind
## ShaderMaterial that keeps its texture, so the art stays the same and only motion
## and soft painted shading are added. Materials are cached per source material and
## kind: a hundred trees of the same model share one material.

const SHADER_PATH := "res://shaders/foliage_wind.gdshader"
const KIND_TREE := "tree"
const KIND_BUSH := "bush"
const KIND_FLOWER := "flower"
const KIND_HEDGE := "hedge"

## sway (lean per metre of height), flutter (m), translucency.
const KIND_PARAMS := {
	KIND_TREE: [0.045, 0.035, 0.32],
	KIND_BUSH: [0.07, 0.02, 0.28],
	KIND_FLOWER: [0.12, 0.012, 0.25],
	KIND_HEDGE: [0.012, 0.006, 0.18],
}

## Inertia (s, how late the plant answers a passing front) and natural sway
## frequency (wind_phase units) per kind, WorldWind 3: heavy crowns swing slowly.
const KIND_DYNAMICS := {
	KIND_TREE: [0.55, 0.72],
	KIND_BUSH: [0.30, 1.05],
	KIND_FLOWER: [0.16, 1.50],
	KIND_HEDGE: [0.40, 0.95],
}

static var enabled: bool = true
static var _shader: Shader
static var _cache: Dictionary = {}


## Kind for a NatureProps model path ("trees/...", "bushes/...", "flowers/...").
static func kind_for_path(rel: String) -> String:
	if rel.begins_with("trees/"):
		return KIND_TREE
	if rel.begins_with("bushes/"):
		return KIND_BUSH
	if rel.begins_with("flowers/"):
		return KIND_FLOWER
	return ""


static func is_bark(mat_name: String) -> bool:
	var n := mat_name.to_lower()
	return n.contains("bark") or n.contains("trunk") or n.contains("wood") or n.contains("stem")


## Applies the wind material to every mesh under `root`. Returns the number of
## surfaces changed (0 when disabled or nothing matched).
static func apply(root: Node, kind: String) -> int:
	if not enabled or root == null or not KIND_PARAMS.has(kind):
		return 0
	if _shader == null:
		_shader = load(SHADER_PATH) as Shader
		if _shader == null:
			return 0
	var changed := 0
	var meshes: Array[Node] = root.find_children("*", "MeshInstance3D", true, false)
	if root is MeshInstance3D:
		meshes.append(root)
	for node in meshes:
		var mi := node as MeshInstance3D
		if mi.mesh == null:
			continue
		var top := mi.mesh.get_aabb().end.y
		for i in mi.mesh.get_surface_count():
			var src := mi.get_surface_override_material(i)
			if src == null:
				src = mi.mesh.surface_get_material(i)
			if not (src is BaseMaterial3D):
				continue
			mi.set_surface_override_material(i, _material_for(src as BaseMaterial3D, kind, top))
			changed += 1
	return changed


static func _material_for(src: BaseMaterial3D, kind: String, height: float) -> ShaderMaterial:
	var key := "%d|%s|%.2f" % [src.get_instance_id(), kind, height]
	if _cache.has(key):
		return _cache[key]
	var p: Array = KIND_PARAMS[kind]
	var bark := is_bark(src.resource_name)
	var m := ShaderMaterial.new()
	m.shader = _shader
	m.resource_name = "FoliageWind_%s_%s" % [kind, src.resource_name]
	m.set_shader_parameter("albedo_texture", src.albedo_texture)
	m.set_shader_parameter("albedo_color", src.albedo_color)
	var scissor := src.alpha_scissor_threshold if src.transparency == BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR else 0.02
	m.set_shader_parameter("alpha_scissor", scissor)
	m.set_shader_parameter("model_height", maxf(0.2, height))
	m.set_shader_parameter("sway", float(p[0]))
	m.set_shader_parameter("flutter", 0.0 if bark else float(p[1]))
	m.set_shader_parameter("leafy", 0.0 if bark else 1.0)
	m.set_shader_parameter("translucency", float(p[2]))
	var dyn: Array = KIND_DYNAMICS.get(kind, [0.45, 0.8])
	m.set_shader_parameter("inertia", float(dyn[0]))
	m.set_shader_parameter("natural_freq", float(dyn[1]))
	_cache[key] = m
	return m
