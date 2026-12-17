import {eye,clamp} from './market-physics.js';
import {preferences as pref} from './armory-settings.js';
import {impactTints} from './armory-effects.js';

// One transparent batch in the existing world depth buffer. Integer U
// selects a brush. Integer V carries opacity. The fractional parts are UVs.
const fragment=`
precision highp float;
uniform sampler2D powder;
varying vec2 tex;
varying vec3 color;
void main(){
    vec2 uv=fract(tex), q=uv*2.-1.;
    float brush=floor(tex.x),a=floor(tex.y)/255.;
    vec3 rgb=color;
    if(brush<7.){
        vec2 origin=vec2(mod(brush,4.),floor(brush*.25));
        vec4 sampleColor=texture2D(powder,(origin+.01+.98*uv)/vec2(4.,2.));
        a*=sampleColor.a;
        rgb*=sampleColor.rgb;
    }else if(brush<8.){
        float r=length(q);
        float angle=atan(q.y,q.x);
        float ridge=r+.043*sin(angle*5.+cos(angle*9.))+.028*cos(angle*13.);
        rgb=mix(vec3(.066,.038,.049),rgb,smoothstep(.25,.49,ridge));
        a*=1.-smoothstep(.44,.88,ridge);
    }else if(brush<9.){
        float r=length(q),angle=atan(q.y,q.x);
        float crack=abs(sin(angle*4.+.29*sin(angle*13.)+sin(r*28.)*.13)*r);
        a*=(1.-smoothstep(.74,1.,r))*(1.-smoothstep(.016,.058,crack));
    }else if(brush<10.){
        a*=1.-smoothstep(.035,.15,abs(length(q)-.77));
    }else if(brush<11.){
        a*=(1.-smoothstep(.0,1.,abs(q.y)))*smoothstep(.0,.75,uv.x);
    }else{
        float w=abs(q.x+.018*sin(23.*q.y));
        float ridge=length(vec2(q.x,q.y*1.13))+.039*sin(27.*q.x+5.*sin(13.*q.y));
        float split=(1.-smoothstep(.0,.044,w))*(1.-smoothstep(.38,1.,abs(q.y)));
        rgb=mix(vec3(.12,.057,.028),rgb,smoothstep(.21,.38,ridge)*(1.-split));
        a*=max(split,1.-smoothstep(.36,.66,ridge));
    }
    gl_FragColor=vec4(rgb*a,a);
}`;
const corners=[0,1,2,0,2,3];
function quad(m,o,u,v,brush,color,opacity){
    if(opacity<.004)return;
    m.reserve(48);
    const data=m.data,a=Math.round(255*Math.min(1,opacity));
    for(const k of corners){
        const x=k===0||k===3?-1:1,y=k<2?-1:1;
        data[m.n++]=o.x+u[0]*x+v[0]*y;
        data[m.n++]=o.y+u[1]*x+v[1]*y;
        data[m.n++]=o.z+u[2]*x+v[2]*y;
        data[m.n++]=brush+(x>0?.999:0);
        data[m.n++]=a+(y>0?.999:0);
        data[m.n++]=(color>>16)/255;
        data[m.n++]=((color>>8)&255)/255;
        data[m.n++]=(color&255)/255;
    }
}
function mark(m,o,t){
    const {nx:x,ny:y,nz:z,spin,kind}=o;
    const glass=kind==='glass',length=Math.hypot(x,y);
    const a=length?y/length:1,b=length?-x/length:0;
    const wood=kind==='wood',roll=wood?spin*.078-.245:spin;
    const c=Math.cos(roll)*o.radius,s=Math.sin(roll)*o.radius;
    const u=[a*c-b*z*s,b*c+a*z*s,-length*s],v=[-a*s-b*z*c,-b*s+a*z*c,-length*c];
    const pos={x:o.x+.0018*x,y:o.y+.0018*y,z:o.z+.0018*z};
    if(wood)for(let j=0;j<3;j++)v[j]*=1.53;
    quad(m,pos,u,v,glass?8:wood?11:7,impactTints[kind],Math.min(1,(o.end-t)/3));
}
function streak(m,a,b,p,w,tint,alpha){
    const x=(b.x-a.x)*.5,y=(b.y-a.y)*.5,z=(b.z-a.z)*.5;
    const dx=a.x-p.x,dy=a.y-p.y,dz=a.z-eye(p);
    const u=y*dz-z*dy,v=z*dx-x*dz,h=x*dy-y*dx;
    const k=w/(Math.hypot(u,v,h)||1);
    quad(m,{x:a.x+x,y:a.y+y,z:a.z+z},[x,y,z],[u*k,v*k,h*k],10,tint,alpha);
}
export function casings(m,effects,time,p){
    if(!pref.shells)return;
    for(const o of effects.brass){
        // The first-person rig handles ejection until the casing has cleared the camera.
        if(o.t>time||o.actor===p.id&&time-o.t<.33||Math.hypot(o.x-p.x,o.y-p.y)>9)continue;
        const c=Math.cos(o.angle),s=Math.sin(o.angle),fade=Math.min(1,(o.end-time)*2);
        const len=o.length*fade,r=o.r*fade;
        const pitch=o.rolling?0:Math.sin(o.angle*1.4)*.92,cp=Math.cos(pitch),sp=Math.sin(pitch);
        function pt(t,a){
            const u=r*Math.cos(a),v=r*Math.sin(a),l=t*len*cp-v*sp;
            return [o.x+c*l-u*s,o.y+s*l+u*c,o.z+t*len*sp+v*cp];
        }
        const n=pref.shells===2?7:4;
        for(let j=0;j<n;j++){
            const a=j*6.283/n,b=(j+1)*6.283/n;
            m.face(pt(-.5,a),pt(.5,a),pt(.5,b),pt(-.5,b),o.shotgun?0xbf3021:0xe6b25c,21);
            if(n>4)m.face(pt(-.53,a),pt(-.32,a),pt(-.32,b),pt(-.53,b),0xffce72,21);
        }
    }
}
export function effectPass(gl,link,vertex,buffer,bind,powder){
    const program=link(vertex,fragment),uniform=name=>gl.getUniformLocation(program,name);
    gl.useProgram(program);
    const origin=uniform('origin'),aim=uniform('aim'),focal=uniform('focal'),tilt=uniform('tilt');
    gl.activeTexture(gl.TEXTURE7);
    gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,powder);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.uniform1i(uniform('powder'),7);
    return (m,fx,p,t,dx,dy,angle,fov,aspect)=>{
        m.n=0;
        const z=eye(p),cos=Math.cos(angle),sin=Math.sin(angle);
        function sprite(o,r,a,k,color,alpha){
            const c=Math.cos(a)*r,s=Math.sin(a)*r;
            quad(m,o,[-dy*c-dx*sin*s,dx*c-dy*sin*s,cos*s],[dy*s-dx*sin*c,-dx*s-dy*sin*c,cos*c],k,color,alpha);
        }
        for(const o of fx.marks)if(pref.decals&&(o.x-p.x)*dx+(o.y-p.y)*dy>-.5)mark(m,o,t);
        const decalCount=m.n/8;
        for(const o of fx.chips){
            const age=t-o.t,f=age/(o.end-o.t);
            if(f>=1)continue;
            const color=impactTints[o.kind],liquid=o.kind==='water';
            if(o.dust){
                if(liquid)quad(m,o,[age,0,0],[0,age,0],9,color,1-f);
                else sprite({x:o.x+o.dx*age*.19,y:o.y+o.dy*age*.19,z:o.z+.24*age},.046+.145*f,o.spin,5,color,(1-f)*.48);
            }else{
                const pos={x:o.x+o.dx*age,y:o.y+o.dy*age,z:o.z+o.dz*age-4.9*age*age};
                if(o.kind==='metal'||o.kind==='wood'||liquid){
                    streak(m,{x:pos.x-o.dx*.024,y:pos.y-o.dy*.024,z:pos.z-(o.dz-9.8*age)*.024},pos,p,.006,color,1-f);
                }else sprite(pos,.016,o.spin+age*6,6,color,1-f);
            }
        }
        for(const b of fx.bursts){
            if(b.actor===p.id)continue;
            const age=t-b.t,k=b.power*pref.intensity*.01*(pref.reduced?.39:1);
            if(age<.085&&k)sprite(b,.21+.11*k,b.spin,b.variant,0xffde8d,2.1*k*(1-age/.085));
            sprite({...b,z:b.z+age*.32},.063+age*.39,b.spin,5,0xf8dab5,.31*(1-age/.4)*b.power);
        }
        if(pref.tracers)for(const o of fx.rays){
            const age=t-o.t,f=clamp(age/o.duration,0,1),fade=1-clamp((age-o.duration)/.04,0,1);
            if(!fade||f<=0)continue;
            const point=k=>({x:o.ax+(o.x-o.ax)*k,y:o.ay+(o.y-o.ay)*k,z:o.az+(o.z-o.az)*k});
            const a=point(Math.max(0,f-.37)),b=point(f);
            const width=.005+.0008*Math.min(18,Math.hypot(b.x-p.x,b.y-p.y));
            const strength=fade*Math.min(1,.38+o.power*.58);
            streak(m,a,b,p,width*3.6,0xff9336,strength*.32);
            streak(m,a,b,p,width,0xffedb2,strength);
        }
        if(!m.n)return;
        gl.useProgram(program);
        gl.uniform3f(origin,p.x,p.y,z);gl.uniform2f(aim,dx,dy);
        gl.uniform2f(tilt,cos,sin);gl.uniform2f(focal,1/fov,aspect/fov);
        bind(buffer,m.data.subarray(0,m.n));
        gl.depthMask(false);
        gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        if(decalCount){
            gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(-.6,-1);
            gl.drawArrays(gl.TRIANGLES,0,decalCount);
            gl.disable(gl.POLYGON_OFFSET_FILL);
        }
        gl.drawArrays(gl.TRIANGLES,decalCount,m.n/8-decalCount);
        gl.depthMask(true);gl.disable(gl.BLEND);
    };
}
