class_name Character2DIn3D
extends CharacterBody3D

## Definitive 2D-in-3D Pixel-Art Character Controller (v1.0).
## Loads 960x3936 (12x41, 80x96 px/frame) spritesheets validated against <id>.json metadata,
## supports 8 distinct directions (no horizontal mirroring), Loop / One-shot / Transition rules,
## idle_taunt after prolonged inactivity, foot anchor alignment, and ALPHA_CUT_DISCARD 3D occlusion.

const EXPECTED_FRAME_W := 80
const EXPECTED_FRAME_H := 96
const EXPECTED_COLS := 12
const EXPECTED_ROWS := 41

@export var character_id: String = "character"
@export var display_name: String = "Character"
@export var metadata_path: String = "res://assets/characters/master/master.json"
@export var sprite_pixel_size: float = 0.016
@export var idle_taunt_delay: float = 14.0

var anim_sprite: AnimatedSprite3D
var facing: String = "south" # 8-way: north, northeast, east, southeast, south, southwest, west, northwest
var behavioral_state: String = "idle"

var character_meta: Dictionary = {}
var animations_meta: Dictionary = {}
var current_anim_id: String = "idle_south"
var current_anim_type: String = "loop" # "loop" | "one_shot" | "transition"
var _return_anim_id: String = "idle_south"
var _transition_target_state: String = "idle"
var _is_locked_transition: bool = false
var _idle_elapsed: float = 0.0

func _ready() -> void:
	_setup_visuals()
	_setup_collision()

func _setup_collision() -> void:
	if has_node("CollisionShape3D"):
		return
	var col := CollisionShape3D.new()
	col.name = "CollisionShape3D"
	var shape := CapsuleShape3D.new()
	shape.radius = 0.26
	shape.height = 1.15
	col.shape = shape
	col.position = Vector3(0.0, 0.58, 0.0)
	add_child(col)

func _setup_visuals() -> void:
	if not has_node("AnimatedSprite3D"):
		anim_sprite = AnimatedSprite3D.new()
		anim_sprite.name = "AnimatedSprite3D"
		add_child(anim_sprite)
	else:
		anim_sprite = $AnimatedSprite3D

	anim_sprite.pixel_size = sprite_pixel_size
	anim_sprite.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	anim_sprite.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
	anim_sprite.alpha_cut = SpriteBase3D.ALPHA_CUT_DISCARD
	anim_sprite.alpha_scissor_threshold = 0.5
	anim_sprite.shaded = true
	anim_sprite.flip_h = false
	anim_sprite.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON

	if not anim_sprite.animation_finished.is_connected(_on_animation_finished):
		anim_sprite.animation_finished.connect(_on_animation_finished)

	_load_from_metadata(metadata_path)

	# Dynamic 3D ground shadow disc (never baked into sprite)
	if not has_node("ShadowDisc"):
		var shadow := MeshInstance3D.new()
		shadow.name = "ShadowDisc"
		var cyl := CylinderMesh.new()
		cyl.top_radius = 0.28
		cyl.bottom_radius = 0.28
		cyl.height = 0.01
		cyl.radial_segments = 12
		shadow.mesh = cyl
		var mat := StandardMaterial3D.new()
		mat.albedo_color = Color(0.04, 0.03, 0.08, 0.45)
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		shadow.material_override = mat
		shadow.position = Vector3(0.0, 0.012, 0.0)
		add_child(shadow)

## Level visibility (SmartWallSystem): hides only the visuals, never the body,
## so simulation, navigation and collisions keep running on hidden levels.
var is_level_visible: bool = true
var is_xray: bool = false

func set_level_visible(show: bool) -> void:
	if show == is_level_visible:
		return
	is_level_visible = show
	if anim_sprite != null:
		anim_sprite.visible = show
	var sd := get_node_or_null("ShadowDisc") as Node3D
	if sd != null:
		sd.visible = show

## X-ray silhouette when architecture hides the character from the camera: the sprite
## is drawn on top with a cool tint instead of opening walls or roofs.
func set_xray(enabled: bool) -> void:
	if enabled == is_xray or anim_sprite == null:
		return
	is_xray = enabled
	anim_sprite.no_depth_test = enabled
	anim_sprite.render_priority = 10 if enabled else 0
	anim_sprite.alpha_cut = SpriteBase3D.ALPHA_CUT_DISABLED if enabled else SpriteBase3D.ALPHA_CUT_DISCARD
	anim_sprite.modulate = Color(0.62, 0.78, 1.0, 0.72) if enabled else Color.WHITE

