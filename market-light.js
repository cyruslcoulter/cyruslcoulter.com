// A fixed late-afternoon sun keeps shadow directions stable when the
// spectator rotates. Height is monotone along a light ray.
const sun=`
const vec2 slope=vec2(.88,.61);
vec2 sunPlane(vec3 p){return p.xy+p.z*slope;}
`;
export const shadowVertex=`
attribute vec3 pos;
uniform vec3 atlasView;
${sun}
void main(){
    vec2 uv=(sunPlane(pos)-atlasView.xy)*atlasView.z;
    gl_Position=vec4(2.*uv-1.,1.-pos.z/7.,1.);
}`;
export const shadowFragment=`
precision highp float;
void main(){
    gl_FragColor=vec4(1.-gl_FragCoord.z,0.,0.,1.);
}`;
export const vertex=`
attribute vec3 pos;
attribute vec2 uv;
attribute vec3 shade;
uniform vec3 origin;
uniform vec2 aim,focal,tilt;
varying vec2 tex;
varying vec3 color,point;
varying float depth;
void main(){
    vec3 rel=pos-origin;
    float forward=dot(rel.xy,aim);
    float side=dot(rel.xy,vec2(-aim.y,aim.x));
    float vertical=rel.z*tilt.x-forward*tilt.y;
    depth=forward*tilt.x+rel.z*tilt.y;
    gl_Position=vec4(side*focal.x,vertical*focal.y,depth*1.002-.172,depth);
    tex=uv;color=shade;point=pos;
}`;
export const fragment=`
#extension GL_OES_standard_derivatives : enable
#ifdef GL_EXT_shader_texture_lod
#extension GL_EXT_shader_texture_lod : enable
#endif
precision highp float;
uniform sampler2D atlas,props,baseMap,normalMap,occlusion,city,actors;
uniform vec3 origin;
uniform vec2 localView;
uniform float clock,actor;
uniform vec4 flare,extraLight;
varying vec2 tex;
varying vec3 color,point;
varying float depth;
${sun}
vec3 sampleTile(sampler2D sheet,vec2 coord,float kind){
    vec2 tile=vec2(mod(kind,2.),floor(kind*.5));
    vec2 uv=(tile+.004+fract(coord)*.992)*.5;
#ifdef GL_EXT_shader_texture_lod
    return texture2DGradEXT(sheet,uv,.496*dFdx(coord),.496*dFdy(coord)).rgb;
#else
    return texture2D(sheet,uv).rgb;
#endif
}
float blocker(sampler2D shadow,vec2 uv,float z){
    return smoothstep(.037,.127,texture2D(shadow,uv).r*14.-z);
}
float directLight(vec3 normal){
    vec2 p=sunPlane(point+normal*.026);
    vec2 s=p/72.,uv=(p-localView)/24.;
    vec2 d=vec2(.00036,.00016);
    float z=point.z+.024;
    float a=blocker(city,s+d,z)+blocker(city,s-d,z)
        +blocker(city,s+vec2(d.y,-d.x),z)+blocker(city,s+vec2(-d.y,d.x),z);
    float moving=0.;
    if(max(abs(uv.x-.5),abs(uv.y-.5))<.498){
        vec2 e=vec2(.00068,.0003);
        moving=.5*(blocker(actors,uv+e,z)+blocker(actors,uv-e,z));
    }
    return 1.-max(a*.25,moving);
}
vec3 aces(vec3 v){
    return clamp(v*(2.51*v+.03)/(v*(2.43*v+.59)+.14),0.,1.);
}
void main(){
    vec3 V=normalize(origin-point),L=normalize(vec3(-slope,1.));
    vec3 N=normalize(cross(dFdy(point),dFdx(point)));
    vec3 geom=N;
    float mat=floor(tex.x+.0001);
    vec3 base=color;
    float metal=0.,rough=.71,emission=0.;
    if(mat<.5){
        base*=texture2D(atlas,tex).rgb;
        if(tex.x>.75&&tex.y>.75)rough=.57;
    }else if(mat<1.5){
        vec2 uv=tex-vec2(1.,0.);
        base*=texture2D(props,uv).rgb;
        if(uv.x>.5&&uv.y<.5){metal=.65;rough=.42;}
    }else if(mat<19.5||mat==24.){
        float kind=mat==24.?1.:mat-16.;
        bool ground=abs(N.z)>.65;
        vec3 T=ground?vec3(1.,0.,0.):normalize(vec3(N.y,-N.x,0.));
        vec3 B=ground?vec3(0.,1.,0.):vec3(0.,0.,-1.);
        vec2 coord=vec2(dot(T,point),dot(B,point));
        if(kind==0.)coord*=.292;
        if(kind==1.)coord*=.41;
        if(kind==2.)coord*=.83;
        if(kind==3.)coord*=.25;
        vec3 albedo=sampleTile(baseMap,coord,kind);
        vec3 nr=sampleTile(normalMap,coord,kind);
        rough=clamp(nr.b,.34,.97);
        vec2 perturb=nr.rg*2.-1.;
        float relief=1.;
        if(kind==0.)base*=albedo*1.54;
        if(kind==3.)base*=albedo*vec3(1.96,1.83,1.70);
        if(kind==1.){
            base*=mix(vec3(1.),albedo*1.58,mat==24.?.14:.56);
            if(mat!=24.)base*=.77+.23*smoothstep(.0,.79,point.z);
            relief=mat==24.?.19:.65;
        }
        if(kind==2.)base*=albedo*1.95;
        N=normalize(N+relief*(T*perturb.x-B*perturb.y));
    }else if(mat==20.||mat==23.){
        if(mat==23.){
            vec2 ripple=sin(34.*point.xy+vec2(clock*1.6,clock)+sin(point.yx*19.+clock));
            N=normalize(N+vec3(ripple*.09,0.));
        }
        vec3 reflected=reflect(-V,N);
        base=mix(base,vec3(.88,.69,.52),smoothstep(.06,.45,reflected.z)*.63);
        rough=.22;metal=.34;
    }else if(mat==21.){
        metal=.67;rough=.37;
    }else if(mat==22.)emission=.65;
    else if(mat==25.)emission=.6+4.*pow(1.-abs(dot(N,V)),2.);
    // Linear-light Cook-Torrance BRDF. Trowelled walls catch broad light,
    // hardware and water reflect a tighter highlight.
    if(actor>.5&&mat==0.){
        float weave=sin(710.*point.z)*sin(615.*(point.x+point.y));
        base*=1.+weave*.045*(1.-smoothstep(.5,2.6,depth));
    }
    vec3 diffuse=clamp(base,0.,1.);
    diffuse*=diffuse;
    vec3 H=normalize(L+V);
    float nl=max(dot(N,L),0.),nv=max(dot(N,V),.01),nh=max(dot(N,H),0.);
    float r2=rough*rough,a2=r2*r2,q=1.+nh*nh*(a2-1.);
    float D=a2/(3.14159*q*q);
    float k=(rough+1.)*(rough+1.)*.125;
    float G=.25/(mix(nl,1.,k)*mix(nv,1.,k));
    vec3 F0=mix(vec3(.034),diffuse,metal);
    vec3 F=F0+(1.-F0)*pow(1.-max(dot(H,V),0.),5.);
    vec3 brdf=diffuse*(1.-metal)*(1.-F)*.31831+D*G*F;
    float sunlight=nl>.001?directLight(geom):0.;
    float ao=texture2D(occlusion,point.xy/vec2(61.,53.)).r;
    ao=mix(ao,1.,smoothstep(.03,1.26,point.z)*.88);
    // Hemispherical skylight, warm diffuse return from stone, cool sky
    // reflection, plus the two lit shop interiors.
    float sky=.5+.5*N.z;
    vec3 ambient=mix(vec3(.47,.29,.20),vec3(.46,.57,.83),sky)*ao;
    vec2 shop=vec2(abs(point.x-30.5)-21.,point.y-37.);
    ambient+=vec3(.74,.41,.14)*max(0.,1.-dot(shop,shop)*.042)*max(0.,1.-point.z*.36);
    vec3 radiance=diffuse*(ambient*(1.-metal*.66)+emission)
        +F0*ambient*(.59-.43*rough)+brdf*vec3(4.62,3.68,2.69)*nl*sunlight;
    if(actor>.5){
        float edge=pow(1.-min(nv,1.),3.);
        radiance+=.19*diffuse+vec3(.046,.059,.084)*edge;
    }
    vec3 f=flare.xyz-point,g=extraLight.xyz-point;
    float pulse=flare.w*max(0.,1.-dot(f,f)*.49)+extraLight.w*max(0.,1.-dot(g,g)*.67);
    radiance+=(diffuse+.08)*vec3(1.,.48,.13)*pulse;
    float haze=smoothstep(5.,52.,depth);
    vec3 outputColor=sqrt(aces(radiance*.88));
    gl_FragColor=vec4(mix(outputColor,vec3(.96,.73,.62),.63*haze),1.);
}`;

