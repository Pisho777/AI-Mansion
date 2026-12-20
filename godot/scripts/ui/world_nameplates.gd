class_name WorldNameplates
extends Control

const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

## HUD nameplates for everything that carries a name in the world (VIS-UI-01/02):
## the Master, Hermes, Clara, every session bot, the "Lote disponível" signs and the
## portal markers.
##
## Two fixes over the old per-label code in main.gd:
## - Placement uses the rectangle where the 3D image is actually shown. In the native
##   render style the SubViewportContainer is as big as the physical window (it grows to
##   its SubViewport's size), so mapping through it scaled every offset from the screen
##   centre by window/canvas (1.25 at 1600x900, 1.5 at 1080p) and the tags drifted away
##   from the heads the farther they were from the centre.
## - Placement runs after every other _process (process_priority), so it uses the camera
##   of the frame being drawn instead of the one from the previous frame (zoom/follow lag).
##
## Actors opt in by joining the group "nameplate_actors" and implementing
## get_nameplate_info() -> Dictionary with:
##   name (String), state (String, backend status key, optional), state_label (optional),
##   subtitle (optional), accent (Color), kind ("agent" | "player" | "sign"),
##   height (float, metres above the node origin, optional).

const GROUP := "nameplate_actors"
const PORTAL_GROUP := "portal_markers"

## Zoom tiers by orthographic size (metres of world shown vertically).
const FULL_MAX_ORTHO := 9.5 ## name + state (+ subtitle when very close)
const SUBTITLE_MAX_ORTHO := 6.0
const NAME_MAX_ORTHO := 18.0 ## name only
const FADE_END_ORTHO := 22.5 ## fully hidden from here on
const SIGN_FULL_MAX_ORTHO := 13.0
const OVERLAP_GAP := 3.0
const MAX_STACK_STEPS := 6

## Camera rig, SubViewport that renders it and a Callable returning the Rect2 (in this
## control's canvas) where that SubViewport's image is drawn.
var camera_rig: IsometricCameraRig = null
var sub_viewport: SubViewport = null
var display_rect_provider: Callable = Callable()
## Optional Callable(actor: Node3D) -> bool: false hides the plate (agent behind walls).
var visibility_filter: Callable = Callable()

## HUD controls that world plates must not cover (room label, build button, floor HUD).
## A plate whose final rect touches one of them fades to HUD_KEEPOUT_ALPHA instead of
## printing over the HUD text (GAME-EXP-NOIR).
var hud_keepouts: Array[Control] = []
const HUD_KEEPOUT_ALPHA := 0.18

var _plates: Dictionary = {} # Node3D -> Plate
var _last_tier: String = ""
var _last_info_ms: int = -100000
const INFO_INTERVAL_SEC := 0.2
## Bottom strip kept for the controls ribbon (lot signs hide there).
const BOTTOM_HUD_BAND := 48.0
const SEEN_CACHE_MS := 180
var _seen_cache: Dictionary = {} # Node3D -> [seen, msec, position]
var _seen_budget := 2


func _init() -> void:
	name = "WorldNameplates"
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	# After the camera rig, the characters and main.gd: same-frame camera.
	process_priority = 1000


func setup(rig: IsometricCameraRig, viewport: SubViewport, rect_provider: Callable, filter: Callable = Callable()) -> void:
	camera_rig = rig
	sub_viewport = viewport
	display_rect_provider = rect_provider
	visibility_filter = filter


# ------------------------------------------------------------------ projection
func display_rect() -> Rect2:
	if display_rect_provider.is_valid():
		var r: Variant = display_rect_provider.call()
		if r is Rect2 and (r as Rect2).size.x > 0.0:
			return r as Rect2
	return Rect2(Vector2.ZERO, get_viewport_rect().size)


## Screen (HUD canvas) position of a world point, or null when it cannot be drawn.
func project(world_pos: Vector3) -> Variant:
	if camera_rig == null or camera_rig.camera == null or sub_viewport == null:
		return null
	var vs := Vector2(sub_viewport.size)
	if vs.x <= 0.0 or vs.y <= 0.0:
		return null
	var cam := camera_rig.camera
	if cam.is_position_behind(world_pos):
		return null
	var rect := display_rect()
	return rect.position + cam.unproject_position(world_pos) * rect.size / vs


