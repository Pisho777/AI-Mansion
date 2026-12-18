class_name PoolShape
extends RefCounted

## Data and geometry rules of a constructible pool (ENV-POOL).
##
## A pool is drawn like a Sims pool: on the Builder grid (0.5 m cells), as the union of
## rectangles the user drags. Everything else is derived from that cell set:
## floor, inner walls (one face per outline edge), coping, stairs, sun ledges, water
## surface, guard colliders and the hole in the ground. Change the cells, the depth or
## a stair and the whole structure is rebuilt from the same data, so walls, floor and
## water can never disagree or overlap.
##
## Pool dictionary (persisted in the Builder layout, key "pools"):
##   id            "pool_1"
##   floor         0 (pools are ground-storey only)
##   rects         [[x, z, w, d], ...] world XZ, multiples of CELL
##   rim_y         top of the surrounding ground / deck (m)
##   depth         rim to floor (m)
##   water_drop    rim to water surface (m)
##   stairs        [{"x": .., "z": .., "side": "south"|"north"|"east"|"west", "width": ..}]
##                 (x, z) is the middle of the stair against the wall on `side`; steps
##                 descend away from that wall, into the pool.
##   ledges        [{"rect": [x, z, w, d], "depth": ..}] shallow sun shelves ("prainha")
##   infinity_edge "" or a side: that outer edge becomes a weir with a catch trough
##   deck          {} or {"rect": [x, z, w, d], "top": ..} paved deck carved around the pool
##   lights        true: underwater lights at night

const CELL := 0.5
const MIN_DEPTH := 0.6
const MAX_DEPTH := 3.0
const DEFAULT_DEPTH := 1.4
const DEFAULT_WATER_DROP := 0.12
const STEP_RISE := 0.24
const STEP_RUN := 0.34
const COPING_WIDTH := 0.32
const WEIR_LIP := 0.14
const TROUGH_WIDTH := 0.46
const SIDES := {
	"north": Vector2i(0, -1),
	"south": Vector2i(0, 1),
	"west": Vector2i(-1, 0),
	"east": Vector2i(1, 0),
}


static func normalized(data: Dictionary) -> Dictionary:
	var d := data.duplicate(true)
	d["id"] = str(d.get("id", ""))
	d["floor"] = 0
	var rects: Array = []
	for r in d.get("rects", []):
		var rr := to_rect(r)
		if rr.size.x >= CELL - 0.001 and rr.size.y >= CELL - 0.001:
			rects.append([rr.position.x, rr.position.y, rr.size.x, rr.size.y])
	d["rects"] = rects
	d["rim_y"] = float(d.get("rim_y", 0.0))
	d["depth"] = clampf(float(d.get("depth", DEFAULT_DEPTH)), MIN_DEPTH, MAX_DEPTH)
	d["water_drop"] = clampf(float(d.get("water_drop", DEFAULT_WATER_DROP)), 0.04, 0.4)
	if not (d.get("stairs") is Array):
		d["stairs"] = []
	if not (d.get("ledges") is Array):
		d["ledges"] = []
	d["infinity_edge"] = str(d.get("infinity_edge", ""))
	if not (d.get("deck") is Dictionary):
		d["deck"] = {}
	d["lights"] = bool(d.get("lights", true))
	return d


## Accepts [x, z, w, d], {"x","z","w","d"} or a Rect2 and snaps it to the cell grid.
static func to_rect(v: Variant) -> Rect2:
	var r := Rect2()
	if v is Rect2:
		r = v
	elif v is Array and (v as Array).size() >= 4:
		var a := v as Array
		r = Rect2(float(a[0]), float(a[1]), float(a[2]), float(a[3]))
	elif v is Dictionary:
		var dd := v as Dictionary
		r = Rect2(float(dd.get("x", 0.0)), float(dd.get("z", 0.0)), float(dd.get("w", 0.0)), float(dd.get("d", 0.0)))
	r = r.abs()
	var x0 := snappedf(r.position.x, CELL)
	var z0 := snappedf(r.position.y, CELL)
	var x1 := snappedf(r.end.x, CELL)
	var z1 := snappedf(r.end.y, CELL)
	return Rect2(x0, z0, maxf(0.0, x1 - x0), maxf(0.0, z1 - z0))


static func cell_of(x: float, z: float) -> Vector2i:
	return Vector2i(int(floor(x / CELL + 0.0001)), int(floor(z / CELL + 0.0001)))


