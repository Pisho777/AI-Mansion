class_name FoliageLod
extends RefCounted

## Lighter copies of the plants of OwnFoliage for the distance (PERF-MAP-01).
##
## A leaf is four vertices and two triangles (OwnFoliage.Brush.leaf). Keeping one leaf in
## `n` and growing it by about the square root of `n` covers the same crown with far fewer
## triangles, with the same colours, normals and wind. Trunk and dark core are simplified.

static var _cache: Dictionary = {}


static func thin(source: ArrayMesh, keep: float, solid: float = 0.4) -> ArrayMesh:
	var key := "%d|%.3f|%.2f" % [source.get_instance_id(), keep, solid]
	if _cache.has(key):
		return _cache[key]
	var out := ArrayMesh.new()
	for s in source.get_surface_count():
		var arr := source.surface_get_arrays(s)
		_surface(out, arr, keep, solid)
		if out.get_surface_count() > 0:
			out.surface_set_material(out.get_surface_count() - 1, source.surface_get_material(s))
	_cache[key] = out
	return out


static func _surface(out: ArrayMesh, arr: Array, keep: float, solid: float) -> void:
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var n: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	var c: PackedColorArray = arr[Mesh.ARRAY_COLOR]
	var idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	var has_col := c.size() == v.size()
	var nv := PackedVector3Array()
	var nn := PackedVector3Array()
	var nc := PackedColorArray()
	var ni := PackedInt32Array()
	var body := PackedInt32Array()
	var grow := minf(1.0 / sqrt(keep), 4.0) * 0.92
	var leaves := 0
	var i := 0
	while i < idx.size():
		var a := idx[i]
		if i + 5 < idx.size() and idx[i + 1] == a + 1 and idx[i + 2] == a + 3 and idx[i + 3] == a and idx[i + 4] == a + 3 and idx[i + 5] == a + 2:
			# Every leaf has its own turn, spread evenly along the crown.
			if fposmod(leaves * 0.618034, 1.0) < keep:
				var mid := (v[a] + v[a + 3]) * 0.5
				var at := nv.size()
				for k in 4:
					nv.append(mid + (v[a + k] - mid) * grow)
					nn.append(n[a + k])
					nc.append(c[a + k] if has_col else Color.WHITE)
				ni.append_array([at, at + 1, at + 3, at, at + 3, at + 2])
			leaves += 1
			i += 6
		else:
			body.append_array([a, idx[i + 1], idx[i + 2]])
			i += 3
	if not body.is_empty():
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = v
		arrays[Mesh.ARRAY_NORMAL] = n
		if has_col:
			arrays[Mesh.ARRAY_COLOR] = c
		arrays[Mesh.ARRAY_INDEX] = body
		var im := ImporterMesh.new()
		im.add_surface(Mesh.PRIMITIVE_TRIANGLES, arrays)
		im.generate_lods(60.0, -1.0, [])
		var best := body
		for l in im.get_surface_lod_count(0):
			var li := im.get_surface_lod_indices(0, l)
			if li.size() >= body.size() * solid * 0.6:
				best = li
		var map := {}
		for q in best:
			if not map.has(q):
				map[q] = nv.size()
				nv.append(v[q])
				nn.append(n[q])
				nc.append(c[q] if has_col else Color.WHITE)
			ni.append(map[q])
	if ni.is_empty():
		return
	var res := []
	res.resize(Mesh.ARRAY_MAX)
	res[Mesh.ARRAY_VERTEX] = nv
	res[Mesh.ARRAY_NORMAL] = nn
	res[Mesh.ARRAY_COLOR] = nc
	res[Mesh.ARRAY_INDEX] = ni
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, res)


static func triangles(m: Mesh) -> int:
	var t := 0
	for s in (m as ArrayMesh).get_surface_count():
		t += (m as ArrayMesh).surface_get_array_index_len(s) / 3
	return t


## A closed shape (rock) with about `share` of its triangles.
static func simplified(m: Mesh, share: float) -> Mesh:
	var arr := m.surface_get_arrays(0)
	if arr[Mesh.ARRAY_INDEX] == null:
		var st := SurfaceTool.new()
		st.create_from(m, 0)
		st.index()
		arr = st.commit_to_arrays()
	var im := ImporterMesh.new()
	im.add_surface(Mesh.PRIMITIVE_TRIANGLES, arr)
	im.generate_lods(60.0, -1.0, [])
	var full: int = (arr[Mesh.ARRAY_INDEX] as PackedInt32Array).size()
	var best: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
	for l in im.get_surface_lod_count(0):
		var li := im.get_surface_lod_indices(0, l)
		if li.size() >= full * share * 0.6:
			best = li
	arr[Mesh.ARRAY_INDEX] = best
	var out := ArrayMesh.new()
	out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	return out
