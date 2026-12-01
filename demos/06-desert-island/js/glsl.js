// Shared GLSL snippets: noise, hand-painted sky + 2D clouds + moon and stars, shore waves, rain ripples.
// All colours/luminances entering the shaders are pre-exposed (lighting/units-exposure.md section 5).

export const COMMON = /* glsl */`
#ifndef PI
#define PI 3.141592653589793
#endif
uniform float uTime;
uniform sampler2D uNoise;      // tiling RGBA noise 256², mipmapped
uniform float uClay;
float hash11(float p){ p = fract(p*.1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3 += dot(p3, p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
// hand-written smoothstep: correct even when a > b (built-in smoothstep is undefined for reversed edges — real GPUs may return NaN)
float ss(float a, float b, float x){ float t = clamp((x - a)/(b - a), 0., 1.); return t*t*(3. - 2.*t); }
float ssd(float a, float b, float x){ return 1.0 - smoothstep(b, a, x); } // smoothstep with a > b (safe on real GPUs)
vec4 nz(vec2 p){ return texture(uNoise, p); }
float ign(vec2 px){ return fract(52.9829189*fract(dot(px, vec2(.06711056,.00583715)))); }
`;

export const SKY = /* glsl */`
uniform vec3 uSunDir, uMoonDir;
uniform vec3 uZen, uMid, uHor, uZenA, uMidA, uHorA;
uniform float uBelt;
uniform vec3 uSunDisc, uSunHalo, uMoonDisc, uMoonHalo;
uniform float uStars;
uniform float uCover, uCloudDark;
uniform vec3 uCloudLit, uCloudAmb;
uniform vec2 uCloudOff;
uniform float uFlash;
uniform vec3 uFlashDir;
uniform vec3 uFlashCol;

vec3 skyGrad(vec3 rd){
  float hy = max(rd.y + 0.02, 0.);
  float w = pow(clamp(dot(normalize(rd.xz + 1e-5), normalize(uSunDir.xz + 1e-5))*.5 + .5, 0., 1.), 2.2);
  vec3 hor = mix(uHorA, uHor, w);
  vec3 mid = mix(uMidA, uMid, w*w);
  vec3 zen = mix(uZenA, uZen, w);
  vec3 c = mix(hor, mid, ss(0., .10, hy));
  c = mix(c, zen, ss(.06, .65, hy));
  // Dawn: grey-blue band (Earth's shadow) near the horizon opposite the sun
  c = mix(c, uZenA*1.35 + uMidA*0.25, uBelt*(1. - w)*(1. - ss(0.0, 0.05, hy))*0.85);
  float m = max(dot(rd, uSunDir), 0.);
  c += uSunHalo*(.10*pow(m, 5.) + .30*pow(m, 48.));
  float mm = max(dot(rd, uMoonDir), 0.);
  c += uMoonHalo*(.05*pow(mm, 12.) + .25*pow(mm, 220.));
  // lightning: the sky flashes around the bolt direction
  float fm = max(dot(rd, uFlashDir), 0.);
  c += uFlashCol*uFlash*(0.12 + 1.1*pow(fm, 6.));
  return c;
}

// Multi-layer 2D clouds on a high plane; mipmaps handle sparkle at the horizon. Returns rgb (lit) + a (coverage).
vec4 clouds(vec3 rd, float lod){
  if (rd.y <= 0.0) return vec4(0.);
  float k = 1. / (rd.y + 0.035);
  vec2 p = rd.xz*k;
  float far = 1. - ss(0.02, 0.25, rd.y);     // near the horizon: sparse cloud detail, soft edges
  vec2 q = p*0.11 + uCloudOff;
  float n = nz(q).r*0.62 + nz(q*2.7 + vec2(.31,.17) + uCloudOff*0.6).g*0.28 + nz(q*7.3 - uCloudOff*0.3).a*0.10*(1.-far);
  n = (n - 0.5)*1.9 + 0.5;
  float cov = uCover;
  float edge = mix(0.10, 0.28, far);
  float dens = ss(1.0 - cov - edge*0.5, 1.0 - cov + edge, n + 0.12*cov);
  dens = clamp(dens*(0.55 + 0.45*ss(0.0, 0.25, cov)) + ss(0.75, 1.0, cov)*0.9, 0., 1.);
  float thick = clamp((n - (1. - cov))*2.2 + cov*0.6, 0., 1.);
  // lighting: sun part (high sun lights the tops; low sun lights the cloud bases) + sky light; thick clouds have dark bases
  float mu = max(dot(rd, uSunDir), 0.);
  vec3 lit = uCloudLit*(0.55 + 0.45*(1. - thick)) * (1. + 2.2*pow(mu, 10.)*(1. - dens*0.7));
  vec3 amb = uCloudAmb*(1. - 0.65*thick*uCloudDark);
  vec3 col = amb + lit*(1. - 0.8*uCloudDark*thick);
  col *= mix(1., 0.55 + 0.9*clamp((n - 0.2)*1.4, 0., 1.), ss(0.7, 1.0, cov)*(1. - far*0.6)); // overcast still has light and dark masses
  float fm = max(dot(rd, uFlashDir), 0.);
  col += uFlashCol*uFlash*(0.25 + 1.6*pow(fm, 4.))*(0.5 + 0.5*n);
  return vec4(col, dens);
}

vec3 starField(vec3 rd){
  if (uStars <= 0.001 || rd.y < 0.0) return vec3(0.);
  vec2 g = vec2(atan(rd.x, -rd.z), asin(clamp(rd.y, -1., 1.)))*180.;
  vec2 id = floor(g), f = fract(g) - .5;
  float h = hash12(id);
  vec2 o = hash22(id) - .5;
  float d = length(f - o*0.6);
  float b = pow(h, 30.)*3.5 + step(0.993, h)*0.25*h;
  float tw = 0.8 + 0.2*sin(uTime*(1.3 + h*3.) + h*40.);
  return vec3(0.85, 0.9, 1.0)*b*tw*ss(0.7, 0.0, d*2.4)*uStars*ss(0.02, 0.25, rd.y)*ss(0.993, 0.96, dot(rd, uMoonDir));
}

vec3 moonDisc(vec3 rd){
  float c = dot(rd, uMoonDir);
  float r = 0.0050;                         // angular radius ~0,29°
  float d = acos(clamp(c, -1., 1.));
  if (d > r*1.6) return vec3(0.);
  vec3 up = vec3(0.,1.,0.);
  vec3 ax = normalize(cross(uMoonDir, up)), ay = cross(ax, uMoonDir);
  vec2 uv = vec2(dot(rd - uMoonDir*c, ax), dot(rd - uMoonDir*c, ay))/r;
  float mar = nz(uv*0.18 + 0.4).r;           // lunar maria (dark patches)
  float shade = 0.72 + 0.28*ss(0.55, 0.35, mar);
  float limb = sqrt(max(0., 1. - dot(uv, uv)));
  return uMoonDisc*shade*(0.75 + 0.25*limb)*ss(1.0, 0.92, length(uv));
}
`;

