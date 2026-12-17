class_name AppearanceApplier
extends RefCounted

## Applies a CharacterAppearance to an instanced model that follows the creator contract:
##   * "Coat" mesh   -> pet_coat shader (colours, pattern)
##   * "EyesOpen"    -> surfaces named PetEyeIris take the eye colour
##   * "Item_<id>"   -> shown only when worn; surfaces whose material starts with "Tint"
##                      take the item colour, "Fixed*" keep theirs
## Works on any node tree, so a future base (another species, a humanoid) only needs the
## same mesh and material names.

const Catalog := preload("res://scripts/appearance/appearance_catalog.gd")
const COAT_SHADER := preload("res://shaders/pet_coat.gdshader")
const META_COAT := "_appearance_coat_mat"


static func find_meshes(root: Node) -> Dictionary:
	var out := {}
	_collect(root, out)
	return out


static func _collect(n: Node, out: Dictionary) -> void:
	if n is MeshInstance3D:
		out[str(n.name)] = n
	for c in n.get_children():
		_collect(c, out)


static func apply(root: Node, app: CharacterAppearance, meshes: Dictionary = {}) -> void:
	if root == null or app == null:
		return
	if meshes.is_empty():
		meshes = find_meshes(root)
	var coat: MeshInstance3D = meshes.get("Coat")
	if coat != null:
		var mat: ShaderMaterial = coat.get_meta(META_COAT) if coat.has_meta(META_COAT) else null
		if mat == null:
			mat = ShaderMaterial.new()
			mat.shader = COAT_SHADER
			coat.set_meta(META_COAT, mat)
			coat.material_override = mat
		mat.set_shader_parameter("coat_color", app.get_color("coat"))
		mat.set_shader_parameter("accent_color", app.get_color("accent"))
		mat.set_shader_parameter("pattern_color", app.get_color("pattern_color"))
		mat.set_shader_parameter("pattern_type", Catalog.pattern_shader_id(app.pattern))
		mat.set_shader_parameter("pattern_scale", app.pattern_scale)
	var eyes: MeshInstance3D = meshes.get("EyesOpen")
	if eyes != null:
		_tint_surfaces(eyes, "PetEyeIris", app.get_color("eyes"), 0.25, 0.0)
	var worn := {}
	for slot in app.items.keys():
		worn[str(app.items[slot]["id"])] = app.items[slot]["color"]
	for mesh_name in meshes.keys():
		if not str(mesh_name).begins_with("Item_"):
			continue
		var mi: MeshInstance3D = meshes[mesh_name]
		var item_id := _item_for_mesh(str(mesh_name))
		mi.visible = worn.has(item_id)
		if mi.visible:
			var it := Catalog.item(item_id)
			var metal := 0.9 if bool(it.get("metallic", false)) else 0.0
			_tint_surfaces(mi, "Tint", worn[item_id], 0.35 if metal > 0.0 else 0.8, metal)


## Catalog item whose mesh is this node (falls back to the name after "Item_").
static func _item_for_mesh(mesh_name: String) -> String:
	for iid in Catalog.all_item_ids():
		if str(Catalog.item(iid).get("mesh", "")) == mesh_name:
			return str(iid)
	return mesh_name.trim_prefix("Item_")


static func _tint_surfaces(mi: MeshInstance3D, prefix: String, color: Color, rough: float, metal: float) -> void:
	if mi.mesh == null:
		return
	for i in range(mi.mesh.get_surface_count()):
		var src := mi.mesh.surface_get_material(i)
		if src == null or not src.resource_name.begins_with(prefix):
			continue
		var m := mi.get_surface_override_material(i) as StandardMaterial3D
		if m == null:
			m = StandardMaterial3D.new()
			m.resource_name = src.resource_name + "_tinted"
			mi.set_surface_override_material(i, m)
		m.albedo_color = color
		m.roughness = rough
		m.metallic = metal
		m.metallic_specular = 0.35
		m.rim_enabled = true
		m.rim = 0.2
