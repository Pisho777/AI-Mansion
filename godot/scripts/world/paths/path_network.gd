class_name PathNetwork
extends RefCounted

## Paths and paved areas of the land (PATH-PROC-01), as data and as a map for the ground
## shader. There is no mesh for a path: the ground itself changes material, so a path can
## not float, break into pieces or leave a gap between two segments.
##
## Data: `styles` (name -> PathStyle) and `paths` (id -> Dictionary):
##   {"kind": "path", "points": [[x, z], ...], "width": 3.0, "widths": [1, 1.4, ...],
##    "closed": false, "style": "flagstone", "seed": 1, "wobble": 0.12}
##   {"kind": "area", "points": [[x, z]], "radius": 4.0, ...}      a round plaza
##   {"kind": "area", "points": [[x, z], ...], "radius": 0.8, ...} a polygon, round corners
##
## Map: for every texel, how far inside the paving the point is, in metres (negative on the
## grass), for hard and for soft materials, and the style of each. A distance stays sharp at
## 25 cm per texel, joins paths with round corners and serves the game too: where grass and
## trees may grow, where a railing must open, which floor a foot is on.
##
## The map is only computed when something changes, and only for the tiles it touches.

signal changed(rect: Rect2)

const VERSION := 1
const DEFAULT_SAVE_PATH := "user://world_paths.json"
const TEXELS := 4 # per metre
const TILE := 32 # texels
const REACH := 2.4 # metres of grass around a path that still know their distance
const FAR := -9.0
const JOIN := 0.9 # metres of rounding where two paths meet
const HARD := 0
const SOFT := 1

var bounds: Rect2
var styles: Dictionary = {}
var paths: Dictionary = {}
var last_baked_tiles := 0

var _lines: Dictionary = {} # id -> Array of [a, b, half a, half b]
var _boxes: Dictionary = {} # id -> Rect2
var _size: Vector2i # texels
var _data := PackedFloat32Array() # RGBA: hard, soft, hard style, soft style
var _image: Image
var _texture: ImageTexture
var _noise := FastNoiseLite.new()
var _dirty: Array[Rect2] = []


func _init(area: Rect2 = Rect2(-32, -32, 64, 64)) -> void:
	_noise.noise_type = FastNoiseLite.TYPE_SIMPLEX_SMOOTH
	_noise.fractal_octaves = 2
	for id: String in PathStyle.PRESETS:
		styles[id] = PathStyle.preset(id)
	_allocate(area)


func _allocate(area: Rect2) -> void:
	var step := float(TILE) / TEXELS
	var from := (area.position / step).floor() * step
	bounds = Rect2(from, ((area.end - from) / step).ceil() * step)
	_size = Vector2i(bounds.size * TEXELS)
	_data.resize(_size.x * _size.y * 4)
	for i in range(0, _data.size(), 4):
		_data[i] = FAR
		_data[i + 1] = FAR
	_image = null
	_texture = null


# --- Editing ---------------------------------------------------------------------------------

## Adds or replaces a path. Returns what undoes it: call `put` with the result.
func put(id: String, path: Dictionary) -> Dictionary:
	var before: Dictionary = paths.get(id, {})
	if paths.has(id):
		_dirty.append(_boxes[id])
	if path.is_empty():
		paths.erase(id)
		_lines.erase(id)
		_boxes.erase(id)
		return before
	var p := {"kind": "path", "width": 3.0, "widths": [], "closed": false, "style": "flagstone", "seed": 1, "wobble": 0.12, "radius": 0.0}
	p.merge(path.duplicate(true), true)
	p["points"] = (p["points"] as Array).map(func(q: Variant) -> Array: return [q.x, q.y] if q is Vector2 else [float(q[0]), float(q[1])])
	paths[id] = p
	_trace(id)
	_dirty.append(_boxes[id])
	return before


func remove(id: String) -> Dictionary:
	return put(id, {})


func set_style(id: String, style: Dictionary) -> void:
	var old_slot := str((styles.get(id, {}) as Dictionary).get("slot", ""))
	styles[id] = PathStyle.normalized(style)
	# Colours and edges live in the shader; only a change of slot moves the map.
	if old_slot != str(styles[id]["slot"]):
		for k: String in paths:
			if paths[k]["style"] == id:
				_dirty.append(_boxes[k])


# --- Geometry --------------------------------------------------------------------------------

