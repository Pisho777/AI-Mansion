class_name AgentStatusText
extends RefCounted

## Portuguese wording and status-dot colour for an agent's operational state (VIS-UI-02).
## One table for every place the world shows a state: nameplates, prompts and the HUD,
## so "Hermes (disconnected)" style English leftovers cannot come back piecemeal.

const LABELS := {
	"disconnected": "desconectado",
	"offline": "offline",
	"initializing": "iniciando",
	"idle": "ocioso",
	"thinking": "pensando",
	"working": "trabalhando",
	"researching": "pesquisando",
	"waiting_response": "aguardando resposta",
	"waiting_approval": "aguardando aprovação",
	"finalizing": "finalizando",
	"error": "erro",
	"paused": "pausada",
	"simulated": "simulação",
}

const COLORS := {
	"disconnected": Color(0.55, 0.55, 0.60),
	"offline": Color(0.45, 0.45, 0.52),
	"initializing": Color(0.62, 0.70, 0.82),
	"idle": Color(0.42, 0.86, 0.56),
	"thinking": Color(0.72, 0.58, 1.00),
	"working": Color(1.00, 0.72, 0.28),
	"researching": Color(0.40, 0.74, 1.00),
	"waiting_response": Color(0.40, 0.74, 1.00),
	"waiting_approval": Color(1.00, 0.86, 0.32),
	"finalizing": Color(1.00, 0.72, 0.28),
	"error": Color(1.00, 0.40, 0.38),
	"paused": Color(0.60, 0.66, 0.80),
	"simulated": Color(0.55, 0.88, 1.00),
}

const UNKNOWN_COLOR := Color(0.70, 0.70, 0.74)


static func normalize(status: String) -> String:
	return status.strip_edges().to_lower()


## Portuguese label for a backend/world status; unknown values pass through unchanged.
static func label(status: String) -> String:
	var key := normalize(status)
	return str(LABELS.get(key, key))


static func color(status: String) -> Color:
	return COLORS.get(normalize(status), UNKNOWN_COLOR) as Color


static func is_known(status: String) -> bool:
	return LABELS.has(normalize(status))


## Accent colour of a character's nameplate (underline and name tint).
const ACCENTS := {
	"master": Color(1.00, 0.84, 0.30),
	"hermes": Color(1.00, 0.52, 0.70),
	"claude": Color(1.00, 0.62, 0.40),
	"antigravity": Color(0.42, 0.86, 0.90),
	"codex": Color(0.56, 0.84, 0.52),
	"clara_sim": Color(0.55, 0.88, 1.00),
}


static func accent_for(character_id: String, fallback: Color = Color(0.80, 0.78, 0.95)) -> Color:
	return ACCENTS.get(normalize(character_id), fallback) as Color
