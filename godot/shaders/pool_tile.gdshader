// Pool lining (ENV-POOL): small glazed tiles in world space, on floors, walls, steps
// and ledges alike (the face normal picks the projection), so a pool of any shape
// shows continuous tiles without UVs. Grout is a little lighter than the tiles; the
// tiles vary a touch in tone, like hand-laid mosaic. Cheap: one hash per pixel.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

uniform vec3 tile_a : source_color = vec3(0.16, 0.55, 0.70);
uniform vec3 tile_b : source_color = vec3(0.30, 0.68, 0.80);
uniform vec3 grout : source_color = vec3(0.80, 0.90, 0.92);
uniform float tile_size = 0.20;
uniform float grout_width : hint_range(0.0, 0.2) = 0.06;
// Lighter band on the top 30 cm of the walls (the waterline tiles).
uniform vec3 band_color : source_color = vec3(0.92, 0.94, 0.90);
instance uniform float band_top = 0.0;
instance uniform float band_height = 0.0;

varying vec3 v_world;
varying vec3 v_wnormal;

float th(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_wnormal = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 an = abs(v_wnormal);
	vec2 uv = an.y > 0.5 ? v_world.xz : (an.x > an.z ? v_world.zy : v_world.xy);
	vec2 g = uv / tile_size;
	vec2 cell = floor(g);
	vec2 f = fract(g);
	float edge = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
	float line = 1.0 - smoothstep(grout_width * 0.5, grout_width, edge);
	float h = th(cell);
	vec3 col = mix(tile_a, tile_b, h * 0.7);
	if (band_height > 0.0 && an.y < 0.5) {
		float band = smoothstep(band_top - band_height - 0.01, band_top - band_height + 0.01, v_world.y);
		col = mix(col, band_color * mix(0.95, 1.03, h), band);
	}
	col = mix(col, grout, line);
	ALBEDO = col;
	ROUGHNESS = mix(0.18, 0.7, line);
	SPECULAR = 0.55;
}
