class_name PaintedHedge
extends RefCounted

## Shared painted-foliage material for the box hedges (VIS-UI-06): parterres in front
## of the house and the hedges that border the estate lots. One ShaderMaterial for all
## of them; each mesh passes its own half size as an instance uniform so the sunlit
## top bevel and the shaded base follow the box.

const SHADER_PATH := "res://shaders/painted_hedge.gdshader"

const INSET := 0.07

static var _material: ShaderMaterial = null


static func material() -> ShaderMaterial:
	if _material == null:
		_material = ShaderMaterial.new()
		_material.shader = load(SHADER_PATH) as Shader
	return _material


## Gives `mi` (a BoxMesh hedge of full `size`) the painted hedge look.
static func apply(mi: MeshInstance3D, size: Vector3) -> void:
	if mi == null:
		return
	# The box is only the dark inside of the hedge; the leaves stand on top of it.
	var inner := Vector3(size.x - INSET, size.y - INSET * 0.5, size.z - INSET)
	if mi.mesh is BoxMesh:
		var core := BoxMesh.new()
		core.size = inner
		mi.mesh = core
	mi.material_override = material()
	mi.set_instance_shader_parameter("half_size", inner * 0.5)
	_add_leaves(mi, size)


## Leaf shell (VIS-EXT-01): one-metre modules along the hedge plus a cap at each end.
static func _add_leaves(mi: MeshInstance3D, size: Vector3) -> void:
	var along_x := size.x >= size.z
	var length := maxf(size.x, size.z)
	var width := minf(size.x, size.z)
	var root := Node3D.new()
	root.name = "HedgeLeaves"
	root.position.y = -size.y * 0.5
	root.rotation.y = 0.0 if along_x else PI * 0.5
	mi.add_child(root)
	var count := maxi(1, roundi(length))
	var step := length / float(count)
	var places: Array[Transform3D] = []
	for i in count:
		# Every other module is turned around, so the repeat does not show.
		var turn := Basis(Vector3.UP, PI * float(i % 2)).scaled(Vector3(step, 1.0, 1.0))
		places.append(Transform3D(turn, Vector3(-length * 0.5 + (float(i) + 0.5) * step, 0.0, 0.0)))
	OwnFoliage.scatter(root, "Shell", OwnFoliage.hedge_shell(width, size.y), places)
	var ends: Array[Transform3D] = [
		Transform3D(Basis.IDENTITY, Vector3(length * 0.5, 0.0, 0.0)),
		Transform3D(Basis(Vector3.UP, PI), Vector3(-length * 0.5, 0.0, 0.0)),
	]
	OwnFoliage.scatter(root, "Caps", OwnFoliage.hedge_shell(width, size.y, true), ends)
