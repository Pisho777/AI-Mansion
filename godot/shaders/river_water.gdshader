// Running water (VIS-RIVER-01). The mesh is a ribbon laid along the river, and everything
// is computed in river space: UV.x = metres across, UV.y = metres downstream. That is what
// makes the texture turn with every bend. RiverCourse bakes the current into the vertices
// (it already flows around the rocks), and the shader only carries foam and ripples along it.
//   CUSTOM0 = current across, current downstream (m/s), foam, water depth (m)
//   CUSTOM1 = metres to the nearest impact of a fall, fall progress 0..1, seconds of fall, rock wave
shader_type spatial;
render_mode blend_mix, depth_draw_always, cull_disabled, diffuse_burley, specular_schlick_ggx;

#include "res://shaders/water_foam.gdshaderinc"

uniform vec3 shallow_color : source_color = vec3(0.36, 0.76, 0.74);
uniform vec3 deep_color : source_color = vec3(0.05, 0.34, 0.45);
uniform vec3 foam_color : source_color = vec3(0.95, 0.99, 1.0);
uniform float cycle = 1.5; // seconds a patch of texture rides the current before it is renewed

varying vec2 v_p;
varying vec4 v_flow;
varying vec4 v_extra;

// The water breathes against the banks: a slow swell that runs downstream along the shore.
float shore_swell(vec2 p) {
	return 0.034 * sin(TIME * 1.9 - p.y * 1.25 + clamp(p.x, -1.0, 1.0) * 1.1) + 0.018 * sin(TIME * 3.1 + p.y * 2.3 + p.x);
}

// Waves that run away from the foot of a fall.
float impact_waves(vec2 p, float d) {
	float warp = (vnoise(p * 0.9) - 0.5) * 1.6;
	return (sin((d + warp * 0.35) * 7.5 - TIME * 7.0) * 0.6 + sin((d - warp * 0.2) * 12.0 - TIME * 10.0) * 0.4)
		* exp(-d / 2.5) * smoothstep(0.0, 0.25, d);
}

float swell(vec2 p, vec4 flow, vec4 extra) {
	float near_shore = exp(-max(flow.w, 0.0) / 0.28);
	float h = shore_swell(p) * mix(0.35, 1.0, near_shore);
	h += impact_waves(p, extra.x) * 0.13;
	h += extra.w * 0.35 * sin(TIME * 4.2 + p.y * 3.0 + p.x * 4.0);
	return h * (1.0 - smoothstep(0.0, 0.12, extra.y));
}

void vertex() {
	v_p = UV;
	v_flow = CUSTOM0;
	v_extra = CUSTOM1;
	VERTEX.y += swell(UV, CUSTOM0, CUSTOM1);
	if (CUSTOM1.y > 0.0) {
		float n = vnoise(vec2(UV.x * 3.2, CUSTOM1.z * 6.0 - TIME * 5.0)) - 0.5;
		VERTEX += NORMAL * n * 0.16 * smoothstep(0.0, 0.4, CUSTOM1.y);
	}
}

// Small ripples: long along the current, short across it.
float ripples(vec2 p) {
	return vnoise(p * vec2(4.6, 2.3)) * 0.6 + vnoise(p * vec2(9.5, 5.2) + 9.0) * 0.4;
}

void fragment() {
	vec2 p = v_p;
	vec2 vel = v_flow.xy;
	float speed = length(vel);
	float falling = smoothstep(0.0, 0.10, v_extra.y);

	// Two copies of the pattern ride the current and take turns.
	float c0 = fract(TIME / cycle);
	float c1 = fract(TIME / cycle + 0.5);
	vec2 p0 = p - vel * (c0 - 0.5) * cycle;
	vec2 p1 = p - vel * (c1 - 0.5) * cycle + vec2(3.7, 8.3);
	float w = abs(c0 * 2.0 - 1.0);
	vec2 squash = vec2(1.0, 0.62);
	float pattern = mix(foam_pattern(p0 * squash), foam_pattern(p1 * squash), w);
	float rip = mix(ripples(p0), ripples(p1), w);
	// Current lines: thin threads that show where the water is going.
	float th = mix(vnoise(p0 * vec2(11.0, 0.7)), vnoise(p1 * vec2(11.0, 0.7)), w);
	float thread = smoothstep(0.70, 0.88, th) * smoothstep(0.35, 1.1, speed);

	// The shoreline moves with the swell.
	float level = shore_swell(p) * 1.25;
	float depth = v_flow.w + level * (1.0 - falling);
	float lap = exp(-max(depth, 0.0) / 0.045);
	float second = exp(-pow((depth - 0.15 - 0.07 * sin(TIME * 0.95 - p.y * 0.9)) / 0.035, 2.0));

	float ring = impact_waves(p, v_extra.x);
	float cover = clamp(v_flow.z + lap * 0.62 + second * 0.26 + thread * 0.16 + smoothstep(0.05, 0.6, ring) * 0.62, 0.0, 1.2);
	float lvl = pattern - (0.80 - cover * 0.60);
	float foam = smoothstep(-0.02, 0.24, lvl) * 0.55 + smoothstep(0.12, 0.38, lvl) * 0.45;

	// Colour by depth, with the crests a little lighter.
	float deep = 1.0 - exp(-max(depth, 0.0) * 2.4);
	vec3 col = mix(shallow_color, deep_color, deep);
	col = mix(col, shallow_color * 1.12, clamp((rip - 0.5) * 0.9 + ring * 0.35, 0.0, 0.6));
	col = mix(col, foam_color, thread * 0.26);
	float a = mix(0.38, 0.90, deep) * smoothstep(-0.005, 0.02, depth);

	// Falling water: threads that stretch as they speed up, white where they break.
	if (falling > 0.001) {
		float run = v_extra.z * 7.0 - TIME * 4.4;
		float f1 = vnoise(vec2(p.x * 9.0, run)) * 0.55 + vnoise(vec2(p.x * 21.0 + 5.0, run * 1.8)) * 0.45;
		float white = smoothstep(0.40, 0.72, f1 + v_extra.y * 0.14);
		white = max(white, smoothstep(0.70, 1.0, v_extra.y + (f1 - 0.5) * 0.45));
		col = mix(col, mix(vec3(0.42, 0.78, 0.86), foam_color, white), falling);
		foam = mix(foam, white, falling);
		a = mix(a, clamp(0.70 + white * 0.5, 0.0, 1.0), falling);
	}
	col = mix(col, foam_color * mix(0.86, 1.0, pattern), foam);

	// Relief of ripples, waves and foam, from the height itself.
	float h = rip * 0.020 * (0.35 + min(speed, 1.6)) + swell(p, v_flow, v_extra) + foam * 0.014;
	vec3 dpx = dFdx(VERTEX);
	vec3 dpy = dFdy(VERTEX);
	vec3 r1 = cross(dpy, NORMAL);
	vec3 r2 = cross(NORMAL, dpx);
	float det = dot(dpx, r1);
	vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
	NORMAL = normalize(abs(det) * NORMAL - grad * (1.0 - falling));

	ALBEDO = col;
	ROUGHNESS = mix(0.12, 0.8, foam);
	SPECULAR = mix(0.5, 0.12, foam);
	ALPHA = clamp(max(a, foam * smoothstep(-0.01, 0.01, depth + falling)), 0.0, 1.0);
}
