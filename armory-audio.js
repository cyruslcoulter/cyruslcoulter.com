import {cues} from './sound-cues.js';
import {eye,visible,dist} from './market-physics.js';
import {cell,ceiling} from './districts.js';

export const impactSounds={
    metal:'metal_light',wood:'plank_medium',glass:'glass_light',stone:'generic_light',
    brick:'mining',sand:'soft_medium',dirt:'soft_medium',water:'soft_medium',fabric:'soft_medium'
};

// One context, one compressed sound bank and two shared reflection buses.
// Source positions are in the map's horizontal XY, Z-up coordinate system.
export function armoryAudio(ctx){
    const master=ctx.createGain(),limiter=ctx.createDynamicsCompressor(),voices=new Set();
    limiter.threshold.value=-12;limiter.ratio.value=8;limiter.attack.value=.003;limiter.release.value=.15;
    master.gain.value=.68;
    master.connect(limiter).connect(ctx.destination);
    const reflections=(taps,cutoff)=>{
        const input=ctx.createBiquadFilter();
        input.frequency.value=cutoff;
        for(const [delay,level] of taps){
            const path=ctx.createDelay(),gain=ctx.createGain();
            path.delayTime.value=delay;gain.gain.value=level;
            input.connect(path).connect(gain).connect(master);
        }
        return input;
    };
    const hall=reflections([[.021,.33],[.041,.24],[.074,.17],[.115,.11],[.18,.06]],3200);
    const street=reflections([[.124,.128],[.269,.062]],2200);
    let bank,enabled=true;
    const ready=fetch('/weapon-audio.bin').then(r=>r.arrayBuffer()).then(b=>ctx.decodeAudioData(b))
        .then(buffer=>{bank=buffer;}).catch(error=>console.warn('Sound bank unavailable',error));
    function stop(){
        for(const v of voices)v.stop();
        voices.clear();
    }
    function play(view,key,origin,gain=1,ratio=1){
        if(!enabled||!bank||!cues[key]||voices.size>=54)return;
        const local=view===origin,d=local?0:dist(view,origin);
        if(d>39||d>12&&gain<.2||voices.size>=38&&!local)return;
        const z=origin.z??eye(origin),indoor=ceiling[cell(origin.x,origin.y)];
        const covered=d>1&&!visible(view,origin,z);
        const source=ctx.createBufferSource(),volume=ctx.createGain();
        source.buffer=bank;
        source.playbackRate.value=ratio*(.97+.06*Math.random());
        volume.gain.value=gain*(covered?.39:1);
        source.connect(volume);
        let last=volume;
        if(covered){
            const filter=ctx.createBiquadFilter();
            filter.frequency.value=810;
            last.connect(filter);last=filter;
        }
        if(d>.08){
            const pan=ctx.createPanner(),c=Math.cos(view.face),s=Math.sin(view.face);
            const dx=origin.x-view.x,dy=origin.y-view.y;
            pan.panningModel='equalpower';pan.distanceModel='inverse';
            pan.refDistance=1.6;pan.rolloffFactor=.72;
            pan.positionX.value=dy*c-dx*s;pan.positionY.value=z-eye(view);pan.positionZ.value=-(dx*c+dy*s);
            last.connect(pan);last=pan;
        }
        last.connect(master);
        last.connect(indoor?hall:street);
        const [start,duration]=cues[key];
        voices.add(source);
        source.onended=()=>{voices.delete(source);source.disconnect();};
        source.start(0,start,duration);
    }
    return {ready,play,stop,mute(value){enabled=!value;master.gain.value=value?0:.68;if(value)stop();}};
}