static func spline(points: Array, closed: bool = false, step: float = 0.5) -> PackedVector2Array:
	var out := PackedVector2Array()
	var p: Array = points.map(func(q: Variant) -> Vector2: return q if q is Vector2 else Vector2(q[0], q[1]))
	var n := p.size()
	if n < 2:
		return PackedVector2Array(p)
	for i in (n if closed else n - 1):
		var a: Vector2 = p[posmod(i - 1, n)] if closed else p[maxi(i - 1, 0)]
		var b: Vector2 = p[i]
		var c: Vector2 = p[(i + 1) % n]
		var d: Vector2 = p[(i + 2) % n] if closed else p[mini(i + 2, n - 1)]
		var k := maxi(1, int(ceil(b.distance_to(c) / step)))
		for j in k:
			out.append(b.cubic_interpolate(c, a, d, float(j) / k))
	out.append(p[0] if closed else p[n - 1])
	return out


## Centre line of a path in steps of about half a metre.
func line(id: String, step: float = 0.5) -> PackedVector2Array:
	return spline(paths[id]["points"], bool(paths[id]["closed"]), step)


func _trace(id: String) -> void:
	var p: Dictionary = paths[id]
	var out: Array = []
	var pts: Array = p["points"]
	var round_r := float(p["radius"])
	if p["kind"] == "area":
		if pts.size() == 1:
			var c := Vector2(pts[0][0], pts[0][1])
			out.append([c, c, round_r, round_r])
	else:
		# The curve decides how many pieces it needs: long ones where it is straight.
		var fine := spline(pts, bool(p["closed"]), 0.25)
		var widths: Array = p["widths"]
		var total := 0.0
		for i in fine.size() - 1:
			total += fine[i].distance_to(fine[i + 1])
		var half := func(s: float) -> float:
			var w := float(p["width"]) * 0.5
			if not widths.is_empty():
				var f := clampf(s / maxf(total, 0.01), 0.0, 1.0) * (widths.size() - 1)
				var i := mini(int(f), widths.size() - 1)
				w *= lerpf(float(widths[i]), float(widths[mini(i + 1, widths.size() - 1)]), smoothstep(0.0, 1.0, f - i))
			var around := s / maxf(total, 0.01) * TAU
			# A closed path must come back to the width it left with.
			var q := Vector2(cos(around), sin(around)) * total / TAU if p["closed"] else Vector2(s, 0.0)
			_noise.seed = int(p["seed"])
			return w * (1.0 + float(p["wobble"]) * _noise.get_noise_2d(q.x * 14.0, q.y * 14.0))
		var run := 0.0
		var last := 0
		var last_run := 0.0
		for i in range(1, fine.size()):
			run += fine[i].distance_to(fine[i - 1])
			var turn := 0.0
			if i < fine.size() - 1:
				turn = absf((fine[i] - fine[last]).angle_to(fine[i + 1] - fine[i]))
			if turn > 0.09 or run - last_run > 1.2 or i == fine.size() - 1:
				out.append([fine[last], fine[i], half.call(last_run), half.call(run)])
				last = i
				last_run = run
	_lines[id] = out
	var box := Rect2(Vector2(pts[0][0], pts[0][1]), Vector2.ZERO)
	for q: Array in pts:
		box = box.expand(Vector2(q[0], q[1]))
	var most := round_r
	for s: Array in out:
		box = box.expand(s[0]).expand(s[1])
		most = maxf(most, maxf(s[2], s[3]))
	_boxes[id] = box.grow(most + REACH + 0.5)


## Metres inside one path (negative = outside), before the rounding of the junctions.
func _inside(p: Vector2, id: String, pieces: Array) -> float:
	var d: Dictionary = paths[id]
	if d["kind"] == "area" and (d["points"] as Array).size() > 2:
		var pts: Array = d["points"]
		var near := INF
		var odd := false
		var n := pts.size()
		for i in n:
			var a := Vector2(pts[i][0], pts[i][1])
			var b := Vector2(pts[(i + 1) % n][0], pts[(i + 1) % n][1])
			near = minf(near, p.distance_squared_to(Geometry2D.get_closest_point_to_segment(p, a, b)))
			if (a.y > p.y) != (b.y > p.y) and p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x:
				odd = not odd
		return (sqrt(near) if odd else -sqrt(near)) + float(d["radius"])
	var best := FAR
	for s: Array in pieces:
		var a: Vector2 = s[0]
		var ab: Vector2 = s[1] - a
		var l := ab.length_squared()
		var t := clampf((p - a).dot(ab) / l, 0.0, 1.0) if l > 0.000001 else 0.0
		var v := lerpf(s[2], s[3], t) - p.distance_to(a + ab * t)
		if v > best:
			best = v
	return best


