extends RefCounted

## Live key labels for prompts and help (CTRL-01).
##
## Prompts never hard-code the interaction key: they ask this helper, which reads the
## InputMap (InputSettings.apply_to_input_map() keeps it in sync with the Master's
## remapping). Use it through a preload constant:
##   const InteractionPrompt := preload("res://scripts/ui/interaction_prompt.gd")
##   InteractionPrompt.format("Falar com %s" % name)  ->  "[F] Falar com Hermes"

const INTERACT_ACTION := "interact"
const FALLBACK_INTERACT_KEY := "F"


## Keycode bound to an InputMap action (first key event), 0 when none.
static func action_keycode(action: String) -> int:
	if not InputMap.has_action(action):
		return 0
	for ev in InputMap.action_get_events(action):
		if ev is InputEventKey:
			var k := ev as InputEventKey
			if k.keycode != KEY_NONE:
				return int(k.keycode)
			if k.physical_keycode != KEY_NONE:
				return int(k.physical_keycode)
	return 0


## Readable label of the key bound to an action ("F", "Tab", "Shift"...).
static func action_key_label(action: String, fallback: String = "?") -> String:
	var kc := action_keycode(action)
	if kc <= 0:
		return fallback
	return OS.get_keycode_string(kc)


## Label of the interaction key (defaults to F).
static func key() -> String:
	return action_key_label(INTERACT_ACTION, FALLBACK_INTERACT_KEY)


## "[F] <text>" with the live interaction key.
static func format(text: String) -> String:
	return "[%s] %s" % [key(), text]


## Removes a leading "[<key>] " from a prompt (any key), e.g. for an object title.
static func strip_key(prompt: String) -> String:
	var t := prompt.strip_edges()
	if t.begins_with("["):
		var close := t.find("]")
		if close > 1 and close <= 8:
			return t.substr(close + 1).strip_edges()
	return t


## True when a key event hits the key bound to an InputMap action, comparing both the
## logical and the physical keycode (test events and real events differ there).
static func event_matches(action: String, ke: InputEventKey) -> bool:
	if ke == null or not InputMap.has_action(action):
		return false
	for ev in InputMap.action_get_events(action):
		if not (ev is InputEventKey):
			continue
		var bound := ev as InputEventKey
		for code in [int(bound.keycode), int(bound.physical_keycode)]:
			if code == 0:
				continue
			if int(ke.keycode) == code or int(ke.physical_keycode) == code:
				return true
	return false
