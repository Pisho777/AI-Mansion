// Fountain water surface (VIS-E): painted, not realistic. Slow ripples move the light
// over the basin, soft rings spread from where the jets fall, the edge foams a little
// and small glints sparkle in the sun. Works on any flat water mesh (UV not needed).
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_back, diffuse_burley, specular_schlick_ggx;

uniform vec3 shallow_color : source_color = vec3(0.47, 0.86, 0.92);
uniform vec3 deep_color : source_color = vec3(0.16, 0.50, 0.66);
uniform vec3 foam_color : source_color = vec3(0.95, 0.99, 1.0);
uniform float alpha = 0.86;
// Radius of the basin in model space (half the mesh AABB), for the edge foam.
uniform float basin_radius = 1.6;
// Where the falling water hits, in model space (0 = centre), and its ring radius.
uniform float ring_radius = 1.0;
uniform float ripple_speed = 1.0;

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float value_noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

varying vec2 v_local;

void vertex() {
	v_local = VERTEX.xz;
	float t = TIME * ripple_speed;
	float r = length(VERTEX.xz);
	VERTEX.y += sin(r * 9.0 - t * 4.0) * 0.006 * smoothstep(basin_radius, basin_radius * 0.5, r);
}

void fragment() {
	float t = TIME * ripple_speed;
	vec2 p = v_local;
	float r = length(p);
	// Two layers of drifting noise give the moving caustic-like light bands.
	float n1 = value_noise(p * 2.6 + vec2(t * 0.35, t * 0.21));
	float n2 = value_noise(p * 4.1 - vec2(t * 0.27, -t * 0.31));
	float bands = smoothstep(0.55, 0.85, (n1 + n2) * 0.5 + 0.18);
	// Rings travelling outwards from where the jets land.
	float rings = sin((r - ring_radius) * 18.0 - t * 5.0) * 0.5 + 0.5;
	rings *= smoothstep(0.55, 0.0, abs(r - ring_radius)) * 0.6;
	float centre_rings = (sin(r * 16.0 - t * 4.2) * 0.5 + 0.5) * smoothstep(0.6, 0.0, r) * 0.45;
	// Foam at the rim.
	float rim = smoothstep(basin_radius * 0.86, basin_radius, r);
	vec3 col = mix(deep_color, shallow_color, smoothstep(0.0, basin_radius, r) * 0.6 + n1 * 0.4);
	col = mix(col, foam_color, clamp(bands * 0.35 + rings * 0.5 + centre_rings + rim * 0.55, 0.0, 0.85));
	// Glints: sparse bright points that blink as the surface moves.
	float g = hash21(floor(p * 22.0) + floor(t * 3.0));
	float glint = step(0.985, g) * bands;
	ALBEDO = col;
	EMISSION = foam_color * glint * 0.9;
	ROUGHNESS = 0.08;
	METALLIC = 0.0;
	SPECULAR = 0.7;
	ALPHA = mix(alpha, 1.0, rim * 0.5);
	NORMAL_MAP = normalize(vec3(n1 - n2, n2 - n1, 2.0)) * 0.5 + 0.5;
	NORMAL_MAP_DEPTH = 0.6;
}
