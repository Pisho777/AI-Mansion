class_name InteriorDofEffect
extends CompositorEffect

## GPU side of the indoor depth of field (VIS-DOF-01): see interior_dof_shader.gd. It runs
## after the transparent pass, so water and glass outside are blurred too. InteriorDof
## decides when it is on; while `enabled` is false it costs nothing.

const ShaderSource := preload("res://scripts/world/interior_dof_shader.gd")
const MAX_RECTS := 16
const CONTEXT := &"interior_dof"
const HALF_A := &"half_a"
const HALF_B := &"half_b"
## Blur radius on screen, as a fraction of the view height (13 px at 1080p).
const RADIUS := 0.012
## Distance from the building (metres) where the blur starts and where it is complete.
const RAMP_START := 0.35
const RAMP_END := 2.4

var amount: float = 0.0
var samples: int = 24
## Rect of each part of the building in focus (min_x, min_z, max_x, max_z).
var rects: PackedVector4Array = PackedVector4Array()

var _rd: RenderingDevice
var _shader: RID
var _pipeline: RID
var _sampler: RID
var _rect_buffer: RID


func _init() -> void:
	effect_callback_type = CompositorEffect.EFFECT_CALLBACK_TYPE_POST_TRANSPARENT
	access_resolved_color = true
	access_resolved_depth = true
	enabled = false
	_rd = RenderingServer.get_rendering_device()
	if _rd != null:
		RenderingServer.call_on_render_thread(_create_gpu_resources)


func _notification(what: int) -> void:
	if what == NOTIFICATION_PREDELETE and _rd != null:
		# Freeing the shader frees its pipeline.
		for rid: RID in [_shader, _sampler, _rect_buffer]:
			if rid.is_valid():
				_rd.free_rid(rid)


func _create_gpu_resources() -> void:
	var source := RDShaderSource.new()
	source.language = RenderingDevice.SHADER_LANGUAGE_GLSL
	source.source_compute = ShaderSource.SOURCE
	var spirv := _rd.shader_compile_spirv_from_source(source)
	if spirv.compile_error_compute != "":
		push_warning("InteriorDof: effect disabled, shader error: " + spirv.compile_error_compute)
		return
	_shader = _rd.shader_create_from_spirv(spirv)
	if not _shader.is_valid():
		return
	var state := RDSamplerState.new()
	state.min_filter = RenderingDevice.SAMPLER_FILTER_LINEAR
	state.mag_filter = RenderingDevice.SAMPLER_FILTER_LINEAR
	state.repeat_u = RenderingDevice.SAMPLER_REPEAT_MODE_CLAMP_TO_EDGE
	state.repeat_v = RenderingDevice.SAMPLER_REPEAT_MODE_CLAMP_TO_EDGE
	_sampler = _rd.sampler_create(state)
	_rect_buffer = _rd.uniform_buffer_create(MAX_RECTS * 16)
	_pipeline = _rd.compute_pipeline_create(_shader)


func _render_callback(_type: int, render_data: RenderData) -> void:
	if not _pipeline.is_valid() or amount <= 0.0 or rects.is_empty():
		return
	var buffers := render_data.get_render_scene_buffers() as RenderSceneBuffersRD
	var scene := render_data.get_render_scene_data()
	if buffers == null or scene == null:
		return
	var size := buffers.get_internal_size()
	if size.x < 2 or size.y < 2:
		return
	var half := Vector2i((size.x + 1) / 2, (size.y + 1) / 2)
	for tex: StringName in [HALF_A, HALF_B]:
		if not buffers.has_texture(CONTEXT, tex):
			buffers.create_texture(CONTEXT, tex, RenderingDevice.DATA_FORMAT_R16G16B16A16_SFLOAT,
				RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT | RenderingDevice.TEXTURE_USAGE_STORAGE_BIT,
				RenderingDevice.TEXTURE_SAMPLES_1, half, 1, 1, true, false)

	var count := mini(rects.size(), MAX_RECTS)
	var rect_bytes := rects.slice(0, count).to_byte_array()
	_rd.buffer_update(_rect_buffer, 0, rect_bytes.size(), rect_bytes)

	var cam := scene.get_cam_transform()
	# Already in reverse-Z form: depth = view_z * proj.z.z + proj.w.z (orthographic).
	var proj := scene.get_cam_projection()
	var floats := PackedFloat32Array([
		cam.basis.x.x, cam.basis.y.x, cam.basis.z.x, cam.origin.x,
		cam.basis.x.z, cam.basis.y.z, cam.basis.z.z, cam.origin.z,
		1.0 / absf(proj.x.x), 1.0 / absf(proj.y.y), proj.z.z, proj.w.z,
		amount, RADIUS * float(size.y) * 0.5, RAMP_START, RAMP_END,
	]).to_byte_array()

	var color := buffers.get_color_layer(0)
	var depth := buffers.get_depth_layer(0)
	var half_a := buffers.get_texture(CONTEXT, HALF_A)
	var half_b := buffers.get_texture(CONTEXT, HALF_B)
	_rd.draw_command_begin_label("Interior DoF", Color.WHITE)
	_dispatch(0, floats, count, size, half, color, depth, half_a)
	_dispatch(1, floats, count, size, half, half_a, depth, half_b)
	_dispatch(2, floats, count, size, size, half_b, depth, color)
	_rd.draw_command_end_label()


func _dispatch(mode: int, floats: PackedByteArray, count: int, size: Vector2i, dst_size: Vector2i, src: RID, depth: RID, dst: RID) -> void:
	var push := floats.duplicate()
	push.append_array(PackedInt32Array([mode, count, samples, 0, size.x, size.y, dst_size.x, dst_size.y]).to_byte_array())
	var uniform_set := UniformSetCacheRD.get_cache(_shader, 0, [
		_uniform(0, RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE, [_sampler, src]),
		_uniform(1, RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE, [_sampler, depth]),
		_uniform(2, RenderingDevice.UNIFORM_TYPE_IMAGE, [dst]),
		_uniform(3, RenderingDevice.UNIFORM_TYPE_UNIFORM_BUFFER, [_rect_buffer]),
	])
	var list := _rd.compute_list_begin()
	_rd.compute_list_bind_compute_pipeline(list, _pipeline)
	_rd.compute_list_bind_uniform_set(list, uniform_set, 0)
	_rd.compute_list_set_push_constant(list, push, push.size())
	_rd.compute_list_dispatch(list, ceili(dst_size.x / 8.0), ceili(dst_size.y / 8.0), 1)
	_rd.compute_list_end()


static func _uniform(binding: int, type: RenderingDevice.UniformType, ids: Array) -> RDUniform:
	var u := RDUniform.new()
	u.uniform_type = type
	u.binding = binding
	for id: RID in ids:
		u.add_id(id)
	return u
