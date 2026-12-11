class_name PaintedHedge
extends RefCounted

## Shared painted-foliage material for the box hedges (VIS-UI-06): parterres in front
## of the house and the hedges that border the estate lots. One ShaderMaterial for all
## of them; each mesh passes its own half size as an instance uniform so the sunlit
## top bevel and the shaded base follow the box.

const SHADER_PATH := "res://shaders/painted_hedge.gdshader"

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
	mi.material_override = material()
	mi.set_instance_shader_parameter("half_size", size * 0.5)
