class_name WallpaperArt
extends RefCounted

## Built-in "Mansion Noir" wallpapers (WS-WALL-01), drawn from a small spec instead of
## image files: images are git-ignored in this repository, so the default collection must
## exist on any checkout and in the installer. The catalog lives in the backend
## (src/shared/constants/workstation-wallpapers.ts) and reaches Godot with each station's
## assignment; DEFAULT_SPEC covers the offline case.
##
## spec = { id, style: gradient|arches|grid|diagonal|glow|dots|horizon, colors: [top, bottom, accent] }

const DEFAULT_SPEC := {
	"id": "builtin:noir-veludo",
	"style": "horizon",
	"colors": ["#08090C", "#1B1C23", "#C5AA72"],
}
const SIZE := Vector2i(512, 256)

static var _cache: Dictionary = {}


static func texture_for(spec: Dictionary) -> ImageTexture:
	var key := str(spec.get("id", "")) + "|" + JSON.stringify(spec.get("colors", [])) + "|" + str(spec.get("style", ""))
	if _cache.has(key):
		return _cache[key]
	var img := render(spec)
	img.generate_mipmaps()
	var tex := ImageTexture.create_from_image(img)
	_cache[key] = tex
	return tex


static func clear_cache() -> void:
	_cache.clear()


static func render(spec: Dictionary, size: Vector2i = SIZE) -> Image:
	var colors: Array = spec.get("colors", DEFAULT_SPEC["colors"])
	var top := _col(colors, 0, Color("#08090C"))
	var bottom := _col(colors, 1, Color("#1B1C23"))
	var accent := _col(colors, 2, Color("#C5AA72"))
	var img := Image.create(size.x, size.y, false, Image.FORMAT_RGB8)
	for y in size.y:
		img.fill_rect(Rect2i(0, y, size.x, 1), top.lerp(bottom, float(y) / float(size.y - 1)))
	var style := str(spec.get("style", "gradient"))
	match style:
		"horizon":
			var hy := int(size.y * 0.62)
			img.fill_rect(Rect2i(int(size.x * 0.18), hy, int(size.x * 0.64), 1), accent)
			img.fill_rect(Rect2i(int(size.x * 0.30), hy + 4, int(size.x * 0.40), 1), accent.darkened(0.45))
		"arches":
			var c := Vector2(size.x * 0.5, size.y * 1.05)
			for i in 6:
				_arc(img, c, size.y * (0.35 + i * 0.13), accent.darkened(0.15 + i * 0.12))
		"grid":
			var step := 32
			var line := top.lerp(accent, 0.18)
			for x in range(step, size.x, step):
				img.fill_rect(Rect2i(x, 0, 1, size.y), line)
			for y in range(step, size.y, step):
				img.fill_rect(Rect2i(0, y, size.x, 1), line)
			img.fill_rect(Rect2i(int(size.x * 0.5) - 1, int(size.y * 0.5) - 1, 3, 3), accent)
		"diagonal":
			var stripe := bottom.lerp(accent, 0.12)
			for k in range(-size.y, size.x, 24):
				for y in size.y:
					var x := k + y
					if x >= 0 and x < size.x:
						img.set_pixel(x, y, stripe)
		"glow":
			var c2 := Vector2(size.x * 0.5, size.y * 0.55)
			for y in size.y:
				for x in range(0, size.x, 2):
					var d := (Vector2(x, y) - c2) / Vector2(size.x * 0.42, size.y * 0.42)
					var g := clampf(1.0 - d.length(), 0.0, 1.0)
					if g > 0.0:
						var base := img.get_pixel(x, y).lerp(accent, g * g * 0.45)
						img.set_pixel(x, y, base)
						if x + 1 < size.x:
							img.set_pixel(x + 1, y, base)
		"dots":
			var rng := RandomNumberGenerator.new()
			rng.seed = hash(str(spec.get("id", "dots")))
			for i in 140:
				var p := Vector2i(rng.randi_range(0, size.x - 1), rng.randi_range(0, int(size.y * 0.8)))
				img.set_pixelv(p, top.lerp(accent, rng.randf_range(0.25, 0.9)))
		_:
			pass
	# Thin champagne frame line at the very bottom keeps the collection recognisable.
	img.fill_rect(Rect2i(0, size.y - 2, size.x, 2), accent.darkened(0.55))
	return img


static func _arc(img: Image, c: Vector2, r: float, color: Color) -> void:
	var steps := int(r * 3.2)
	for i in steps:
		var a := PI + PI * float(i) / float(steps)
		var p := c + Vector2(cos(a), sin(a)) * r
		var pi_x := int(p.x)
		var pi_y := int(p.y)
		if pi_x >= 0 and pi_x < img.get_width() and pi_y >= 0 and pi_y < img.get_height():
			img.set_pixel(pi_x, pi_y, color)


static func _col(colors: Array, i: int, fallback: Color) -> Color:
	if i < colors.size():
		var s := str(colors[i])
		if s.begins_with("#") and (s.length() == 7 or s.length() == 9):
			return Color(s)
	return fallback
