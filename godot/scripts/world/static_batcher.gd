class_name StaticBatcher
extends RefCounted

## Joins things that never move into one mesh for each material and square of land
## (PERF-MAP-01). A furnished house is thousands of pieces, and the processor has to prepare
## each one, four more times for the shadows.
##
## Only for scenery that stands still: the originals are hidden, not deleted, and
## `undo` brings them back. Glass and shaders with values per piece are left alone.

const HIDDEN := &"static_batched"


## Returns the node with the joined meshes. `skip` (Node -> bool) leaves pieces out.
static func batch(root: Node3D, parent: Node3D, cell: float = 14.0, skip: Callable = Callable()) -> Node3D:
	var out := Node3D.new()
	out.name = "StaticBatch"
	parent.add_child(out)
	var groups := {}
	for n: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
		if n.mesh == null or not n.is_visible_in_tree() or n.skin != null or n.get_blend_shape_count() > 0 or n.mesh is ImmediateMesh:
			continue
		if n.transparency > 0.0 or n.material_overlay != null or (skip.is_valid() and skip.call(n)):
			continue
		var mats: Array[Material] = []
		for s in n.mesh.get_surface_count():
			mats.append(n.get_active_material(s))
		if mats.is_empty() or not mats.all(_joinable) or n.global_transform.basis.determinant() <= 0.0:
			continue
		var c := (n.global_transform * n.get_aabb()).get_center()
		for s in mats.size():
			# A size class of its own, so small things can still vanish with the distance.
			var small := n.visibility_range_end > 0.0
			var key := [mats[s], floori(c.x / cell), floori(c.z / cell), n.cast_shadow, n.layers, small, floori(c.y / 3.4)]
			if not groups.has(key):
				groups[key] = []
			groups[key].append([n, s])
		n.set_meta(HIDDEN, true)
	for key: Array in groups:
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		var reach := 0.0
		var middle := Vector3.ZERO
		for p: Array in groups[key]:
			var n: MeshInstance3D = p[0]
			st.append_from(_indexed(n.mesh, p[1]), 0 if not (n.mesh is ArrayMesh) or _needs_index(n.mesh, p[1]) else p[1], n.global_transform)
			reach = maxf(reach, n.visibility_range_end)
			middle += (n.global_transform * n.get_aabb()).get_center() / float((groups[key] as Array).size())
		var mi := MeshInstance3D.new()
		mi.mesh = st.commit()
		mi.material_override = key[0]
		mi.cast_shadow = key[3]
		mi.layers = key[4]
		if key[5]:
			mi.visibility_range_end = reach + cell * 0.5
		out.add_child(mi)
	for n: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
		if n.has_meta(HIDDEN):
			n.visible = false
	return out


static func undo(root: Node3D, batch_node: Node3D) -> void:
	for n: MeshInstance3D in root.find_children("*", "MeshInstance3D", true, false):
		if n.has_meta(HIDDEN):
			n.remove_meta(HIDDEN)
			n.visible = true
	batch_node.queue_free()


static func _needs_index(m: Mesh, s: int) -> bool:
	return m is ArrayMesh and (m as ArrayMesh).surface_get_array_index_len(s) == 0


## append_from loses pieces without an index when others in the group have one.
static func _indexed(m: Mesh, s: int) -> Mesh:
	if not _needs_index(m, s):
		return m
	var st := SurfaceTool.new()
	st.create_from(m, s)
	st.index()
	return st.commit()


static func _joinable(m: Material) -> bool:
	if m is BaseMaterial3D:
		return m.transparency in [BaseMaterial3D.TRANSPARENCY_DISABLED, BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR] and m.billboard_mode == BaseMaterial3D.BILLBOARD_DISABLED
	if m is ShaderMaterial and m.shader != null:
		var code: String = m.shader.code
		return not (code.contains("instance uniform") or code.contains("ALPHA") or code.contains("INSTANCE_") or code.contains("NODE_POSITION") or code.contains("screen_texture"))
	return false