## Metres from `p` to the nearest path (0 or less = on it), leaving out some of them.
func clearance(p: Vector2, except: Array = []) -> float:
	var out := 99.0
	for id: String in paths:
		if not except.has(id) and _boxes[id].has_point(p):
			out = minf(out, -_inside(p, id, _lines[id]))
	return out


# --- Map -------------------------------------------------------------------------------------

## Brings the map up to date. Does nothing when nothing changed.
func update() -> void:
	if _dirty.is_empty():
		return
	var step := float(TILE) / TEXELS
	var tiles := {}
	var whole := _dirty[0]
	for r in _dirty:
		whole = whole.merge(r)
		var a := Vector2i(((r.position - bounds.position) / step).floor())
		var b := Vector2i(((r.end - bounds.position) / step).floor())
		for z in range(maxi(a.y, 0), mini(b.y, _size.y / TILE - 1) + 1):
			for x in range(maxi(a.x, 0), mini(b.x, _size.x / TILE - 1) + 1):
				tiles[Vector2i(x, z)] = true
	_dirty.clear()
	var order := styles.keys()
	var jobs: Array = []
	for t: Vector2i in tiles:
		var area := Rect2(bounds.position + Vector2(t) * step, Vector2(step, step))
		var here: Array = []
		for id: String in paths:
			if not _boxes[id].intersects(area):
				continue
			var pieces: Array = []
			for s: Array in _lines[id]:
				if Rect2(s[0], Vector2.ZERO).expand(s[1]).grow(maxf(s[2], s[3]) + REACH).intersects(area):
					pieces.append(s)
			if pieces.is_empty() and not (paths[id]["kind"] == "area" and (paths[id]["points"] as Array).size() > 2):
				continue
			var style := str(paths[id]["style"])
			if not styles.has(style):
				style = "flagstone"
			here.append([id, pieces, SOFT if styles[style]["slot"] == "soft" else HARD, order.find(style)])
		jobs.append([t, here])
	var results: Array = []
	results.resize(jobs.size())
	var work := func(i: int) -> void: results[i] = _bake_tile(jobs[i][0], jobs[i][1])
	if jobs.size() < 3:
		for i in jobs.size():
			work.call(i)
	else:
		WorkerThreadPool.wait_for_group_task_completion(WorkerThreadPool.add_group_task(work, jobs.size(), -1, true, "paths"))
	if _image == null:
		_image = Image.create_from_data(_size.x, _size.y, false, Image.FORMAT_RGBAF, _data.to_byte_array())
		_image.convert(Image.FORMAT_RGBAH)
	for i in jobs.size():
		var t: Vector2i = jobs[i][0]
		var part: PackedFloat32Array = results[i]
		for row in TILE:
			var to := ((t.y * TILE + row) * _size.x + t.x * TILE) * 4
			var from := row * TILE * 4
			for k in TILE * 4:
				_data[to + k] = part[from + k]
		var img := Image.create_from_data(TILE, TILE, false, Image.FORMAT_RGBAF, part.to_byte_array())
		img.convert(Image.FORMAT_RGBAH)
		_image.blit_rect(img, Rect2i(0, 0, TILE, TILE), t * TILE)
	last_baked_tiles = jobs.size()
	if _texture != null:
		_texture.update(_image)
	changed.emit(whole)


func _bake_tile(t: Vector2i, here: Array) -> PackedFloat32Array:
	var out := PackedFloat32Array()
	out.resize(TILE * TILE * 4)
	var i := 0
	for z in TILE:
		for x in TILE:
			var p := bounds.position + (Vector2(t * TILE) + Vector2(x + 0.5, z + 0.5)) / TEXELS
			var sum := [0.0, 0.0]
			var best := [FAR, FAR]
			var who := [0, 0]
			for h: Array in here:
				var d := maxf(_inside(p, h[0], h[1]), FAR)
				if d <= -REACH - 1.0:
					continue
				var slot: int = h[2]
				# Smooth union: paths flow into each other with a rounded corner.
				var b: float = best[slot]
				var k := maxf(JOIN - absf(b - d), 0.0) / JOIN if b > FAR else 0.0
				if d > b:
					who[slot] = h[3]
				best[slot] = maxf(b, d) + k * k * JOIN * 0.25
			out[i] = best[0]
			out[i + 1] = best[1]
			out[i + 2] = who[0]
			out[i + 3] = who[1]
			i += 4
	return out