static func zoom_tier(ortho: float) -> String:
	if ortho <= SUBTITLE_MAX_ORTHO:
		return "detail"
	if ortho <= FULL_MAX_ORTHO:
		return "full"
	if ortho < FADE_END_ORTHO:
		return "name"
	return "hidden"


static func zoom_alpha(ortho: float) -> float:
	if ortho <= NAME_MAX_ORTHO:
		return 1.0
	return clampf(1.0 - (ortho - NAME_MAX_ORTHO) / (FADE_END_ORTHO - NAME_MAX_ORTHO), 0.0, 1.0)


# ------------------------------------------------------------------ per frame
func _process(_delta: float) -> void:
	refresh()


## Rebuilds the visible set and places every plate for the current camera.
## Positions follow the camera every frame; texts (which allocate strings) are
## re-read at INFO_INTERVAL_SEC, or at once for a plate that just appeared.
func refresh() -> void:
	var ortho := camera_rig.ortho_size if camera_rig != null else 7.5
	var tier := zoom_tier(ortho)
	var alpha := zoom_alpha(ortho)
	var tier_changed := tier != _last_tier
	_last_tier = tier
	var now := Time.get_ticks_msec()
	var reread_info := tier_changed or now - _last_info_ms >= int(INFO_INTERVAL_SEC * 1000.0)
	if reread_info:
		_last_info_ms = now
	var seen: Dictionary = {}
	var entries: Array = []
	var screen := get_viewport_rect().size
	_seen_budget = 2

	for group in [GROUP, PORTAL_GROUP]:
		for node in get_tree().get_nodes_in_group(group):
			if not (node is Node3D) or seen.has(node):
				continue
			var actor := node as Node3D
			seen[actor] = true
			var plate := _plate_for(actor)
			if plate.info.is_empty() or reread_info or not plate.visible:
				plate.info = _info_for(actor)
			var info := plate.info
			var kind := str(info.get("kind", "agent"))
			var is_static := kind == "sign" or kind == "marker"
			var a := 1.0 if is_static else alpha
			var shown := a > 0.01 and (is_static or tier != "hidden") and _actor_drawable(actor, kind)
			var pos: Variant = null
			if shown:
				pos = project(actor.global_position + Vector3(0.0, float(info.get("height", 1.7)), 0.0))
				if pos == null:
					shown = false
				else:
					var p := pos as Vector2
					if p.x < -200.0 or p.y < -120.0 or p.x > screen.x + 200.0 or p.y > screen.y + 200.0:
						shown = false
			if not shown:
				if plate.visible:
					plate.visible = false
				continue
			var t := tier
			if kind == "sign":
				t = "full" if ortho <= SIGN_FULL_MAX_ORTHO else "name"
			elif kind == "marker":
				t = "name"
			plate.apply(info, t)
			if not is_equal_approx(plate.modulate.a, a):
				plate.modulate.a = a
			if not plate.visible:
				plate.visible = true
			var sz := plate.plate_size()
			var anchor := pos as Vector2
			entries.append({
				"plate": plate,
				"rect": Rect2(anchor - Vector2(sz.x * 0.5, sz.y + 4.0), sz),
				"priority": int(info.get("priority", 1 if kind == "sign" else 0)),
				"anchor_y": anchor.y,
			})

	# Forget actors that left the tree.
	if _plates.size() != seen.size():
		for key in _plates.keys():
			if not seen.has(key):
				var pl := _plates[key] as Control
				if is_instance_valid(pl):
					pl.queue_free()
				_plates.erase(key)
				_seen_cache.erase(key)

	_resolve_overlaps(entries)
	var keepouts := _keepout_rects()
	for e in entries:
		var pl := e["plate"] as Control
		var r := e["rect"] as Rect2
		# Keep plates on screen: a head near the top edge still shows its name.
		var np := Vector2(clampf(r.position.x, 4.0, maxf(4.0, screen.x - r.size.x - 4.0)), maxf(r.position.y, 4.0)).round()
		# Lot signs give way to the controls ribbon at the bottom of the HUD.
		if int(e["priority"]) > 0 and np.y + r.size.y > screen.y - BOTTOM_HUD_BAND:
			pl.visible = false
			continue
		if pl.position != np:
			pl.position = np
		if not keepouts.is_empty():
			var under_hud := false
			var pr := Rect2(np, r.size)
			for k in keepouts:
				if pr.intersects(k):
					under_hud = true
					break
			if under_hud:
				pl.modulate.a = minf(pl.modulate.a, HUD_KEEPOUT_ALPHA)


