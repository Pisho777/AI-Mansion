class_name AmbientBed
extends Node

## Background sound of the place the Master is in (AUDIO-AMBIENT-01): one quiet loop for the
## open air, one for the rooms, faded into each other at the doors. Neither has a position,
## so neither may contain a sound that belongs to an object (a clock, a tap): those are 3D
## sources on the object itself.

const VOLUME_DB := -18.0
const SILENT_DB := -60.0
const FADE_SEC := 1.2
const STREAMS := {
	"garden": "res://assets/audio/ambient/garden.wav",
	"interior": "res://assets/audio/ambient/interior_quiet.wav",
}
## Past the wall before the sound changes, so standing in a doorway does not flicker.
const EDGE := 0.35

var place: String = ""
var enabled: bool = false
var _players: Dictionary = {}
var _tween: Tween = null


func _ready() -> void:
	for id in STREAMS.keys():
		var p := AudioStreamPlayer.new()
		p.name = str(id).capitalize()
		p.bus = "Ambient"
		p.volume_db = SILENT_DB
		p.stream = _looped(str(STREAMS[id]))
		add_child(p)
		_players[id] = p


## The whole file loops: it was made without a seam.
static func _looped(path: String) -> AudioStream:
	if not ResourceLoader.exists(path):
		return null
	var s := load(path) as AudioStreamWAV
	if s != null:
		s.loop_mode = AudioStreamWAV.LOOP_FORWARD
		s.loop_begin = 0
		s.loop_end = int(round(s.get_length() * s.mix_rate))
	return s


static func place_for(pos: Vector3, current: String) -> String:
	if current == "interior":
		return "interior" if WorldLevels.is_inside_building(pos, EDGE) else "garden"
	return "interior" if WorldLevels.is_inside_building(pos, -EDGE) else "garden"


## Cheap enough for every frame: it acts only when the place or the sound switch changes.
func update(pos: Vector3, p_enabled: bool) -> void:
	var want := place_for(pos, place)
	if want == place and p_enabled == enabled:
		return
	place = want
	enabled = p_enabled
	if _tween != null:
		_tween.kill()
	if not enabled:
		for p in _players.values():
			(p as AudioStreamPlayer).stop()
			(p as AudioStreamPlayer).volume_db = SILENT_DB
		return
	_tween = create_tween().set_parallel(true)
	for id in _players.keys():
		var p := _players[id] as AudioStreamPlayer
		if p.stream == null:
			continue
		if id == place:
			if not p.playing:
				p.play()
			_tween.tween_property(p, "volume_db", VOLUME_DB, FADE_SEC).set_ease(Tween.EASE_OUT).set_trans(Tween.TRANS_CUBIC)
		elif p.playing:
			_tween.tween_property(p, "volume_db", SILENT_DB, FADE_SEC).set_ease(Tween.EASE_IN).set_trans(Tween.TRANS_CUBIC)
			_tween.tween_callback(p.stop).set_delay(FADE_SEC)
