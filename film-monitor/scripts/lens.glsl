#version 300 es
precision highp float;
uniform sampler2D plate;
uniform float t;       // actual seconds for camera drift
uniform float shotTime;   // normalized time in the four-shot preset
uniform bool customShot;
uniform vec4 pose;     // center X/Y, span, focus X (1920 x 1080 reference)
uniform vec4 angles;   // yaw, tilt, roll in radians, defocus slope
out vec4 frag;
const vec2 res=vec2(1920.,1080.);
float sq(float v){return v*v;}
float hash(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
float glow(vec2 p,vec2 r){return exp(-dot(p/r,p/r));}
float disk(vec2 p,float r){float l=length(p);return (1.-smoothstep(.79*r,1.2*r,l))*(.72+.25*smoothstep(.6*r,.99*r,l));}
vec3 room(vec2 p){
 vec3 c=vec3(.021,.028,.035);
 c+=vec3(.1,.21,.29)*glow(p-vec2(.12,.42),vec2(.12,.6));
 for(int i=0;i<12;i++){
 float k=float(i);
 vec2 v=(p-vec2(hash(vec2(k,1.)),hash(vec2(k,2.))))*vec2(1.,.5625);
 float r=.012+.036*hash(vec2(k,7.));
 c+=vec3(1,.46,.14)*(.19+.37*hash(vec2(k,4.)))*(disk(v,r)+glow(v,vec2(2.5*r))*.38);
 }
 c+=vec3(.97,.49,.17)*(disk((p-vec2(.062,.32))*vec2(1.,.56),.031)*.68+glow((p-vec2(.062,.32))*vec2(1.,.56),vec2(.111))*.34);
 c+=vec3(1,.72,.36)*disk((p-vec2(.019,.40))*vec2(1.,.56),.021)*.45;
 return c;
}
vec3 tap(vec2 p){return textureLod(plate,p/res,0.).rgb;}
void main(){
 vec2 pixel=vec2(gl_FragCoord.x,1080.-gl_FragCoord.y);
 vec2 film=(pixel-res*.5)/1920.;
 float jitter=sin(t*4.2)*.00061+sin(t*8.29)*.00017;
 film+=vec2(jitter+.0012*sin(t*2.96),.0011*cos(2.9*t)+.0004*sin(6.31*t));
 vec2 center;float span,yaw,tilt,roll,focus,fall,base;
 if(customShot){
   center=pose.xy;
   span=pose.z;
   focus=pose.w;
   yaw=angles.x;
   tilt=angles.y;
   roll=angles.z;
   fall=angles.w;
   base=.27;
 }else{
 if(shotTime<3.34){
 float f=shotTime/3.34;
 center=vec2(587.+92.*f,453.+76.*f);span=1660.-175.*f;yaw=.49-.1*f;tilt=-.094;roll=-.037+.018*f;focus=341.+390.*smoothstep(.18,1.7,shotTime);fall=.006;base=.29+2.4*(1.-smoothstep(.0,.68,shotTime));
 }else if(shotTime<9.52){
 float f=(shotTime-3.34)/6.18;
 center=vec2(683.+176.*f,512.+25.*f);span=685.+115.*f;yaw=.65-.13*f;tilt=.06;roll=-.049+.021*f;focus=554.+483.*smoothstep(3.7,8.6,shotTime);fall=.0065;base=.23;
 }else if(shotTime<12.16){
 float f=(shotTime-9.52)/2.64;
 center=vec2(851.-94.*f,462.+119.*f);span=1151.-128.*f;yaw=-.50;tilt=.15;roll=.04;focus=987.-411.*f;fall=.007;base=.34;
 }else{
 float f=(shotTime-12.16)/5.34;
 center=vec2(733.-63.*f,788.+88.*smoothstep(12.3,15.2,shotTime));span=1240.-121.*f;yaw=-.44+.08*f;tilt=-.12;roll=.024-.025*f;focus=908.-346.*smoothstep(13.7,16.,shotTime);fall=.0067;base=.32+1.6*(1.-smoothstep(12.16,12.76,shotTime));
 }
 }
 vec2 q=mat2(cos(roll),sin(roll),-sin(roll),cos(roll))*film*(1.+.032*dot(film,film));
 float scale=span/(1.-.83*q.x*tan(yaw)-.83*q.y*tan(tilt));
 vec2 uv=center+q*scale/vec2(cos(yaw),cos(tilt));
 float blur=base+abs(uv.x-focus+(uv.y-center.y)*tilt/yaw)*fall;
 float dist=min(min(uv.x,1920.-uv.x),min(uv.y,1080.-uv.y));
 float border=mix(21.,49.,smoothstep(1075.,1090.,uv.y));
 vec2 p=pixel/res;
 vec3 color=vec3(0.);
 float seed=hash(floor(pixel))*.62;
 if(dist>-10.){
 vec3 sum=vec3(0.),bloom=vec3(0.);
 for(int i=0;i<20;i++){
 float a=float(i)*2.39996+seed;
 vec2 stepv=vec2(cos(a),sin(a))*sqrt((float(i)+.5)/20.);
 vec3 tex=tap(uv+stepv*blur);
 sum+=tex*tex;
 if(i<9){vec3 L=tap(uv+stepv*(11.+blur));bloom+=L*L;}
 }
 vec3 col=sqrt(sum*.05);
 col=pow(max((col-.083)*1.17,vec3(0.)),vec3(.88));
 col*=vec3(.84,1.04,1.19);
 col+=bloom*.023*vec3(.65,.89,1.15);
 float detail=1.-smoothstep(.22,1.4,blur);
 vec3 lattice=.5+.5*cos(6.28318*uv.x+vec3(0.,2.094,4.189));
 col*=1.+detail*(.126*(lattice-.5)+.074*cos(6.28318*uv.y));
 col*=.976+.024*sin(uv.y*.045-t*2.);
 color=col;
 }
 vec3 bevel=vec3(.027,.034,.046)+vec3(.065,.083,.105)*glow(p-vec2(.15,0.),vec2(.44,.59));
 bevel+=vec3(.13,.16,.2)*exp(-sq((dist+border-2.)/2.));
 bevel+=vec3(.055,.065,.08)*exp(-sq((dist+4.)/1.25));
 float edge=max(1.,blur*.75);
 color=mix(bevel,color,smoothstep(-edge,edge,dist));
 vec2 ref=p+vec2(t*.004,.003*sin(t));
 float refl=glow(ref-vec2(.91,.28),vec2(.19,.53));
 color+=vec3(.065,.105,.145)*refl*(.6+.4*smoothstep(.0,.029,abs(ref.x+ref.y*.204-1.013)));
 color+=vec3(.122,.073,.041)*glow(ref-vec2(.02,.02),vec2(.16,.39));
 color+=vec3(.014,.021,.03);
 if(dist< -border+12.)color=mix(room(p+vec2(t*.003,0.)),color,smoothstep(-border-5.,-border+5.,dist));
 if(uv.y>1125.){float h=smoothstep(1125.,1148.,uv.y);vec3 desk=vec3(.048,.036,.031)+vec3(.13,.072,.035)*glow(p-vec2(.1,.99),vec2(.34,.11));desk*=.28+.72*smoothstep(65.,95.,abs(uv.x-955.));color=mix(color,desk,h*.92);}color*=1.-.99*dot(film,film);
 color+=vec3((hash(pixel+fract(t*8.76)*171.)-.5)*.021);
 frag=vec4(color,1.);
}