func _keepout_rects() -> Array[Rect2]:
	var out: Array[Rect2] = []
	var inv := get_global_transform().affine_inverse()
	for c in hud_keepouts:
		if not is_instance_valid(c) or not c.is_visible_in_tree():
			continue
		var g := c.get_global_rect()
		out.append(Rect2(inv * g.position, g.size).grow(2.0))
	return out


## Agents before signs; lower on screen (nearer the camera) first. Later plates that
## collide with placed ones climb above them, so two agents side by side never print
## their names on top of each other.
func _resolve_overlaps(entries: Array) -> void:
	entries.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if int(a["priority"]) != int(b["priority"]):
			return int(a["priority"]) < int(b["priority"])
		return float(a["anchor_y"]) > float(b["anchor_y"])
	)
	var placed: Array[Rect2] = []
	for e in entries:
		var r := e["rect"] as Rect2
		for _step in MAX_STACK_STEPS:
			var hit := false
			for other in placed:
				if r.grow(OVERLAP_GAP * 0.5).intersects(other.grow(OVERLAP_GAP * 0.5)):
					r.position.y = other.position.y - r.size.y - OVERLAP_GAP
					hit = true
			if not hit:
				break
		e["rect"] = r
		placed.append(r)


func _actor_drawable(actor: Node3D, kind: String) -> bool:
	if not actor.is_visible_in_tree():
		return false
	if kind == "sign" or kind == "marker":
		return true
	if "is_level_visible" in actor and not bool(actor.get("is_level_visible")):
		return false
	if visibility_filter.is_valid():
		# Line of sight through the house costs ~0.2 ms per agent (SmartWallSystem
		# raycasts), so each answer is kept for SEEN_CACHE_MS; at most two are
		# recomputed per frame, which spreads the work when many agents are on screen.
		# An actor that moved more than half a metre (teleport, fast walk) is re-checked.
		var now := Time.get_ticks_msec()
		var cached: Variant = _seen_cache.get(actor, null)
		if cached != null and (cached[2] as Vector3).distance_squared_to(actor.global_position) < 0.25 \
				and (now - int(cached[1]) < SEEN_CACHE_MS or _seen_budget <= 0):
			return bool(cached[0])
		_seen_budget -= 1
		var seen := bool(visibility_filter.call(actor))
		_seen_cache[actor] = [seen, now, actor.global_position]
		return seen
	return true


func _info_for(actor: Node3D) -> Dictionary:
	if actor.has_method("get_nameplate_info"):
		var d: Variant = actor.call("get_nameplate_info")
		if d is Dictionary:
			var info := d as Dictionary
			if not info.has("height"):
				info["height"] = _default_height(actor)
			return info
	# Portal markers only carry a text in their metadata.
	return {"name": str(actor.get_meta("label_text", "")), "kind": "marker", "accent": MansionUIStyle.GOLD, "height": 0.0}


func _default_height(actor: Node3D) -> float:
	if actor.has_method("visual_top_height"):
		return float(actor.call("visual_top_height")) + 0.05
	return 1.7


func _plate_for(actor: Node3D) -> Plate:
	if _plates.has(actor) and is_instance_valid(_plates[actor]):
		return _plates[actor] as Plate
	var p := Plate.new()
	add_child(p)
	_plates[actor] = p
	return p


func get_plate(actor: Node3D) -> Control:
	return _plates.get(actor, null) as Control


func get_current_tier() -> String:
	return _last_tier


