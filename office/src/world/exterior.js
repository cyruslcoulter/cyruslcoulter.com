import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import { CLOUDS } from '../weather/clouds.js';

// Keep the analytic scattering from Three Sky. Replace its fixed-direction
// cloud plane with wind-driven layers in metres relative to the office.
const atmosphere = `
    float e = max(0., direction.y);
    float day = 1.-uNight;
    float twilight = (1.-smoothstep(0.,.22,abs(vSunDirection.y))) * day;
    float toward = pow(max(0.,cosTheta),4.);
    vec3 horizon = mix(uHazeColor,uSunHazeColor,toward*day);
    vec3 sky = min(texColor*.34, vec3(14.));
    sky = mix(sky, vec3(.19,.29,.49)+vec3(1.,.48,.17)*toward,twilight*.54);
    vec3 urban = mix(vec3(.007,.012,.028),uHazeColor,exp(-5.*e));
    float moon = max(0.,-cosTheta);
    urban += vec3(.65,.77,1.)*(pow(moon,160.)*.09+smoothstep(.999966,.99999,moon)*2.);
    vec2 cell = vec2(phi,theta)*168.;
    float stars = texture2D(uField,(floor(cell)+.5)/128.).r;
    float core = 1.-smoothstep(.05,.31,length(fract(cell)-.5));
    urban += vec3(.16)*core*step(.998,stars)*smoothstep(.16,.61,e);
    sky = mix(sky,urban,uNight);
    // Perspective projection to a curved cloud deck. A high veil moves at
    // a different rate. Fine scale billows soften the shared shadow field.
    float h = max(60.,uBase-cameraPosition.y);
    vec2 ray = direction.xz / sqrt(e*e+h/3185000.);
    vec2 p = ray*h-uDrift;
    float body = massAt(p);
    float detail = fbm(p/320., time*.002);
    // A thicker, sheared upper lobe seen beyond the underside. Trace
    // along the sun for self-shading on the exposed edge of the bank.
    vec2 upper = p + ray*min(142.,.11*h) - uDrift*.013;
    float top = massAt(upper)+noise(upper/268.)*.17;
    float occlusion = massAt(p+vSunDirection.xz*232.);
    float depth = max(body+detail*.168,top-.108)+uCloud-.972;
    float veil = smoothstep(.03,.67,noise((ray*(h+2400.)-uDrift*1.6)*vec2(.00041,.0013)));
    float alpha = (1.-exp(-max(0.,depth)*8.))*smoothstep(.1,.34,uCloud);
    alpha = max(alpha, .95*smoothstep(.77,1.,uCloud));
    alpha *= 1.-uCloudOn;            // the volumetric pass draws the clouds instead
    float edge = 4.*alpha*(1.-alpha);
    float shade = clamp(1.14-depth*.69+.16*detail+.17*noise(p/185.)-.37*occlusion,.25,1.1);
    vec3 rim = mix(vec3(1.2,1.27,1.38),vec3(1.95,.92,.43),twilight);
    vec3 vapour = mix(uHazeColor,rim*uEnergy,.46)*(.42+shade*.75);
    vapour += rim*edge*toward*.33*uEnergy;
    vapour += vec3(.45,.62,1.) * uFlash * (.08 + .72*pow(max(0.,dot(direction,uStrike)),8.));
    sky = mix(sky,vapour,max(alpha,veil*.33*uCloud));
    if (uCloudOn > .5) {
        vec4 vc = texture2D(uCloudTex, gl_FragCoord.xy / uCloudRes);
        sky = sky*(1.-vc.a) + vc.rgb;
    }
    float fade = smoothstep(.0,.14+uMist*.18,e) * (1.-uMist*.76);
    gl_FragColor = vec4(mix(horizon,sky,fade),1.);
`;

export class Exterior {
    constructor(scene, sunDirection) {
        this.scene = scene;
        this.group = new THREE.Group();
        this.group.name = 'Exterior';
        scene.add(this.group);
        const sky = this.sky = new Sky();
        sky.name = 'Sky';
        sky.scale.setScalar(15000);
        sky.userData.noAO = true;
        this.group.add(sky);
        const u = sky.material.uniforms;
        u.rayleigh.value = 1.22;
        u.mieDirectionalG.value = .81;
        u.sunPosition.value.copy(sunDirection);
        Object.assign(u,{ uFlash:{value:0}, uStrike:{value:new THREE.Vector3(0,.2,-1)},
            uMist:{value:0}, uEnergy:{value:1},
            uCloudOn:{value:0}, uCloudTex:{value:null}, uCloudRes:{value:new THREE.Vector2(1,1)} });
        sky.material.fragmentShader = sky.material.fragmentShader
            .replace('void main() {', CLOUDS + `
                uniform float uNight, uMist, uEnergy, uFlash, uCloudOn;
                uniform sampler2D uCloudTex;
                uniform vec2 uCloudRes;
                uniform vec3 uHazeColor, uSunHazeColor, uStrike;
                void main() {`)
            .replace(/\/\/ Clouds[\s\S]*?gl_FragColor = vec4\( texColor, 1\.0 \);/, atmosphere);
    }

    setConditions(s, city, strike) {
        const u = this.sky.material.uniforms;
        for (const key of ['uField','uCloud','uBase','uDrift','uHazeColor','uSunHazeColor','uNight']) u[key] = city[key];
        u.sunPosition.value.copy(city.uSunDir.value);
        u.turbidity.value = 1.9 + 3*s.humidity;
        u.mieCoefficient.value = .002 + .004*s.humidity;
        u.time.value = s.elapsed;
        u.uMist.value = Math.min(1, s.fog+.32*s.rain+.28*s.flakes);
        u.uEnergy.value = s.energy;
        u.uFlash.value = s.flash;
        if (strike) u.uStrike.value.set(strike.x,.26,strike.z).normalize();
    }

    dispose() {
        this.sky.geometry.dispose();
        this.sky.material.dispose();
        this.scene.remove(this.group);
    }
}