func _load_from_metadata(json_path: String) -> void:
	if not FileAccess.file_exists(json_path):
		push_error("Character metadata not found: %s" % json_path)
		return

	var f := FileAccess.open(json_path, FileAccess.READ)
	var parsed = JSON.parse_string(f.get_as_text())
	f.close()
	if typeof(parsed) != TYPE_DICTIONARY:
		push_error("Invalid character metadata JSON: %s" % json_path)
		return

	character_meta = parsed as Dictionary
	var fw := int(character_meta.get("frame_width", 0))
	var fh := int(character_meta.get("frame_height", 0))
	var cols := int(character_meta.get("columns", 0))
	var rows := int(character_meta.get("rows", 0))
	if fw != EXPECTED_FRAME_W or fh != EXPECTED_FRAME_H or cols != EXPECTED_COLS or rows != EXPECTED_ROWS:
		push_error("Invalid spritesheet spec in %s: expected 80x96 (12x41)" % json_path)
		return

	var sheet_file := str(character_meta.get("spritesheet", ""))
	var sheet_path := json_path.get_base_dir().path_join(sheet_file)
	var tex := load(sheet_path) as Texture2D
	if tex == null:
		push_error("Failed to load spritesheet: %s" % sheet_path)
		return

	if tex.get_width() != EXPECTED_FRAME_W * EXPECTED_COLS or tex.get_height() != EXPECTED_FRAME_H * EXPECTED_ROWS:
		push_error("Spritesheet %s must be 960x3936, got %dx%d" % [sheet_path, tex.get_width(), tex.get_height()])
		return

	var anchor: Dictionary = character_meta.get("anchor", {"x": 40, "y": 88})
	var anchor_y := float(anchor.get("y", 88))
	anim_sprite.offset = Vector2(0.0, float(fh) * 0.5 - (float(fh) - anchor_y))

	animations_meta = character_meta.get("animations", {})
	var sf := SpriteFrames.new()
	if sf.has_animation("default"):
		sf.remove_animation("default")

	for anim_id in animations_meta.keys():
		var spec: Dictionary = animations_meta[anim_id]
		var row := int(spec.get("row", 0))
		var frame_count := int(spec.get("frame_count", 1))
		var fps := float(spec.get("fps", 5.0))
		var is_loop := bool(spec.get("loop", true))
		var explicit_frames: Array = spec.get("frames", [])

		sf.add_animation(anim_id)
		sf.set_animation_speed(anim_id, fps)
		sf.set_animation_loop(anim_id, is_loop)

		if explicit_frames.size() > 0:
			for col_idx in explicit_frames:
				var atlas := AtlasTexture.new()
				atlas.atlas = tex
				atlas.region = Rect2(int(col_idx) * fw, row * fh, fw, fh)
				sf.add_frame(anim_id, atlas)
		else:
			for c in range(frame_count):
				var atlas := AtlasTexture.new()
				atlas.atlas = tex
				atlas.region = Rect2(c * fw, row * fh, fw, fh)
				sf.add_frame(anim_id, atlas)

	anim_sprite.sprite_frames = sf
	play_named_animation("idle_south")

func _process(delta: float) -> void:
	if current_anim_id.begins_with("idle_") and current_anim_id != "idle_taunt" and not _is_locked_transition:
		_idle_elapsed += delta
		if _idle_elapsed >= idle_taunt_delay and animations_meta.has("idle_taunt"):
			_idle_elapsed = 0.0
			play_named_animation("idle_taunt")
	else:
		_idle_elapsed = 0.0

func play_directional_animation(moving: bool) -> void:
	var candidate := "%s_%s" % ["walk" if moving else "idle", facing]
	if moving or current_anim_id != "idle_taunt":
		play_named_animation(candidate)

func play_named_animation(anim_id: String, force: bool = false) -> void:
	if anim_sprite == null or anim_sprite.sprite_frames == null:
		return
	if _is_locked_transition and not force:
		return
	if not anim_sprite.sprite_frames.has_animation(anim_id):
		return
	if anim_sprite.animation == anim_id and anim_sprite.is_playing() and not force:
		return

	var spec: Dictionary = animations_meta.get(anim_id, {})
	var atype := str(spec.get("type", "loop"))
	if atype == "one_shot" and current_anim_type == "loop":
		_return_anim_id = current_anim_id
	elif atype == "transition":
		_is_locked_transition = true
		_transition_target_state = str(spec.get("target_state", "idle"))

	current_anim_id = anim_id
	current_anim_type = atype
	anim_sprite.flip_h = false # Never mirror horizontally per spec!
	anim_sprite.play(anim_id)

func play_state_animation(state_name: String) -> void:
	behavioral_state = state_name
	if state_name == "idle":
		play_named_animation("idle_%s" % facing)
	elif animations_meta.has(state_name):
		play_named_animation(state_name)
	else:
		play_named_animation("idle_south")

func _on_animation_finished() -> void:
	if current_anim_type == "transition":
		_is_locked_transition = false
		current_anim_type = "loop"
		play_state_animation(_transition_target_state)
	elif current_anim_type == "one_shot":
		current_anim_type = "loop"
		play_named_animation(_return_anim_id if _return_anim_id != "" else "idle_%s" % facing, true)