# ==================================================================== plate widget
## One nameplate: status dot, name and (by zoom) the state and a subtitle.
class Plate:
	extends PanelContainer

	var _dot: StatusDot
	var _name: Label
	var _state: Label
	var _sub: Label
	var _key: String = ""
	## Frames left to re-measure: containers settle their minimum size a frame late.
	var _size_dirty := 3
	## Last nameplate info read from the actor (refreshed by WorldNameplates).
	var info: Dictionary = {}
	## PERF-001: the info dictionary is replaced (never edited) when re-read, so the
	## same dictionary and tier as last time means nothing to rebuild; skips formatting
	## a 7-field key string for every plate on every frame.
	var _applied_info: Dictionary = {}
	var _applied_tier: String = ""

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		var row := HBoxContainer.new()
		row.add_theme_constant_override("separation", 6)
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		add_child(row)
		_dot = StatusDot.new()
		row.add_child(_dot)
		var col := VBoxContainer.new()
		col.add_theme_constant_override("separation", -3)
		col.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(col)
		_name = _make_label(14, MansionNoirTheme.COLOR_TEXT_PRIMARY)
		_state = _make_label(11, MansionNoirTheme.COLOR_TEXT_SECONDARY)
		_sub = _make_label(10, MansionNoirTheme.COLOR_TEXT_MUTED)
		col.add_child(_name)
		col.add_child(_state)
		col.add_child(_sub)

	func _make_label(size: int, color: Color) -> Label:
		var l := Label.new()
		l.mouse_filter = Control.MOUSE_FILTER_IGNORE
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
		l.add_theme_font_size_override("font_size", size)
		l.add_theme_color_override("font_color", color)
		l.add_theme_color_override("font_outline_color", Color(0.05, 0.03, 0.10, 0.9))
		l.add_theme_constant_override("outline_size", 3)
		return l

	func apply(info: Dictionary, tier: String) -> void:
		if is_same(info, _applied_info) and tier == _applied_tier and not info.is_empty():
			return
		_applied_info = info
		_applied_tier = tier
		var kind := str(info.get("kind", "agent"))
		var accent: Color = info.get("accent", MansionUIStyle.GOLD)
		var state := str(info.get("state", ""))
		var state_label := str(info.get("state_label", AgentStatusText.label(state) if state != "" else ""))
		var sub := str(info.get("subtitle", ""))
		var title := str(info.get("name", ""))
		var key := "%s|%s|%s|%s|%s|%s|%s" % [kind, title, state, state_label, sub, tier, accent]
		if key == _key:
			return
		_key = key
		_size_dirty = 3
		if kind == "sign":
			add_theme_stylebox_override("panel", MansionUIStyle.sign_plate())
			_dot.visible = false
			if tier == "full":
				_state.text = "LOTE DISPONÍVEL"
				_state.visible = true
				_name.text = title
			else:
				_state.visible = false
				_name.text = "Lote disponível"
			_style_sign_labels()
			_sub.visible = false
			return
		add_theme_stylebox_override("panel", MansionUIStyle.nameplate(accent))
		_name.add_theme_color_override("font_color", accent.lerp(Color.WHITE, 0.55))
		_name.text = title
		_dot.visible = state != ""
		_dot.color = AgentStatusText.color(state)
		_dot.pulse = state in ["thinking", "working", "researching", "waiting_approval", "waiting_response"]
		_state.text = state_label
		_state.visible = state_label != "" and tier in ["detail", "full"]
		_sub.text = sub
		_sub.visible = sub != "" and tier == "detail"
		_state.add_theme_color_override("font_color", AgentStatusText.color(state).lerp(Color.WHITE, 0.45))

	func _style_sign_labels() -> void:
		_name.add_theme_color_override("font_color", MansionUIStyle.INK)
		_name.add_theme_constant_override("outline_size", 0)
		_state.add_theme_color_override("font_color", MansionUIStyle.GOLD_DEEP)
		_state.add_theme_constant_override("outline_size", 0)
		_state.add_theme_font_size_override("font_size", 10)

	## Minimum size, measured only after the content changed (layout is not free).
	func plate_size() -> Vector2:
		if _size_dirty > 0:
			_size_dirty -= 1
			var sz := get_combined_minimum_size()
			if size != sz:
				size = sz
		return size

	func get_name_text() -> String:
		return _name.text

	func get_state_text() -> String:
		return _state.text if _state.visible else ""


## Small round status light; pulses softly while the agent is busy.
class StatusDot:
	extends Control

	var color := Color.WHITE:
		set(v):
			if v != color:
				color = v
				queue_redraw()
	var pulse := false
	var _t := 0.0

	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		custom_minimum_size = Vector2(9, 9)
		size_flags_vertical = Control.SIZE_SHRINK_CENTER

	func _process(delta: float) -> void:
		if pulse and is_visible_in_tree():
			_t += delta
			queue_redraw()

	func _draw() -> void:
		var c := size * 0.5
		var glow := 0.5 + 0.5 * sin(_t * 4.0) if pulse else 0.0
		draw_circle(c, 6.0, Color(color.r, color.g, color.b, 0.18 + 0.22 * glow))
		draw_circle(c, 3.6, color)
		draw_circle(c + Vector2(-1.0, -1.0), 1.2, Color(1, 1, 1, 0.55))