## Metres inside the paving at a point, as the shader sees it (both materials).
func inside(p: Vector2) -> float:
	var f := (p - bounds.position) * TEXELS - Vector2(0.5, 0.5)
	var x := int(floor(f.x))
	var z := int(floor(f.y))
	if x < 0 or z < 0 or x >= _size.x - 1 or z >= _size.y - 1:
		return FAR
	var q := (z * _size.x + x) * 4
	var w := _size.x * 4
	var u := f.x - x
	var v := f.y - z
	var a := lerpf(lerpf(_data[q], _data[q + 4], u), lerpf(_data[q + w], _data[q + w + 4], u), v)
	var b := lerpf(lerpf(_data[q + 1], _data[q + 5], u), lerpf(_data[q + w + 1], _data[q + w + 5], u), v)
	return maxf(a, b)


## Name of the style under a point, "" on the grass.
func style_at(p: Vector2) -> String:
	var c := Vector2i(((p - bounds.position) * TEXELS).floor())
	if c.x < 0 or c.y < 0 or c.x >= _size.x or c.y >= _size.y:
		return ""
	var q := (c.y * _size.x + c.x) * 4
	if _data[q] > 0.0:
		return styles.keys()[int(_data[q + 2])]
	return styles.keys()[int(_data[q + 3])] if _data[q + 1] > 0.0 else ""


## Gives the map to a ground material that includes terrain_paths.gdshaderinc.
func apply_to(mat: ShaderMaterial) -> void:
	update()
	if _image == null:
		_image = Image.create_from_data(_size.x, _size.y, false, Image.FORMAT_RGBAF, _data.to_byte_array())
		_image.convert(Image.FORMAT_RGBAH)
	if _texture == null:
		_texture = ImageTexture.create_from_image(_image)
	mat.set_shader_parameter("path_map", _texture)
	mat.set_shader_parameter("path_map_ids", _texture)
	mat.set_shader_parameter("path_map_rect", Vector4(bounds.position.x, bounds.position.y, bounds.size.x, bounds.size.y))
	mat.set_shader_parameter("path_shape", PathStyle.texture_arrays()[0])
	mat.set_shader_parameter("path_relief", PathStyle.texture_arrays()[1])
	mat.set_shader_parameter("path_styles", PathStyle.pack(styles.values()))


# --- Persistence -----------------------------------------------------------------------------

func to_dict() -> Dictionary:
	return {
		"version": VERSION,
		"bounds": [bounds.position.x, bounds.position.y, bounds.size.x, bounds.size.y],
		"styles": styles.duplicate(true),
		"paths": paths.duplicate(true),
	}


static func from_dict(d: Dictionary) -> PathNetwork:
	var b: Variant = d.get("bounds")
	if int(d.get("version", 0)) != VERSION or not (b is Array) or (b as Array).size() != 4 or not (d.get("paths") is Dictionary):
		return null
	var net := PathNetwork.new(Rect2(b[0], b[1], b[2], b[3]))
	net.styles.clear()
	for id: String in d.get("styles", {}):
		net.styles[id] = PathStyle.normalized(d["styles"][id])
	if not net.styles.has("flagstone"):
		net.styles["flagstone"] = PathStyle.preset("flagstone")
	for id: String in d["paths"]:
		var p: Variant = d["paths"][id]
		if p is Dictionary and p.get("points") is Array and not (p["points"] as Array).is_empty():
			net.put(id, p)
	return net


func save(path: String = DEFAULT_SAVE_PATH) -> bool:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(path.get_base_dir()))
	# Written beside the old file first, so a crash never leaves half a map.
	var tmp := path + ".new"
	var f := FileAccess.open(tmp, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(JSON.stringify(to_dict(), "\t", false, true))
	f.close()
	return DirAccess.rename_absolute(ProjectSettings.globalize_path(tmp), ProjectSettings.globalize_path(path)) == OK


static func load_from(path: String = DEFAULT_SAVE_PATH) -> PathNetwork:
	if not FileAccess.file_exists(path):
		return null
	var d: Variant = JSON.parse_string(FileAccess.get_file_as_string(path))
	return from_dict(d) if d is Dictionary else null