// Shore waves: phase bands run shoreward, steepen, then break into foam lines; water runs up the sand and recedes; wet sand is a function of t.
export const SHORE = /* glsl */`
uniform sampler2D uShore;   // r: terrain height (m), g: signed distance to shore (m, + is water), b: along-shore coordinate [0,1)
uniform vec2 uShoreC;
uniform float uShoreS;
uniform float uSurf;        // shore wave height (m)
uniform float uSurfT;       // period (s)
uniform float uSurfPh;      // shore wave phase = ∫ 1/T dτ (integrated, no jump when the wind changes)
const float LAM = 11.0;     // wavelength of the wave band in shallow water (m)

vec4 shoreAt(vec2 xz){
  vec2 uv = (xz - uShoreC)/uShoreS + .5;
  vec4 s = texture(uShore, uv);
  float out_ = max(max(-uv.x, uv.x - 1.), max(-uv.y, uv.y - 1.));
  if (out_ > 0.) s = vec4(-30., 40., 0., 0.);
  return s;
}
float waveH(float k){ return 0.62 + 0.76*hash11(k*7.13 + 3.1); }
float shorePhase(float d, float a){
  return uSurfPh + d/LAM + a*7.0 + 0.22*sin(a*6.2832*5.) + 0.10*sin(a*6.2832*13. + 1.3);
}
// d >= 0 (water side): x = surface rise (m), y = foam, z = dη/dd. wmin = narrowest front the mesh can draw (m).
// Round 4 (user: "in a storm the surf near the beach looks like sharp stakes sticking out of the sea"): crests were
// split into ~9 m segments along the shore, rose to ~2.9 m and had a 0.75 m front face, narrower than the sea mesh
// spacing (~1 m at 40 m), so single vertices shot up into spikes. Now: long continuous crests (slow, shallow variation
// along the shore), lower shoaling growth and a height cap, a front face never narrower than ~2 mesh cells, and a
// rounded top (the crest spills into foam instead of rising to a point).
vec3 shoreWave(float d, float a, float wmin){
  if (d > 34.0) return vec3(0.);
  float ph = shorePhase(d, a);
  float k = floor(ph + 0.5);
  float del = (ph - k)*LAM;                    // > 0: seaward side of the crest
  float H = uSurf*waveH(k)*(0.78 + 0.22*sin(a*6.2832*3. + k*2.1))*(0.88 + 0.12*sin(a*6.2832 + k));
  H = H/(1. + 0.28*H);                         // soft cap: storm crests stay big but rounded
  float dB = 2.2 + 3.2*uSurf;                  // breaking point: waves break where the depth is ~0.8 H
  float grow = ss(34., 10., d)*(1. + 0.3*ss(dB + 7., dB + 0.5, d));
  float brk = 1. - ss(dB - 0.4, dB + 1.0, d);
  float amp = mix(grow, 0.55*clamp(d/dB, 0., 1.), brk);
  float wf = max(mix(2.6, 1.1, ss(dB + 8., dB, d)), wmin);  // the front steepens toward the shallows, within what the mesh can draw
  float wb = max(3.0, 1.6*wf);
  float sh = del < 0. ? exp(-(del*del)/(wf*wf)) : exp(-(del*del)/(wb*wb));
  float dsh = del < 0. ? -2.*del/(wf*wf)*sh : -2.*del/(wb*wb)*sh;
  float top = 1. - 0.25*sh*sh;                 // flatten the very top: rounded, not pointed
  float eta = H*amp*(sh*top - 0.18);
  float foam = brk*(exp(-del*del/0.5)*1.2 + (del > -0.3 ? exp(-max(del, 0.)/2.6) : 0.)*0.75);
  foam += (1. - brk)*ss(dB + 3., dB, d)*exp(-del*del/0.35)*0.6; // crest about to break turns white
  foam *= ss(0.12, 0.45, uSurf*waveH(k));
  return vec3(eta, foam, H*amp*dsh*(1. - 0.5*sh*sh));
}
// d < 0 (sand side), e = -d: x = water cover (0–1), y = swash-edge foam, z = wet gloss (water film), w = dark wet sand
vec4 swash(float e, float a){
  float T = uSurfT;
  float ph0 = shorePhase(0., a) + 0.12;
  float k0 = floor(ph0);
  float tau = fract(ph0)*T;
  float tm = 0.40*T;
  float Rm = uSurf*2.6;
  float cov = 0., foam = 0., wet = 0.;
  for (int j = 0; j < 3; j++){
    float kj = k0 - float(j);
    float tj = tau + float(j)*T;
    float R = uSurf*(1.5 + 1.9*waveH(kj + 11.0))*(0.8 + 0.4*sin(a*6.2832*4. + kj*1.7));
    float x = tj/tm;
    float s = x < 2. ? R*(2.*x - x*x) : -1.;
    if (j == 0 || x < 2.){
      float c = ss(-0.02, 0.22, s - e);
      cov = max(cov, c);
      float up = x < 1. ? 1. : 0.45*(2. - x);
      foam = max(foam, exp(-((s - e)/0.32)*((s - e)/0.32))*up*ss(0.0, 0.3, R - e) + c*0.35*(1. - x*0.5));
    }
    if (R > e){
      float tl = tm*(1. + sqrt(max(0., 1. - e/R)));
      float ta = tm*(1. - sqrt(max(0., 1. - e/R)));
      float w = tj < ta ? 0. : (tj < tl ? 1. : exp(-(tj - tl)/5.0));
      wet = max(wet, w);
    }
  }
  float wetLong = 1. - ss(Rm*0.75, Rm*1.55, e);
  return vec4(cov, foam, wet, wetLong);
}
`;

// Rain ripples: rings expanding in each grid cell, a function of t. Returns a normal perturbation (xz).
export const RIPPLE = /* glsl */`
vec2 ripple1(vec2 p, float t, float cell, float seed){
  vec2 g = p/cell; vec2 id = floor(g); vec2 f = fract(g);
  vec2 h = hash22(id + seed);
  vec2 c = 0.2 + 0.6*h;
  float age = fract(t*1.4 + h.x*7.3 + seed);
  vec2 dv = (f - c)*cell; float d = length(dv) + 1e-4;
  float r = age*0.30;
  float x = (d - r)/0.035;
  float ring = sin(x*2.4)*exp(-x*x*0.5)*(1. - age)*(1. - age);
  return dv/d*ring;
}
vec2 rainRipple(vec2 p, float t, float amt){
  if (amt < 0.01) return vec2(0.);
  return (ripple1(p, t, 0.55, 0.) + ripple1(p + 0.27, t + 0.37, 0.43, 3.7)*step(0.4, amt))*amt;
}
`;
