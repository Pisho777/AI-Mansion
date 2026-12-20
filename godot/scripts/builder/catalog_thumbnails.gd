extends RefCounted

## Thumbnail resolution + cache for the Builder catalog (BUILD-UI).
##
## Order, per item:
##   1. `thumbnail_path` from the item JSON, when that file exists (res://, user:// or an
##      absolute path).
##   2. Convention: `res://assets/build_catalog/_thumbnails/<id>.png` (surface families use
##      the id `surface_<family_id>`). Dropping a PNG with the item id there is enough: no
##      catalog code or JSON change is needed.
##   3. A generated placeholder: a graphite Mansion Noir tile with a champagne frame and a
##      glyph per category. Surfaces without a thumbnail get their material swatch instead
##      (albedo texture, or albedo colour) when the material exposes one.
##
## Textures are cached by path / key; `clear_cache()` drops them (e.g. after new assets
## are dropped in while the game runs).

const MansionNoirTheme := preload("res://scripts/ui/mansion_noir_theme.gd")

const THUMBNAIL_DIR := "res://assets/build_catalog/_thumbnails/"
const PLACEHOLDER_SIZE := 64

## Overridable for tests (fixtures) and for alternate asset packs.
var thumbnail_dir: String = THUMBNAIL_DIR

var _cache: Dictionary = {} # key -> Texture2D
var _placeholders: Dictionary = {} # glyph key -> Texture2D


## Returns {"texture": Texture2D, "placeholder": bool, "source": String}.
func resolve_item(item: Dictionary) -> Dictionary:
	var item_id := str(item.get("id", ""))
	var explicit := str(item.get("thumbnail_path", "")).strip_edges()
	if explicit != "":
		var tex := load_texture(explicit)
		if tex != null:
			return {"texture": tex, "placeholder": false, "source": explicit}
	if item_id != "":
		var conv := convention_path(item_id)
		var tex2 := load_texture(conv)
		if tex2 != null:
			return {"texture": tex2, "placeholder": false, "source": conv}
	return {"texture": placeholder_for(str(item.get("category", ""))), "placeholder": true, "source": ""}


## Surface families: convention thumbnail, then the material swatch, then a placeholder.
func resolve_surface(cfg: Resource) -> Dictionary:
	if cfg == null:
		return {"texture": placeholder_for("surface"), "placeholder": true, "source": ""}
	var fid := str(cfg.get("id"))
	var conv := convention_path("surface_%s" % fid)
	var tex := load_texture(conv)
	if tex != null:
		return {"texture": tex, "placeholder": false, "source": conv}
	var swatch := _material_swatch(cfg.get("material_resource") as Material, fid)
	if swatch != null:
		return {"texture": swatch, "placeholder": false, "source": "material"}
	return {"texture": placeholder_for("surface"), "placeholder": true, "source": ""}


func convention_path(item_id: String) -> String:
	return thumbnail_dir.path_join("%s.png" % item_id)


func clear_cache() -> void:
	_cache.clear()


## Loads an imported texture through ResourceLoader, or a raw PNG/JPG/WebP from disk
## (assets dropped in without an editor import, user:// files, absolute paths).
func load_texture(path: String) -> Texture2D:
	if path == "":
		return null
	if _cache.has(path):
		return _cache[path] as Texture2D
	var tex: Texture2D = null
	if ResourceLoader.exists(path):
		var res := ResourceLoader.load(path)
		if res is Texture2D:
			tex = res as Texture2D
	if tex == null and FileAccess.file_exists(path):
		var img := Image.load_from_file(path)
		if img != null and not img.is_empty():
			tex = ImageTexture.create_from_image(img)
	if tex != null:
		_cache[path] = tex
	return tex


func placeholder_for(category: String) -> Texture2D:
	var glyph := glyph_for_category(category)
	if _placeholders.has(glyph):
		return _placeholders[glyph] as Texture2D
	var tex := ImageTexture.create_from_image(_draw_placeholder(glyph))
	_placeholders[glyph] = tex
	return tex


static func glyph_for_category(category: String) -> String:
	match category:
		"assentos", "mobiliario", "camas":
			return "furniture"
		"mesas", "armarios":
			return "case"
		"iluminacao":
			return "light"
		"plantas", "cerca_viva":
			return "plant"
		"portas", "janelas", "escadas", "arquitetura":
			return "structure"
		"quadros", "decoracao":
			return "frame"
		"equipamentos":
			return "device"
		"surface", "exterior", "interior", "path":
			return "surface"
	return "generic"


func _material_swatch(mat: Material, key: String) -> Texture2D:
	if mat == null or not (mat is BaseMaterial3D):
		return null
	var cache_key := "swatch:%s" % key
	if _cache.has(cache_key):
		return _cache[cache_key] as Texture2D
	var bm := mat as BaseMaterial3D
	var tex: Texture2D = bm.albedo_texture
	if tex == null:
		var img := Image.create(PLACEHOLDER_SIZE, PLACEHOLDER_SIZE, false, Image.FORMAT_RGBA8)
		img.fill(bm.albedo_color)
		_frame(img, Color(MansionNoirTheme.COLOR_ACCENT_MUTED, 0.9))
		tex = ImageTexture.create_from_image(img)
	_cache[cache_key] = tex
	return tex