static func cell_rect(c: Vector2i) -> Rect2:
	return Rect2(float(c.x) * CELL, float(c.y) * CELL, CELL, CELL)


static func cells_in_rect(r: Rect2) -> Array[Vector2i]:
	var out: Array[Vector2i] = []
	var rr := to_rect(r)
	var c0 := cell_of(rr.position.x + 0.001, rr.position.y + 0.001)
	var nx := int(round(rr.size.x / CELL))
	var nz := int(round(rr.size.y / CELL))
	for iz in range(nz):
		for ix in range(nx):
			out.append(c0 + Vector2i(ix, iz))
	return out


## Cell set (Vector2i -> true) of the union of the pool rectangles.
static func cells_of(data: Dictionary) -> Dictionary:
	var cells := {}
	for r in data.get("rects", []):
		for c in cells_in_rect(to_rect(r)):
			cells[c] = true
	return cells


## Rebuilds a minimal rect list (greedy) from a cell set: what gets persisted.
static func rects_from_cells(cells: Dictionary) -> Array:
	var out: Array = []
	for gr in greedy_rects(cells):
		out.append([float(gr.position.x) * CELL, float(gr.position.y) * CELL, float(gr.size.x) * CELL, float(gr.size.y) * CELL])
	return out


## Greedy meshing of a cell set into few axis-aligned rectangles (cell units).
static func greedy_rects(cells: Dictionary) -> Array[Rect2i]:
	var out: Array[Rect2i] = []
	if cells.is_empty():
		return out
	var used := {}
	var keys: Array = cells.keys()
	keys.sort_custom(func(a: Vector2i, b: Vector2i) -> bool: return a.y < b.y or (a.y == b.y and a.x < b.x))
	for k in keys:
		var c := k as Vector2i
		if used.has(c):
			continue
		var w := 1
		while cells.has(c + Vector2i(w, 0)) and not used.has(c + Vector2i(w, 0)):
			w += 1
		var h := 1
		var grow := true
		while grow:
			for ix in range(w):
				var n := c + Vector2i(ix, h)
				if not cells.has(n) or used.has(n):
					grow = false
					break
			if grow:
				h += 1
		for iz in range(h):
			for ix in range(w):
				used[c + Vector2i(ix, iz)] = true
		out.append(Rect2i(c, Vector2i(w, h)))
	return out


static func bounds_of(cells: Dictionary) -> Rect2:
	var first := true
	var b := Rect2()
	for k in cells.keys():
		var r := cell_rect(k as Vector2i)
		b = r if first else b.merge(r)
		first = false
	return b


## Outline of the cell set as merged runs. Each run: {"a": Vector2, "b": Vector2,
## "out": Vector2i (outward normal), "side": "north"|...}. a -> b goes along the edge.
static func outline_runs(cells: Dictionary) -> Array[Dictionary]:
	var runs: Array[Dictionary] = []
	for side in SIDES.keys():
		var n: Vector2i = SIDES[side]
		# Group boundary cell edges by the line they lie on.
		var lines := {}
		for k in cells.keys():
			var c := k as Vector2i
			if cells.has(c + n):
				continue
			var line_key: int
			var along: int
			if n.x == 0:
				line_key = c.y + (1 if n.y > 0 else 0)
				along = c.x
			else:
				line_key = c.x + (1 if n.x > 0 else 0)
				along = c.y
			if not lines.has(line_key):
				lines[line_key] = []
			(lines[line_key] as Array).append(along)
		for lk in lines.keys():
			var arr: Array = lines[lk]
			arr.sort()
			var start: int = arr[0]
			var prev: int = arr[0]
			for i in range(1, arr.size() + 1):
				var cur: int = arr[i] if i < arr.size() else 0x7fffffff
				if i < arr.size() and cur == prev + 1:
					prev = cur
					continue
				var line := float(lk) * CELL
				var a: Vector2
				var b: Vector2
				if n.x == 0:
					a = Vector2(float(start) * CELL, line)
					b = Vector2(float(prev + 1) * CELL, line)
				else:
					a = Vector2(line, float(start) * CELL)
					b = Vector2(line, float(prev + 1) * CELL)
				runs.append({"a": a, "b": b, "out": n, "side": side})
				if i < arr.size():
					start = cur
					prev = cur
	return runs


