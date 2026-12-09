class_name TerrainMeshBuilder
extends RefCounted

## Builds smooth ArrayMesh + ConcavePolygonShape3D for a TerrainChunk.
## Uses TerrainProperty.get_height_at() at chunk edges so adjacent chunks/regions
## share identical vertex positions and normals with zero visible seams.

static func build_chunk_mesh(chunk: TerrainChunk, property: TerrainProperty) -> ArrayMesh:
	var n := chunk.vertex_count_x
	var res := chunk.resolution

	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	var colors := PackedColorArray()
	var uvs := PackedVector2Array()
	var indices := PackedInt32Array()

	vertices.resize(n * n)
	normals.resize(n * n)
	colors.resize(n * n)
	uvs.resize(n * n)

	var step := TerrainConstants.VERTEX_SPACING

	for vz in range(n):
		for vx in range(n):
			var idx := chunk.vertex_index(vx, vz)
			var wxz := chunk.vertex_world_xz(vx, vz)
			var h := chunk.current_heights[idx]
			vertices[idx] = Vector3(wxz.x, h, wxz.y)
			colors[idx] = chunk.surface_weights[idx]
			uvs[idx] = Vector2(float(vx) / float(res), float(vz) / float(res))

			# Central-difference normal across global property so chunk borders match seamlessly
			var h_l := property.get_height_at(wxz.x - step, wxz.y)
			var h_r := property.get_height_at(wxz.x + step, wxz.y)
			var h_d := property.get_height_at(wxz.x, wxz.y - step)
			var h_u := property.get_height_at(wxz.x, wxz.y + step)
			normals[idx] = Vector3(h_l - h_r, 2.0 * step, h_d - h_u).normalized()

	for cz in range(res):
		for cx in range(res):
			var i00 := chunk.vertex_index(cx, cz)
			var i10 := chunk.vertex_index(cx + 1, cz)
			var i01 := chunk.vertex_index(cx, cz + 1)
			var i11 := chunk.vertex_index(cx + 1, cz + 1)

			indices.append(i00)
			indices.append(i10)
			indices.append(i11)

			indices.append(i00)
			indices.append(i11)
			indices.append(i01)

	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_COLOR] = colors
	arrays[Mesh.ARRAY_TEX_UV] = uvs
	arrays[Mesh.ARRAY_INDEX] = indices

	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh
