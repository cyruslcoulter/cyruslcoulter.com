import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

/**
 * Sky dome: physically based Preetham sky with clouds by day, and a night sky with
 * stars and light-pollution glow near the horizon. The city itself lives in
 * src/city (Phase 2); this object only owns what is above the horizon.
 */
export class Exterior {
    constructor(scene, sunDirection) {
        this.scene = scene;
        this.group = new THREE.Group();
        this.group.name = 'Exterior';
        scene.add(this.group);

        const sky = new Sky();
        sky.name = 'Sky';
        sky.scale.setScalar(15000);
        const u = sky.material.uniforms;
        u.turbidity.value = 3.0;
        u.rayleigh.value = 1.05;
        u.mieCoefficient.value = 0.004;
        u.mieDirectionalG.value = 0.82;
        u.sunPosition.value.copy(sunDirection);
        if (u.cloudCoverage) {
            u.cloudCoverage.value = 0.3;
            u.cloudDensity.value = 0.42;
            u.cloudScale.value = 0.00014;
        }
        // Scale the analytic sky so its horizon radiance sits close to a sunlit white
        // wall, as it does outdoors; otherwise the sky reads ~7x too bright and the
        // aerial haze that has to match it washes out the whole city.
        u.uSkyScale = { value: 0.34 };
        sky.material.fragmentShader = sky.material.fragmentShader
            .replace('void main() {', 'uniform float uSkyScale;\nvoid main() {')
            .replace('gl_FragColor = vec4( texColor, 1.0 );', 'gl_FragColor = vec4( texColor * uSkyScale, 1.0 );');
        this.sky = sky;
        this.group.add(sky);

        // Night dome, faded in by night level over the dark Preetham sky.
        this.nightMat = new THREE.ShaderMaterial({
            uniforms: { uNight: { value: 0 }, uTime: { value: 0 } },
            side: THREE.BackSide, depthWrite: false, transparent: true,
            vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }',
            fragmentShader: `
                uniform float uNight, uTime; varying vec3 vDir;
                float h(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
                void main(){
                    float e = max(vDir.y, 0.0);
                    vec3 zen = vec3(0.004, 0.006, 0.014), hor = vec3(0.045, 0.036, 0.034);
                    vec3 c = mix(hor, zen, pow(e, 0.45));
                    c += vec3(0.07, 0.045, 0.025) * exp(-e * 22.0);
                    vec3 g = floor(vDir * 420.0);
                    float s = step(0.9965, h(g)) * smoothstep(0.05, 0.3, e) * (0.6 + 0.4 * sin(uTime * 2.0 + h(g + 1.0) * 40.0));
                    c += vec3(s) * 0.25;
                    gl_FragColor = vec4(c, uNight);
                }`,
        });
        const dome = new THREE.Mesh(new THREE.SphereGeometry(14000, 32, 16), this.nightMat);
        dome.name = 'NightSky';
        dome.renderOrder = -1;
        dome.frustumCulled = false;
        dome.visible = false;
        this.dome = dome;
        this.group.add(dome);
        this.group.traverse((o) => { o.userData.noAO = true; });
    }

    setSun(dir, night) {
        this.sky.material.uniforms.sunPosition.value.copy(dir);
        this.nightMat.uniforms.uNight.value = night;
        this.dome.visible = night > 0.01;
    }

    setClouds(cover) {
        const u = this.sky.material.uniforms;
        if (u.cloudCoverage) u.cloudCoverage.value = cover;
    }

    update(dt) {
        const u = this.sky.material.uniforms;
        if (u.time) u.time.value += dt;
        this.nightMat.uniforms.uTime.value += dt;
    }

    dispose() {
        this.sky.geometry.dispose();
        this.sky.material.dispose();
        this.dome.geometry.dispose();
        this.nightMat.dispose();
        this.scene.remove(this.group);
    }
}