## True when an end of a run is a convex corner of the outline (the coping must turn
## around it); false at a concave (inner) corner.
static func is_convex_end(cells: Dictionary, run: Dictionary, at_b: bool) -> bool:
	var n: Vector2i = run["out"]
	var a: Vector2 = run["a"]
	var b: Vector2 = run["b"]
	var e: Vector2 = b if at_b else a
	var t: Vector2 = (b - a).normalized() * (1.0 if at_b else -1.0)
	var outer := e + t * (CELL * 0.5) + Vector2(n) * (CELL * 0.5)
	var inner := e + t * (CELL * 0.5) - Vector2(n) * (CELL * 0.5)
	return not cells.has(cell_of(outer.x, outer.y)) and not cells.has(cell_of(inner.x, inner.y))


## Validation shared by the Builder tool and import. Returns {"ok": bool, "reason": String}.
static func validate(data: Dictionary, blockers: Array = []) -> Dictionary:
	var cells := cells_of(data)
	if cells.is_empty():
		return {"ok": false, "reason": "A piscina precisa de pelo menos uma célula de 0,5 m."}
	if cells.size() < 8:
		return {"ok": false, "reason": "Piscina pequena demais (mínimo 2 m²)."}
	# No two cells may touch only by a corner: walls and coping would cross.
	for k in cells.keys():
		var c := k as Vector2i
		for dg in [Vector2i(1, 1), Vector2i(1, -1)]:
			var d := dg as Vector2i
			if cells.has(c + d) and not cells.has(c + Vector2i(d.x, 0)) and not cells.has(c + Vector2i(0, d.y)):
				return {"ok": false, "reason": "Células ligadas só pela quina: alargue a ligação."}
	var b := bounds_of(cells).grow(COPING_WIDTH)
	for r in blockers:
		var br := r as Rect2
		if not br.intersects(b):
			continue
		for k in cells.keys():
			if cell_rect(k as Vector2i).grow(COPING_WIDTH * 0.5).intersects(br):
				return {"ok": false, "reason": "A piscina invade uma construção."}
	for s in data.get("stairs", []):
		var sv := stair_cells(data, s as Dictionary, cells)
		if not bool(sv["ok"]):
			return {"ok": false, "reason": str(sv["reason"])}
	return {"ok": true, "reason": "Piscina válida."}


## Number of steps of a stair for a pool (first tread just under the water).
static func step_count(data: Dictionary) -> int:
	var water_to_floor := float(data.get("depth", DEFAULT_DEPTH)) - float(data.get("water_drop", DEFAULT_WATER_DROP))
	return clampi(int(ceil((water_to_floor - 0.10) / STEP_RISE)), 1, 12)


## Footprint of a stair: {"ok", "reason", "rect": Rect2 (world), "dir": Vector2 (descend),
## "steps": int}. The stair must sit against an outer wall and fit inside the pool.
static func stair_cells(data: Dictionary, stair: Dictionary, cells: Dictionary = {}) -> Dictionary:
	if cells.is_empty():
		cells = cells_of(data)
	var side := str(stair.get("side", "south"))
	if not SIDES.has(side):
		return {"ok": false, "reason": "Lado da escada inválido."}
	var n: Vector2i = SIDES[side]
	var dir := -Vector2(n)  # descend away from the wall, into the pool
	var width := clampf(float(stair.get("width", 1.5)), 1.0, 4.0)
	var steps := step_count(data)
	var run := float(steps) * STEP_RUN
	var x := float(stair.get("x", 0.0))
	var z := float(stair.get("z", 0.0))
	var rect: Rect2
	if n.x == 0:
		var z_wall := z
		var z_end := z_wall + dir.y * run
		rect = Rect2(x - width * 0.5, minf(z_wall, z_end), width, run)
	else:
		var x_wall := x
		var x_end := x_wall + dir.x * run
		rect = Rect2(minf(x_wall, x_end), z - width * 0.5, run, width)
	# Every cell under the stair must belong to the pool, and the wall cell behind the
	# stair must be outside (the stair hangs on a real outer wall).
	var inner := rect.grow(-0.01)
	var c0 := cell_of(inner.position.x, inner.position.y)
	var c1 := cell_of(inner.end.x, inner.end.y)
	for iz in range(c0.y, c1.y + 1):
		for ix in range(c0.x, c1.x + 1):
			if not cells.has(Vector2i(ix, iz)):
				return {"ok": false, "reason": "A escada não cabe dentro da piscina."}
	var wall_probe := Vector2(x, z) + Vector2(n) * (CELL * 0.5)
	if cells.has(cell_of(wall_probe.x, wall_probe.y)):
		return {"ok": false, "reason": "A escada precisa encostar numa parede da piscina."}
	return {"ok": true, "reason": "", "rect": rect, "dir": dir, "steps": steps, "width": width}


