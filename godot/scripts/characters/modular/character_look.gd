class_name CharacterLook
extends RefCounted

## The appearance of one character as data: base body, skin and one module per slot, each
## with its colours and the version it was saved with. It knows nothing about the AI agent
## that wears it. Unknown modules are kept (and reported by CharacterAssembler.check), so a
## look never loses information because a file is missing on this machine.

const Library := preload("res://scripts/characters/modular/module_library.gd")
const FORMAT := 1
const CHANNELS := ["primary", "secondary", "accent"]

var base_id: String = "chibi_f"
var label: String = ""
var skin: Color = Color("ffe2d6")
var height_m: float = 1.25
## slot -> {"id": String, "version": String, "colors": {channel: Color}, "pattern": String ("" = the module's own)}
var modules: Dictionary = {}


static func from_dict(d: Dictionary) -> CharacterLook:
	var look := CharacterLook.new()
	look.base_id = str(d.get("base", "chibi_f"))
	var b := Library.entry("bases", look.base_id)
	look.label = str(d.get("label", ""))
	look.skin = _color(d.get("skin"), Color(str(b.get("skin", "ffe2d6"))))
	look.height_m = clampf(float(d.get("height_m", b.get("height_m", 1.25))), 0.9, 1.6)
	var mods = d.get("modules", {})
	if typeof(mods) == TYPE_DICTIONARY:
		for slot in mods:
			if typeof(mods[slot]) == TYPE_DICTIONARY and str(mods[slot].get("id", "")) != "":
				look._set_module(str(slot), mods[slot])
	return look


static func preset(id: String) -> CharacterLook:
	return from_dict(Library.entry("presets", id))


static func _color(v: Variant, fallback: Color) -> Color:
	if v is Color:
		return v
	return Color(v) if typeof(v) == TYPE_STRING and Color.html_is_valid(v) else fallback


func _set_module(slot: String, src: Dictionary) -> void:
	var id := str(src["id"])
	var def := Library.module(id)
	var colors := {}
	var given = src.get("colors", {})
	var defaults: Dictionary = def.get("colors", {})
	for ch in CHANNELS:
		var own = given.get(ch) if typeof(given) == TYPE_DICTIONARY else null
		if own != null or defaults.has(ch):
			colors[ch] = _color(own, Color(str(defaults.get(ch, "ffffff"))))
	modules[slot] = {"id": id, "version": str(src.get("version", def.get("version", "1.0"))), "colors": colors, "pattern": str(src.get("pattern", ""))}


func to_dict() -> Dictionary:
	var mods := {}
	for slot in modules:
		var m: Dictionary = modules[slot]
		var colors := {}
		for ch in m["colors"]:
			colors[ch] = (m["colors"][ch] as Color).to_html(false)
		mods[slot] = {"id": m["id"], "version": m["version"], "colors": colors}
		if str(m["pattern"]) != "":
			mods[slot]["pattern"] = m["pattern"]
	return {"format": FORMAT, "base": base_id, "label": label, "skin": skin.to_html(false),
		"height_m": snappedf(height_m, 0.001), "modules": mods}


func copy() -> CharacterLook:
	return CharacterLook.from_dict(to_dict())


func equals(other: CharacterLook) -> bool:
	return other != null and JSON.stringify(to_dict(), "", true) == JSON.stringify(other.to_dict(), "", true)


## Wears a module in its slot. Slots it occupies (a dress takes the bottom) are emptied, and
## whatever occupied its slot, or cannot be worn with it, is taken off.
func equip(id: String, colors: Dictionary = {}) -> bool:
	var def := Library.module(id)
	if def.is_empty():
		return false
	var slot := str(def.get("slot", ""))
	for other in modules.keys():
		var o := Library.module(str(modules[other]["id"]))
		if other != slot and ((def.get("occupies", []) as Array).has(other) or (o.get("occupies", []) as Array).has(slot) or Library.clash(def, o)):
			modules.erase(other)
	_set_module(slot, {"id": id, "colors": colors})
	return true


func unequip(slot: String) -> void:
	modules.erase(slot)


func module_in(slot: String) -> String:
	return str((modules.get(slot, {}) as Dictionary).get("id", ""))


func set_pattern(slot: String, pattern: String) -> void:
	if modules.has(slot) and (pattern == "" or Library.section("patterns").has(pattern)):
		modules[slot]["pattern"] = pattern


func color_of(slot: String, channel: String) -> Color:
	return ((modules.get(slot, {}) as Dictionary).get("colors", {}) as Dictionary).get(channel, Color.WHITE)


## A dressed character from one category ("" = any), always a valid look.
static func random(category: String = "", rng: RandomNumberGenerator = null) -> CharacterLook:
	if rng == null:
		rng = RandomNumberGenerator.new()
		rng.randomize()
	var look := CharacterLook.new()
	look.skin = Color(["ffe9df", "ffe2d6", "f7d3bf", "f0c2a2", "e0a987", "b97f5e", "8a5a42"][rng.randi() % 7])
	for slot in Library.slot_ids():
		if look.modules.has(slot) or look.is_taken(slot):
			continue
		var pool: Array = Library.modules_in(slot).filter(func(id) -> bool:
			return Library.in_category(id, category) and not look.would_undress(id))
		var always: bool = slot in ["eyes", "hair", "top", "bottom", "shoes"]
		if pool.is_empty() and always:
			pool = Library.modules_in(slot).filter(func(id) -> bool: return not look.would_undress(id))
		if pool.is_empty() or (not always and rng.randf() > 0.45):
			continue
		var id: String = pool[rng.randi() % pool.size()]
		var colors := {}
		var hue := rng.randf()
		if slot in ["hair", "eyes", "top", "bottom", "outer"]:
			colors["primary"] = Color.from_hsv(hue, rng.randf_range(0.15, 0.6), rng.randf_range(0.35, 0.95))
		look.equip(id, colors)
	return look


## True when a worn piece already covers this slot (a dress takes the bottom).
func is_taken(slot: String) -> bool:
	return modules.values().any(func(m) -> bool: return (Library.module(str(m["id"])).get("occupies", []) as Array).has(slot))


## True when wearing this module would take off something else than the piece in its slot.
func would_undress(id: String) -> bool:
	var trial := copy()
	trial.equip(id)
	var slot := str(Library.module(id).get("slot", ""))
	return modules.keys().any(func(s) -> bool: return s != slot and not trial.modules.has(s))


func set_color(slot: String, channel: String, c: Color) -> void:
	if modules.has(slot) and channel in CHANNELS:
		modules[slot]["colors"][channel] = c
