class_name CharacterAppearance
extends RefCounted

## One character's look, as data: base model (species), colour channels, coat pattern and
## the wardrobe item worn in each slot. Saved inside the owner's record (pets.json for the
## pets) with to_dict(); from_dict() accepts any input and drops what the catalog does not
## know, so old or hand-edited saves always load.

const Catalog := preload("res://scripts/appearance/appearance_catalog.gd")
const CHANNELS := ["coat", "accent", "pattern_color", "eyes"]
const FALLBACK_COLORS := {
	"coat": "c9935a", "accent": "f6ead8", "pattern_color": "5a3b24", "eyes": "3a2616",
}

var base_id: String = "dog"
var colors: Dictionary = {}       # channel -> Color
var pattern: String = "solid"
var pattern_scale: float = 1.0
var items: Dictionary = {}        # slot -> {"id": String, "color": Color}


static func default_for(p_base: String) -> CharacterAppearance:
	var app := CharacterAppearance.new()
	app.base_id = p_base if Catalog.has_base(p_base) else _first_base()
	app._apply_values(Catalog.base_defaults(app.base_id))
	for ch in CHANNELS:
		if not app.colors.has(ch):
			app.colors[ch] = Color.html(FALLBACK_COLORS[ch])
	return app


static func _first_base() -> String:
	var ids := Catalog.base_ids()
	return str(ids[0]) if not ids.is_empty() else "dog"


static func parse_color(value, fallback: Color) -> Color:
	if value is Color:
		return value
	var s := str(value).strip_edges().trim_prefix("#")
	if s.length() in [6, 8] and s.is_valid_hex_number():
		return Color.html(s)
	return fallback


## Builds a valid appearance from untrusted data (save files, UI, backend).
static func from_dict(d: Dictionary, fallback_base: String = "") -> CharacterAppearance:
	var b := str(d.get("base", fallback_base))
	if not Catalog.has_base(b):
		b = fallback_base if Catalog.has_base(fallback_base) else _first_base()
	var app := default_for(b)
	app._apply_values(d)
	var raw_items = d.get("items", {})
	if typeof(raw_items) == TYPE_DICTIONARY:
		for slot in (raw_items as Dictionary).keys():
			var entry = raw_items[slot]
			if typeof(entry) == TYPE_STRING:
				app.equip(str(entry))
			elif typeof(entry) == TYPE_DICTIONARY:
				app.equip(str((entry as Dictionary).get("id", "")), (entry as Dictionary).get("color", null))
	return app


func _apply_values(d: Dictionary) -> void:
	for ch in CHANNELS:
		if d.has(ch):
			colors[ch] = parse_color(d[ch], colors.get(ch, Color.html(FALLBACK_COLORS[ch])))
	if d.has("pattern") and Catalog.has_pattern(str(d["pattern"])):
		pattern = str(d["pattern"])
	if d.has("pattern_scale"):
		pattern_scale = clampf(float(d["pattern_scale"]), 0.3, 3.0)


func to_dict() -> Dictionary:
	var out := {"base": base_id, "pattern": pattern, "pattern_scale": snappedf(pattern_scale, 0.01)}
	for ch in CHANNELS:
		out[ch] = (colors.get(ch, Color.WHITE) as Color).to_html(false)
	var it := {}
	for slot in items.keys():
		var e: Dictionary = items[slot]
		it[slot] = {"id": str(e["id"]), "color": (e["color"] as Color).to_html(false)}
	out["items"] = it
	return out


func duplicate_appearance() -> CharacterAppearance:
	return CharacterAppearance.from_dict(to_dict(), base_id)


func equals(other: CharacterAppearance) -> bool:
	return other != null and JSON.stringify(to_dict(), "", true) == JSON.stringify(other.to_dict(), "", true)


func get_color(channel: String) -> Color:
	return colors.get(channel, Color.html(FALLBACK_COLORS.get(channel, "ffffff")))


func set_color(channel: String, c: Color) -> void:
	if channel in CHANNELS:
		colors[channel] = c


## Changes species. Colours and pattern stay; items that do not fit the new base are removed.
func set_base(new_base: String) -> bool:
	if not Catalog.has_base(new_base):
		return false
	base_id = new_base
	for slot in items.keys():
		if not Catalog.item_fits(str(items[slot]["id"]), base_id):
			items.erase(slot)
	return true


## Wears an item in its slot (replacing what was there). Returns false when the item
## is unknown or does not fit this base.
func equip(item_id: String, color = null) -> bool:
	if not Catalog.has_item(item_id) or not Catalog.item_fits(item_id, base_id):
		return false
	var it := Catalog.item(item_id)
	var c := parse_color(color, Color.html(str(it.get("default_color", "ffffff"))))
	items[str(it.get("slot", ""))] = {"id": item_id, "color": c}
	return true


func unequip(slot: String) -> void:
	items.erase(slot)


func item_in(slot: String) -> String:
	return str((items.get(slot, {}) as Dictionary).get("id", ""))


func set_item_color(slot: String, c: Color) -> void:
	if items.has(slot):
		items[slot]["color"] = c


func apply_preset(preset: Dictionary) -> void:
	_apply_values(preset)
	if not preset.has("pattern_scale"):
		pattern_scale = 1.0
	if not preset.has("eyes"):
		colors["eyes"] = parse_color(Catalog.base_defaults(base_id).get("eyes", FALLBACK_COLORS["eyes"]), get_color("eyes"))


## A random but coherent look: a preset or random fur colours, and 0-2 items.
func randomize_look(rng: RandomNumberGenerator) -> void:
	var presets := Catalog.presets(base_id)
	if not presets.is_empty() and rng.randf() < 0.6:
		apply_preset(presets[rng.randi() % presets.size()])
	else:
		var fur := Catalog.palette("fur")
		if not fur.is_empty():
			colors["coat"] = Color.html(str(fur[rng.randi() % fur.size()]["color"]))
			colors["accent"] = Color.html(str(fur[rng.randi() % fur.size()]["color"]))
			colors["pattern_color"] = (colors["coat"] as Color).darkened(0.35)
		var pats := Catalog.pattern_ids()
		pattern = str(pats[rng.randi() % pats.size()])
	var eyes := Catalog.palette("eyes")
	if not eyes.is_empty():
		colors["eyes"] = Color.html(str(eyes[rng.randi() % eyes.size()]["color"]))
	items.clear()
	var fabric := Catalog.palette("fabric")
	for slot in Catalog.slot_ids():
		if rng.randf() < 0.35:
			var options := Catalog.items_for(base_id, slot)
			if not options.is_empty():
				var c = null
				if not fabric.is_empty():
					c = fabric[rng.randi() % fabric.size()]["color"]
				equip(str(options[rng.randi() % options.size()]), c)