func _draw_placeholder(glyph: String) -> Image:
	var s := PLACEHOLDER_SIZE
	var img := Image.create(s, s, false, Image.FORMAT_RGBA8)
	img.fill(MansionNoirTheme.COLOR_SURFACE_ELEVATED)
	# Soft vertical gradient (graphite).
	for y in range(s):
		var t := float(y) / float(s - 1)
		var row := MansionNoirTheme.COLOR_SURFACE_ELEVATED.lerp(MansionNoirTheme.COLOR_SURFACE_PRIMARY, t)
		img.fill_rect(Rect2i(0, y, s, 1), row)
	_frame(img, Color(MansionNoirTheme.COLOR_ACCENT_MUTED, 0.85))
	var g := Color(MansionNoirTheme.COLOR_ACCENT_PRIMARY, 0.9)
	var c := s / 2
	match glyph:
		"furniture": # armchair silhouette
			img.fill_rect(Rect2i(c - 14, c - 14, 28, 16), g) # back
			img.fill_rect(Rect2i(c - 18, c - 4, 6, 16), g) # left arm
			img.fill_rect(Rect2i(c + 12, c - 4, 6, 16), g) # right arm
			img.fill_rect(Rect2i(c - 12, c + 2, 24, 8), g) # seat
			img.fill_rect(Rect2i(c - 16, c + 12, 3, 5), g)
			img.fill_rect(Rect2i(c + 13, c + 12, 3, 5), g)
		"case": # cabinet with shelves
			_outline(img, Rect2i(c - 14, c - 18, 28, 36), g, 2)
			img.fill_rect(Rect2i(c - 12, c - 6, 24, 2), g)
			img.fill_rect(Rect2i(c - 12, c + 5, 24, 2), g)
		"light": # bulb + rays
			_disc(img, Vector2i(c, c - 2), 9, g)
			img.fill_rect(Rect2i(c - 4, c + 8, 8, 6), g)
			for d: Vector2i in [Vector2i(-1, -1), Vector2i(1, -1), Vector2i(-1, 1), Vector2i(1, 1)]:
				var p := Vector2i(c, c - 2) + d * 14
				img.fill_rect(Rect2i(p.x - 1, p.y - 1, 3, 3), g)
		"plant": # leaves on a pot
			_disc(img, Vector2i(c - 6, c - 6), 7, g)
			_disc(img, Vector2i(c + 6, c - 6), 7, g)
			_disc(img, Vector2i(c, c - 12), 7, g)
			img.fill_rect(Rect2i(c - 1, c - 4, 3, 10), g)
			img.fill_rect(Rect2i(c - 9, c + 6, 18, 10), g)
		"structure": # arch / doorway
			_outline(img, Rect2i(c - 13, c - 8, 26, 26), g, 3)
			_ring(img, Vector2i(c, c - 8), 13, 3, g, true)
		"frame": # picture frame
			_outline(img, Rect2i(c - 16, c - 12, 32, 24), g, 3)
			img.fill_rect(Rect2i(c - 9, c + 1, 6, 6), g)
			img.fill_rect(Rect2i(c - 2, c - 4, 8, 11), g)
		"device": # monitor
			_outline(img, Rect2i(c - 16, c - 13, 32, 21), g, 3)
			img.fill_rect(Rect2i(c - 2, c + 8, 4, 6), g)
			img.fill_rect(Rect2i(c - 9, c + 14, 18, 3), g)
		"surface": # checker tiles
			for iy in range(3):
				for ix in range(3):
					if (ix + iy) % 2 == 0:
						img.fill_rect(Rect2i(c - 15 + ix * 10, c - 15 + iy * 10, 10, 10), g)
			_outline(img, Rect2i(c - 15, c - 15, 30, 30), g, 1)
		_: # generic cube
			_outline(img, Rect2i(c - 13, c - 9, 22, 22), g, 2)
			img.fill_rect(Rect2i(c - 9, c - 13, 22, 2), g)
			img.fill_rect(Rect2i(c + 9, c - 13, 2, 22), g)
	return img


static func _frame(img: Image, col: Color) -> void:
	var s := img.get_width()
	_outline(img, Rect2i(0, 0, s, s), col, 1)


static func _outline(img: Image, r: Rect2i, col: Color, w: int) -> void:
	img.fill_rect(Rect2i(r.position.x, r.position.y, r.size.x, w), col)
	img.fill_rect(Rect2i(r.position.x, r.end.y - w, r.size.x, w), col)
	img.fill_rect(Rect2i(r.position.x, r.position.y, w, r.size.y), col)
	img.fill_rect(Rect2i(r.end.x - w, r.position.y, w, r.size.y), col)


static func _disc(img: Image, center: Vector2i, radius: int, col: Color) -> void:
	for y in range(-radius, radius + 1):
		for x in range(-radius, radius + 1):
			if x * x + y * y <= radius * radius:
				var p := center + Vector2i(x, y)
				if p.x >= 0 and p.y >= 0 and p.x < img.get_width() and p.y < img.get_height():
					img.set_pixel(p.x, p.y, col)


static func _ring(img: Image, center: Vector2i, radius: int, w: int, col: Color, top_only: bool) -> void:
	var r_in := radius - w
	for y in range(-radius, radius + 1):
		if top_only and y > 0:
			continue
		for x in range(-radius, radius + 1):
			var d := x * x + y * y
			if d <= radius * radius and d >= r_in * r_in:
				var p := center + Vector2i(x, y)
				if p.x >= 0 and p.y >= 0 and p.x < img.get_width() and p.y < img.get_height():
					img.set_pixel(p.x, p.y, col)
