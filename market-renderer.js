import {W,H,map,roofs,sites,ceiling,groundAt} from './districts.js';
import {eye,dist} from './sunmarket.js';
import {Mesh,architecture,paintings} from './market-art.js';
import {operator} from './squads.js';

const vertex=`
attribute vec3 pos;
attribute vec2 uv;
attribute vec3 shade;
uniform vec3 origin;
uniform vec2 aim;
uniform vec2 focal;
uniform vec2 tilt;
varying vec2 tex;
varying vec3 color;
varying vec3 point;
varying float depth;
void main(){
    vec3 rel=pos-origin;
    float forward=dot(rel.xy,aim);
    float side=dot(rel.xy,vec2(-aim.y,aim.x));
    float vertical=rel.z*tilt.x-forward*tilt.y;
    depth=forward*tilt.x+rel.z*tilt.y;
    gl_Position=vec4(side*focal.x,vertical*focal.y,depth*1.00065-.06,depth);
    tex=uv;color=shade;point=pos;
}`;
const fragment=`
precision highp float;
uniform sampler2D atlas;
uniform sampler2D shadows;
uniform vec2 size;
uniform vec4 contacts[10];
varying vec2 tex;
varying vec3 color;
varying vec3 point;
varying float depth;
void main(){
    vec3 albedo=texture2D(atlas,tex).rgb*color;
    if(point.z<.04) {
        float occlusion=texture2D(shadows,point.xy/size).a;
        albedo*=mix(vec3(1.),vec3(.50,.43,.67),occlusion);
    }
    if(point.z<.025||abs(point.z-1.60)<.016){
        float amount=0.;
        for(int i=0;i<10;i++){
            vec3 v=point-contacts[i].xyz;
            float r=contacts[i].w;
            amount=max(amount,1.-smoothstep(.02,r,dot(v,v)));
        }
        albedo*=mix(vec3(1.),vec3(.36,.26,.49),amount);
    }
    float haze=smoothstep(3.,46.,depth);
    gl_FragColor=vec4(mix(albedo,vec3(.97,.54,.43),.47*haze),1.);
}`;
function shadowMap(){
    const el=document.createElement('canvas');el.width=el.height=2048;
    const c=el.getContext('2d');c.scale(2048/W,2048/H);
    c.fillStyle='#29152b';
    for(let i=0;i<map.length;i++){
        if(!map[i]&&!ceiling[i])continue;
        const x=i%W,y=i/W|0;
        const dx=roofs[i]*.74,dy=dx*.64;
        c.beginPath();
        c.moveTo(x,y);c.lineTo(x+1,y);c.lineTo(x+1,y+1);
        c.lineTo(x+1-dx,y+1+dy);c.lineTo(x-dx,y+1+dy);c.lineTo(x-dx,y+dy);
        c.fill();
    }
    return el;
}

export function scenery(el,facades,paving){
    const gl=el.getContext('webgl',{alpha:true,antialias:true,powerPreference:'high-performance'});
    if(!gl)throw new Error('WebGL is unavailable. Enable hardware acceleration in your browser.');
    const fixed=new Mesh(4100000),moving=new Mesh(850000);
    architecture(fixed);
    const program=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]){
        const shader=gl.createShader(type);
        gl.shaderSource(shader,source);gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program,shader);
    }
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    const uniform=name=>gl.getUniformLocation(program,name);
    const shadows=uniform('contacts[0]'),contacts=new Float32Array(40);
    const origin=uniform('origin'),aim=uniform('aim'),focal=uniform('focal'),tilt=uniform('tilt');
    gl.uniform2f(uniform('size'),W,H);
    function upload(name,index,img){
        gl.activeTexture(gl.TEXTURE0+index);
        gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        if(index===0){
            const ext=gl.getExtension('EXT_texture_filter_anisotropic');
            if(ext)gl.texParameterf(gl.TEXTURE_2D,ext.TEXTURE_MAX_ANISOTROPY_EXT,
                Math.min(4,gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
        }
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.uniform1i(uniform(name),index);
    }
    upload('atlas',0,paintings(facades,paving));
    upload('shadows',1,shadowMap());
    const locations=['pos','uv','shade'].map(name=>gl.getAttribLocation(program,name));
    for(const i of locations)gl.enableVertexAttribArray(i);
    const buildings=gl.createBuffer(),actors=gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER,buildings);
    gl.bufferData(gl.ARRAY_BUFFER,fixed.data.subarray(0,fixed.n),gl.STATIC_DRAW);
    const count=fixed.n/8;
    fixed.data=null;
    function paint(buffer,n,data){
        gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
        if(data)gl.bufferData(gl.ARRAY_BUFFER,data,gl.STREAM_DRAW);
        gl.vertexAttribPointer(locations[0],3,gl.FLOAT,false,32,0);
        gl.vertexAttribPointer(locations[1],2,gl.FLOAT,false,32,12);
        gl.vertexAttribPointer(locations[2],3,gl.FLOAT,false,32,20);
        gl.drawArrays(gl.TRIANGLES,0,n);
    }
    return (game,face,fov,time)=>{
        const p=game.view,angle=Math.atan(p.pitch||0);
        const dx=Math.cos(face),dy=Math.sin(face);
        gl.viewport(0,0,el.width,el.height);
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.uniform3f(origin,p.x,p.y,eye(p));
        gl.uniform2f(aim,dx,dy);
        gl.uniform2f(tilt,Math.cos(angle),Math.sin(angle));
        gl.uniform2f(focal,1/fov,el.width/(el.height*fov));
        for(const b of game.units){
            const i=b.id*4;
            contacts[i]=b.x-.06;
            contacts[i+1]=b.y+.04;
            contacts[i+2]=b===p?-2:groundAt(b);
            contacts[i+3]=b.hp ? .115:.35;
        }
        gl.uniform4fv(shadows,contacts);
        paint(buildings,count);
        const m=moving;
        m.n=0;
        for(const b of game.units){
            if(b===p||(b.x-p.x)*dx+(b.y-p.y)*dy< -1)continue;
            if(b===game.me&&dist(p,b)<.24&&time-b.fallAt<.2)continue;
            operator(m,b,time);
            if(b.hp){
                const z=eye(b)+.36;
                m.ring(b.x,b.y,z,0,.049,.063,b.team===game.team?0x69ffdc:0xff5256,4);
            }
        }
        for(const s of sites){
            const glow=game.lit===s?0xff5323:0xffc451;
            m.ring(s.x,s.y,.016,.41,.29,.23,0x563048,8);
            m.ring(s.x,s.y,.246,.33,.33,.045,glow,8);
            const z=.78+.038*Math.sin(time*2);
            m.ring(s.x,s.y,z-.42,0,.29,.42,glow,6);
            m.ring(s.x,s.y,z,.29,0,.42,0xffe8a4,6);
        }
        if(game.cloud&&dist(game.cloud,p)>1.52){
            for(let i=0;i<16;i++){
                const a=i*2.4;
                m.ring(game.cloud.x+Math.sin(a)*.99,game.cloud.y+Math.cos(a)*.99,game.cloud.z,.68,.46,1.73+.21*Math.cos(a+time),0xdbbada,7);
            }
        }
        paint(actors,m.n/8,m.data.subarray(0,m.n));
    };
}