## Ledge cells (subset of the pool) with their depth: Vector2i -> depth (m below rim).
static func ledge_cells(data: Dictionary, cells: Dictionary = {}) -> Dictionary:
	if cells.is_empty():
		cells = cells_of(data)
	var out := {}
	var max_depth := float(data.get("depth", DEFAULT_DEPTH)) - 0.15
	for l in data.get("ledges", []):
		var ld := l as Dictionary
		var dep := clampf(float(ld.get("depth", 0.35)), float(data.get("water_drop", DEFAULT_WATER_DROP)) + 0.08, max_depth)
		for c in cells_in_rect(to_rect(ld.get("rect", []))):
			if cells.has(c):
				out[c] = minf(dep, float(out.get(c, dep)))
	return out


## Snaps a world point on a wall to a stair anchor: nearest outline run of `side`,
## or of any side when side is "". Returns {} when no wall is near.
static func nearest_wall_anchor(data: Dictionary, world: Vector2, max_dist: float = 1.2) -> Dictionary:
	var cells := cells_of(data)
	var best := {}
	var best_d := max_dist
	for run in outline_runs(cells):
		var a: Vector2 = run["a"]
		var b: Vector2 = run["b"]
		var t := clampf((world - a).dot(b - a) / maxf(0.0001, (b - a).length_squared()), 0.0, 1.0)
		var p := a.lerp(b, t)
		var d := p.distance_to(world)
		if d < best_d:
			best_d = d
			var snapped := Vector2(snappedf(p.x, CELL * 0.5), snappedf(p.y, CELL * 0.5))
			best = {"x": snapped.x, "z": snapped.y, "side": str(run["side"])}
	return best


## Ground rectangles the pool removes from the lot ground. They reach a little under
## the coping, so the cut faces of the ground slab hide behind the pool walls instead
## of fighting with them, and the coping covers the seam from above.
static func ground_cutouts(data: Dictionary) -> Array[Rect2]:
	var out: Array[Rect2] = []
	for gr in greedy_rects(cells_of(data)):
		out.append(Rect2(Vector2(gr.position) * CELL, Vector2(gr.size) * CELL).grow(COPING_WIDTH - 0.04))
	return out


## Space the deck leaves around the pool: the coping hangs over the cut edge; on an
## infinity edge the cut also makes room for the weir and the catch trough.
static func deck_cutouts(data: Dictionary) -> Array[Rect2]:
	var out := ground_cutouts(data)
	var side := str(data.get("infinity_edge", ""))
	var cells := cells_of(data)
	if SIDES.has(side) and not cells.is_empty():
		var b := bounds_of(cells)
		var reach := WEIR_LIP + TROUGH_WIDTH - 0.02
		match side:
			"north":
				out.append(Rect2(b.position.x - COPING_WIDTH, b.position.y - reach, b.size.x + COPING_WIDTH * 2.0, reach))
			"south":
				out.append(Rect2(b.position.x - COPING_WIDTH, b.end.y, b.size.x + COPING_WIDTH * 2.0, reach))
			"west":
				out.append(Rect2(b.position.x - reach, b.position.y - COPING_WIDTH, reach, b.size.y + COPING_WIDTH * 2.0))
			_:
				out.append(Rect2(b.end.x, b.position.y - COPING_WIDTH, reach, b.size.y + COPING_WIDTH * 2.0))
	return out


## Rectangle difference: pieces of `base` outside every rect of `cuts`.
static func subtract_rects(base: Array[Rect2], cuts: Array[Rect2]) -> Array[Rect2]:
	var out: Array[Rect2] = base.duplicate()
	for cut_r in cuts:
		var next: Array[Rect2] = []
		for piece in out:
			var cut := piece.intersection(cut_r)
			if cut.get_area() <= 0.0001:
				next.append(piece)
				continue
			if cut.position.y > piece.position.y:
				next.append(Rect2(piece.position.x, piece.position.y, piece.size.x, cut.position.y - piece.position.y))
			if cut.end.y < piece.end.y:
				next.append(Rect2(piece.position.x, cut.end.y, piece.size.x, piece.end.y - cut.end.y))
			if cut.position.x > piece.position.x:
				next.append(Rect2(piece.position.x, cut.position.y, cut.position.x - piece.position.x, cut.size.y))
			if cut.end.x < piece.end.x:
				next.append(Rect2(cut.end.x, cut.position.y, piece.end.x - cut.end.x, cut.size.y))
		out = next
	return out
