class_name MeshMerge
extends RefCounted

## Fewer draw calls for imported furniture (VIS-PERF-01). Many furniture models are
## made of hundreds of small meshes (a bookshelf has 177: one per book), and each
## mesh is a draw call. A model instance made only of plain nodes and meshes is
## replaced by one MeshInstance3D with one surface per material. The merged mesh is
## built once per model and shared by every copy. Looks the same: same materials,
## same transforms, same shadows.
##
## Models with anything else inside (lights, animation, skeletons, collision, water)
## are left as they are.

const MIN_MESHES := 4

static var enabled: bool = true
static var _cache: Dictionary = {}
## Draw calls saved so far (surfaces before - surfaces after), for the logs and tests.
static var surfaces_saved: int = 0


## Merges `inst` (a freshly instantiated model) in place. `key` identifies the
## model (its file name). Returns true when the model was merged.
static func merge_instance(inst: Node3D, key: String) -> bool:
	if not enabled or inst == null:
		return false
	var meshes: Array[MeshInstance3D] = []
	if not _collect(inst, meshes):
		return false
	if meshes.size() < MIN_MESHES:
		return false
	var merged: Array = _cache.get(key, [])
	if merged.is_empty():
		merged = _build(inst, meshes)
		if merged.is_empty():
			return false
		_cache[key] = merged
	var before := 0
	for mi in meshes:
		before += mi.mesh.get_surface_count()
	var shadow := meshes[0].cast_shadow
	for child in inst.get_children():
		inst.remove_child(child)
		child.free()
	var out := MeshInstance3D.new()
	out.name = "Merged"
	out.mesh = merged[0]
	out.cast_shadow = shadow
	inst.add_child(out)
	surfaces_saved += before - (merged[0] as ArrayMesh).get_surface_count()
	return true


## True when the subtree holds only Node3D and MeshInstance3D nodes, with plain
## materials (no water or other effect materials that are changed per surface later).
static func _collect(node: Node, out: Array[MeshInstance3D]) -> bool:
	for child in node.get_children():
		if child is MeshInstance3D:
			var mi := child as MeshInstance3D
			if mi.mesh == null or mi.skin != null:
				return false
			for i in mi.mesh.get_surface_count():
				var m := mi.get_active_material(i)
				if m != null and m.resource_name.to_lower().contains("water"):
					return false
			out.append(mi)
		elif child.get_class() != "Node3D":
			return false
		if not _collect(child, out):
			return false
	return true


static func _build(root: Node3D, meshes: Array[MeshInstance3D]) -> Array:
	var tools := {}
	var order: Array = []
	for mi in meshes:
		var xf := _relative_xf(root, mi)
		for i in mi.mesh.get_surface_count():
			if mi.mesh.surface_get_primitive_type(i) != Mesh.PRIMITIVE_TRIANGLES:
				return []
			var mat := mi.get_active_material(i)
			var k: Variant = mat if mat != null else "none"
			if not tools.has(k):
				var st := SurfaceTool.new()
				st.begin(Mesh.PRIMITIVE_TRIANGLES)
				tools[k] = st
				order.append(k)
			(tools[k] as SurfaceTool).append_from(mi.mesh, i, xf)
	var am := ArrayMesh.new()
	for k in order:
		var st := tools[k] as SurfaceTool
		st.commit(am)
		if k is Material:
			am.surface_set_material(am.get_surface_count() - 1, k)
	return [am]


static func _relative_xf(root: Node3D, n: Node3D) -> Transform3D:
	var xf := Transform3D.IDENTITY
	var cur: Node = n
	while cur != null and cur != root:
		if cur is Node3D:
			xf = (cur as Node3D).transform * xf
		cur = cur.get_parent()
	return xf
