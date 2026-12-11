// Small wild flowers scattered in the lawn (VIS-B). Same wind field as the grass so
// flowers and blades move together. Vertex COLOR = albedo, UV.y = height ratio.
shader_type spatial;
render_mode cull_disabled, diffuse_burley;

global uniform vec2 wind_direction;
global uniform float wind_strength;
global uniform float wind_speed;

uniform float bend_amount = 0.10;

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

void vertex() {
	float h = UV.y;
	vec3 world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec2 dir = normalize(wind_direction + vec2(0.0001));
	float t = TIME * wind_speed;
	float gust = smoothstep(0.15, 0.95, value_noise(world.xz * 0.06 - dir * t * 0.45));
	float nod = sin(t * 1.7 + INSTANCE_CUSTOM.b * 6.2831) * 0.5 + 0.5;
	float bend = wind_strength * (0.2 + 0.8 * gust + nod * 0.25);
	vec3 offset_world = vec3(dir.x, 0.0, dir.y) * bend * bend_amount * h * h;
	float s2 = max(0.0001, dot(MODEL_MATRIX[0].xyz, MODEL_MATRIX[0].xyz));
	VERTEX += (vec4(offset_world, 0.0) * MODEL_MATRIX).xyz / s2;
	NORMAL = normalize(mix(NORMAL, vec3(0.0, 1.0, 0.0), 0.6));
}

void fragment() {
	ALBEDO = COLOR.rgb;
	ROUGHNESS = 0.75;
	SPECULAR = 0.2;
	BACKLIGHT = COLOR.rgb * 0.25;
}
