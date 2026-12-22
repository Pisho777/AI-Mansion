shader_type spatial;
// Clothes. UV is in metres (around, along), so a pattern keeps its size on every piece.
render_mode cull_disabled, diffuse_lambert, specular_disabled;
#include "res://shaders/chibi/chibi_cel.gdshaderinc"

uniform vec3 base_color : source_color = vec3(0.8);
uniform vec3 pattern_color : source_color = vec3(1.0);
uniform int pattern = 0; // CharacterAssembler.PATTERNS
uniform float metallic_look : hint_range(0.0, 1.0) = 0.0;

// Antialiased stripe: 1 inside a band of `width` (share of the period).
float band(float x, float width) {
	float d = abs(fract(x) - 0.5) * 2.0;
	float w = fwidth(x) * 2.0 + 0.0001;
	return mix(smoothstep(width + w, width - w, d), width, smoothstep(0.5, 1.2, w));
}

vec3 fabric(vec3 col, vec2 uv) {
	if (pattern == 1) { // stripes
		return mix(col, pattern_color, band(uv.y / 0.030, 0.42));
	} else if (pattern == 2) { // plaid
		float a = band(uv.x / 0.050, 0.44), b = band(uv.y / 0.050, 0.44);
		vec3 dark = col * 0.62;
		col = mix(col, dark, (a + b) * 0.42);
		return mix(col, pattern_color, max(band(uv.x / 0.050 + 0.5, 0.07), band(uv.y / 0.050 + 0.5, 0.07)) * 0.75);
	} else if (pattern == 3) { // dots
		vec2 p = uv / 0.030;
		p.x += 0.5 * mod(floor(p.y), 2.0);
		float d = length(fract(p) - 0.5), w = fwidth(p.y) + 0.0001;
		return mix(col, pattern_color, smoothstep(0.24 + w, 0.24 - w, d) * (1.0 - smoothstep(0.5, 1.0, w)));
	} else if (pattern == 4) { // pinstripe
		return mix(col, pattern_color, band(uv.x / 0.016, 0.10) * 0.45);
	} else if (pattern == 5) { // knit: rows of small V
		vec2 p = vec2(uv.x / 0.0105, uv.y / 0.0085);
		float v = fract(p.y + abs(fract(p.x) - 0.5) * 1.1);
		float w = fwidth(p.y) + fwidth(p.x);
		float dark = smoothstep(0.55, 0.95, v) * 0.16 + (1.0 - smoothstep(0.0, 0.14, abs(fract(p.x) - 0.0))) * 0.10;
		return col * (1.0 - dark * (1.0 - smoothstep(0.4, 1.1, w)));
	} else if (pattern == 6) { // denim twill
		float t = band((uv.x + uv.y) / 0.0048, 0.45);
		return col * (0.93 + 0.13 * t);
	} else if (pattern == 7) { // straw weave
		vec2 p = uv / 0.012;
		float c = mod(floor(p.x) + floor(p.y), 2.0);
		float w = max(fwidth(p.x), fwidth(p.y));
		return col * mix(1.0, 0.90 + 0.14 * c, 1.0 - smoothstep(0.4, 1.1, w));
	}
	return col;
}

void fragment() {
	vec3 col = fabric(base_color, UV);
	if (!FRONT_FACING) {
		col *= 0.62; // lining
	}
	float fres = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 2.0);
	ALBEDO = mix(col, col * 1.35 + 0.08, metallic_look * (1.0 - fres));
	ROUGHNESS = 0.9;
}
