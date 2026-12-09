class_name SurfaceCatalog
extends RefCounted

## Auto-discovers SurfaceFamilyConfig (.tres) resources under
## res://assets/environment/surfaces/ without hardcoding family names or textures.

const SURFACES_DIR := "res://assets/environment/surfaces/"

var _families_by_id: Dictionary = {}
var _ordered_ids: Array[String] = []

func scan_catalog() -> int:
	_families_by_id.clear()
	_ordered_ids.clear()
	_scan_dir(SURFACES_DIR)
	_ordered_ids.sort()
	return _ordered_ids.size()

func _scan_dir(dir_path: String) -> void:
	var da := DirAccess.open(dir_path)
	if da == null:
		return
	da.list_dir_begin()
	var entry := da.get_next()
	while entry != "":
		if not entry.begins_with("."):
			var full := dir_path.path_join(entry)
			if da.current_is_dir():
				_scan_dir(full)
			elif entry.trim_suffix(".remap").ends_with(".tres"):
				# Exported packs list converted resources as "<name>.tres.remap".
				var res := ResourceLoader.load(full.trim_suffix(".remap"))
				if res is SurfaceFamilyConfig:
					var cfg := res as SurfaceFamilyConfig
					if cfg.id != "":
						_families_by_id[cfg.id] = cfg
						if not _ordered_ids.has(cfg.id):
							_ordered_ids.append(cfg.id)
		entry = da.get_next()
	da.list_dir_end()

func get_family(family_id: String) -> SurfaceFamilyConfig:
	return _families_by_id.get(family_id, null) as SurfaceFamilyConfig

func has_family(family_id: String) -> bool:
	return _families_by_id.has(family_id)

func get_all_families() -> Array[SurfaceFamilyConfig]:
	var out: Array[SurfaceFamilyConfig] = []
	for fid in _ordered_ids:
		out.append(_families_by_id[fid] as SurfaceFamilyConfig)
	return out