// Subpixel relief and local actor shadows are unnecessary on distant blocks.
// Preserve the wall colours and the same sun projection out to the skyline.
export const distant=`
#extension GL_OES_standard_derivatives : enable
precision highp float;
uniform sampler2D atlas,props,baseMap,city;
varying vec2 tex;
varying vec3 color,point;
varying float depth;
${sun}
void main(){
    vec3 N=normalize(cross(dFdy(point),dFdx(point)));
    float mat=floor(tex.x+.0001);
    vec3 base=color;
    if(mat==0.)base*=texture2D(atlas,tex).rgb;
    if(mat==1.)base*=texture2D(props,tex-vec2(1.,0.)).rgb;
    if(mat==19.||mat==16.){
        vec2 tile=mat==19.?vec2(.5):vec2(0.);
        vec2 uv=tile+.002+.496*fract(point.xy*(mat==19.?.25:.292));
        base*=texture2D(baseMap,uv).rgb*(mat==19.?vec3(1.96,1.83,1.7):vec3(1.54));
    }
    if(mat==18.)base*=vec3(.82,.76,.71);
    if(mat==17.)base*=vec3(.90,.87,.849);
    float z=texture2D(city,sunPlane(point+N*.026)/72.).r*14.;
    float direct=max(dot(N,normalize(vec3(-slope,1.))),0.)*step(z,point.z+.112);
    vec3 v=.88*base*base*(mix(vec3(.46,.29,.2),vec3(.46,.57,.83),.5+.5*N.z)+direct*vec3(1.42,1.13,.81));
    vec3 rgb=sqrt(clamp(v*(2.51*v+.03)/(v*(2.43*v+.59)+.14),0.,1.));
    gl_FragColor=vec4(mix(rgb,vec3(.96,.73,.62),.63*smoothstep(5.,52.,depth)),1.);
}`;
