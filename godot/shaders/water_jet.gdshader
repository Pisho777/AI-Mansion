// Falling water of the fountain jets, plumes and curtains (VIS-E, redone in VIS-EXT-01):
// threads of water that stretch and speed up as they fall, tear into gaps near the end
// and turn white where they hit. Uses model-space height, so no UVs are needed.
shader_type spatial;
render_mode blend_mix, depth_draw_opaque, cull_disabled, diffuse_burley, specular_schlick_ggx;

uniform vec3 water_color : source_color = vec3(0.50, 0.84, 0.92);
uniform vec3 streak_color : source_color = vec3(0.96, 1.0, 1.0);
uniform float alpha = 0.72;
uniform float flow_speed = 1.6;
// Model-space Y range of the jet, to run the streaks from top to bottom.
uniform float y_min = 0.0;
uniform float y_max = 1.0;
uniform float thicken = 0.012; // metres the jet swells towards its foot
uniform float threads = 5.0; // threads per radian around the axis
uniform float tear : hint_range(0.0, 1.0) = 0.15; // gaps, for thin curtains

varying vec3 v_local;

float hash21(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
		mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

void vertex() {
	v_local = VERTEX;
	float fall = 1.0 - clamp((VERTEX.y - y_min) / max(0.01, y_max - y_min), 0.0, 1.0);
	float wob = sin(TIME * 7.0 + VERTEX.y * 12.0 + VERTEX.x * 9.0) * 0.006 * (0.3 + fall);
	VERTEX += NORMAL * thicken * fall;
	VERTEX.x += wob;
	VERTEX.z += wob * 0.7;
}

void fragment() {
	float fall = 1.0 - clamp((v_local.y - y_min) / max(0.01, y_max - y_min), 0.0, 1.0);
	float ang = atan(v_local.z, v_local.x) * threads;
	// Falling water accelerates: equal times cover longer and longer stretches.
	float run = sqrt(fall + 0.02) * 6.0 - TIME * flow_speed * 2.2;
	float thread = vnoise(vec2(ang * 2.0, run)) * 0.6 + vnoise(vec2(ang * 5.0 + 20.0, run * 1.7)) * 0.4;
	float white = smoothstep(0.50, 0.78, thread + fall * 0.10);
	float foot = smoothstep(0.80, 1.0, fall + vnoise(vec2(ang * 3.0, TIME * 6.0)) * 0.12);
	white = clamp(white + foot, 0.0, 1.0);
	float gap = smoothstep(0.42, 0.22, thread) * tear * (0.4 + fall);
	ALBEDO = mix(water_color, streak_color, white);
	EMISSION = streak_color * white * 0.10;
	ROUGHNESS = 0.12;
	SPECULAR = 0.6;
	ALPHA = clamp(alpha * (0.70 + white * 0.45) - gap, 0.0, 1.0);
}
