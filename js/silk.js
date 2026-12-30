/* Pretext silk: a lit, translucent 3D ribbon. Silk(canvas, {pts, w, tw, pal, dark, speed}) 
   pts: control points [x,y] in 0..1 of the canvas; w: half-widths (fraction of canvas height); tw: twist in radians at each point */
(() => {
const VS=`attribute vec2 p;attribute vec4 a;attribute vec3 n;varying vec4 k;varying vec3 N;void main(){k=a;N=n;gl_Position=vec4(p,0.,1.);}`;
const FS=`#extension GL_OES_standard_derivatives:enable
precision highp float;varying vec4 k;varying vec3 N;uniform vec3 c[6];uniform float fil0,dark,veil,cut,fea,shd,trep,toff,tdir,tk,ta,tb;uniform sampler2D tx;
vec3 pal(float t){t=clamp(t,0.,1.)*5.;vec3 r=c[0];for(int i=0;i<5;i++)r=mix(r,c[i+1],smoothstep(0.,1.,t-float(i)));return r;}
void main(){float v=k.x,u=k.y,f=k.z;vec3 n=normalize(N);
 float t=v*.5+.5;vec3 col=pal(t+.10*sin(u*7.));
 float dens=1.-exp(-veil/(f+.035));
 float feather=smoothstep(1.,-.35,-v+.0*u);feather=mix(fea,1.,smoothstep(-1.,.6,v));
 float al=dens*mix(feather,1.,smoothstep(.35,.0,f));
 vec3 L=normalize(vec3(-.35,.62,.7));float d=abs(dot(n,L));float s=pow(max(0.,dot(normalize(n*sign(n.z+1e-4)),normalize(L+vec3(0,0,1)))),42.);
 float q=v*46.;float fw=fwidth(q);float aa=clamp(1.2-fw*1.5,0.,1.);float ln=abs(fract(q)-.5)*2.;float fil=1.-smoothstep(.42,.42+max(.5,fw*2.),ln);
 float loose=smoothstep(.45,-1.,v)*fil0;
 al*=mix(1.,mix(.34,1.18,fil),aa*(.10+.72*loose)*fil0);al=min(al,1.);
 float lit=.5+.5*dot(n,L);
 if(dark<.5){vec3 sh=mix(vec3(.13,.02,.36),vec3(.50,.05,.46),smoothstep(.5,1.,t));col=mix(mix(col,sh,shd),col,smoothstep(.12,.62,lit));col=mix(col,vec3(1.,.95,.98),.42*pow(smoothstep(.62,1.,lit),2.));}
 else{col=mix(col*1.25,col*.9,f);col+=.28*pow(smoothstep(.6,1.,lit),3.)*vec3(1.,.8,.76);}
 float sat=pow(.5+.5*sin(u*17.+v*1.4+n.x*2.6),6.)*(1.-f*.35);col=mix(col,vec3(1.,.96,.97),fil0*sat*mix(.20,.13,dark)*smoothstep(-1.,.4,v));
 if(tk>0.){float sg=k.w>0.?1.:-1.;vec2 tc=vec2(tdir*u*trep*1.+toff,(sg*tdir*v)*.5+.5);float g=texture2D(tx,tc,-.6).a*smoothstep(.10,.34,f)*tk*smoothstep(ta,ta+.05,u)*(1.-smoothstep(tb-.07,tb,u));
  col=mix(col,mix(vec3(1.),vec3(1.,.97,.95),dark),g);al=max(al,g*.97);}
 float w=fwidth(v)*1.3;al*=smoothstep(1.,1.-w,abs(v));
 float ed=smoothstep(1.-w*2.6,1.-w*1.2,v);al=max(al,ed*.85*smoothstep(1.,1.-w,abs(v)));
 al*=smoothstep(0.,.015,u)*smoothstep(1.,.985,u);
 al*=1.-smoothstep(cut-.004,cut+.004,u);
 gl_FragColor=vec4(col*al,al);}`;
const hex=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255);
const cr=(a,b,c,d,t)=>{const m=1-t;return(m*m*m*a+(3*t*t*t-6*t*t+4)*b+(-3*t*t*t+3*t*t+3*t+1)*c+t*t*t*d)/6};
const at=(A,u,g)=>{const n=A.length-1,x=Math.min(n-1e-6,Math.max(0,u*n)),i=Math.floor(x),t=x-i,G=j=>g(A[Math.max(0,Math.min(n,j))]);return cr(G(i-1),G(i),G(i+1),G(i+2),t)};
window.SILK_P={x:0,y:0};
window.SILK_PAL={sea:['#0b2a7a','#1746c9','#2f7bff','#4fc3e8','#a5f0dc','#eafff4'],dusk:['#173f9c','#4a3fb8','#8f59d0','#e58fb6','#ffc3a0','#ffe6c8'],ember:['#5a0f3a','#a3174a','#e3304a','#ff5a3c','#ff9a4a','#ffd89a'],ice:['#8f7bff','#b3a4ff','#d3caff','#efeaff','#ffffff','#fff3ea'],ink:['#0f0a18','#1c1030','#2f1a5c','#4a1cb8','#8a5cf0','#d9ccff'],silk:['#3a12a0','#4a1cb8','#6d2bc4','#b0329a','#f4503f','#ffab70'],night:['#3b1c78','#5d2bb0','#a6349a','#ea4a80','#ff8258','#ffd0a0']};
window.Silk=function(cv,o){
  const gl=cv.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:true,preserveDrawingBuffer:!!o.keep});if(!gl){cv.dispatchEvent(new Event('nogl'));return null}
  gl.getExtension('OES_standard_derivatives');
  const sh=(t,s)=>{const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);if(!gl.getShaderParameter(x,gl.COMPILE_STATUS))console.error(gl.getShaderInfoLog(x));return x};
  const P=gl.createProgram();gl.attachShader(P,sh(gl.VERTEX_SHADER,VS));gl.attachShader(P,sh(gl.FRAGMENT_SHADER,FS));gl.linkProgram(P);gl.useProgram(P);
  const RS=[o,...(o.also||[])],NU=o.seg||300,NV=18,F=9,B=new Float32Array((NU+1)*(NV+1)*F),vb=gl.createBuffer(),ib=gl.createBuffer(),I=new Uint16Array(NU*NV*6);let q=0;
  for(let i=0;i<NU;i++)for(let j=0;j<NV;j++){const a=i*(NV+1)+j,b=a+NV+1;I.set([a,b,a+1,a+1,b,b+1],q);q+=6}
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,ib);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,I,gl.STATIC_DRAW);gl.bindBuffer(gl.ARRAY_BUFFER,vb);
  [['p',2,0],['a',4,2],['n',3,6]].forEach(([n,s,f])=>{const l=gl.getAttribLocation(P,n);gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,s,gl.FLOAT,false,F*4,f*4)});
  gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.ONE,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
  const uc={},U=n=>n in uc?uc[n]:uc[n]=gl.getUniformLocation(P,n);const tex=gl.createTexture();let tcur=null;gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));let W=1,H=1;
  const size=()=>{const r=cv.getBoundingClientRect(),d=Math.min(2,devicePixelRatio||1);W=Math.max(1,r.width);H=Math.max(1,r.height);cv.width=W*d;cv.height=H*d;gl.viewport(0,0,cv.width,cv.height)};
  function mesh(R,T){const pt=R.pts,LL=R.at(W,H),S=LL[2],X=u=>LL[0]+at(pt,u,p=>p[0])*S,Y=u=>LL[1]+at(pt,u,p=>p[1])*S,am=(R.sway==null?.012:R.sway)*S;let k=0;
    for(let i=0;i<=NU;i++){const u=i/NU,e=.0015,wob=(z)=>[Math.sin(z*5+T*.45)*am,Math.cos(z*6.3+T*.38)*am],o1=wob(u);
      let x=X(u)+o1[0],y=Y(u)+o1[1],a=wob(u-e),b=wob(u+e),dx=X(u+e)+b[0]-X(u-e)-a[0],dy=Y(u+e)+b[1]-Y(u-e)-a[1],l=Math.hypot(dx,dy)||1;dx/=l;dy/=l;
      const hw=at(R.w,u,v=>v)*S,th=at(R.tw,u,v=>v)+Math.sin(T*.32+u*4)*(R.breathe==null?.13:R.breathe)+(R.still?0:SILK_P.x*.28*Math.sin(u*3.1)+SILK_P.y*.16),c=Math.cos(th),s=Math.sin(th),nx=-dy,ny=dx;
      for(let j=0;j<=NV;j++){const v=j/NV*2-1,cur=.22*(1-v*v),px=x+nx*(hw*v*c+hw*cur*s),py=y+ny*(hw*v*c+hw*cur*s),tl=Math.sin(th+v*.5),tc=Math.cos(th+v*.5);
        B[k++]=px/W*2-1;B[k++]=1-py/H*2;B[k++]=v;B[k++]=u;B[k++]=Math.abs(tc)*.96;B[k++]=tc>=0?1:-1;B[k++]=-nx*tl;B[k++]=ny*tl;B[k++]=tc}}
  }
  function draw(T){gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);for(const R of RS){mesh(R,T);gl.uniform3fv(U('c'),(R.pal||SILK_PAL.silk).flatMap(hex));gl.uniform1f(U('dark'),R.dark?1:0);gl.uniform1f(U('veil'),R.veil||.42);if(R.text){if(R.text!==tcur||R.dirty){tcur=R.text;R.dirty=0;gl.bindTexture(gl.TEXTURE_2D,tex);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,R.text);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);const a=gl.getExtension('EXT_texture_filter_anisotropic');if(a)gl.texParameterf(gl.TEXTURE_2D,a.TEXTURE_MAX_ANISOTROPY_EXT,8)}}
 gl.uniform1f(U('tk'),R.text?(R.tk||1):0);gl.uniform1f(U('ta'),R.ta==null?-1:R.ta);gl.uniform1f(U('tb'),R.tb||3);gl.uniform1f(U('trep'),R.trep||1);gl.uniform1f(U('tdir'),R.tdir||1);gl.uniform1f(U('toff'),(R.toff||0)-T*(R.tspeed||0));gl.uniform1f(U('fil0'),R.fil==null?1:R.fil);gl.uniform1f(U('shd'),R.shade==null?.7:R.shade);gl.uniform1f(U('fea'),R.fea==null?.12:R.fea);gl.uniform1f(U('cut'),R.cut==null?2:R.cut);gl.bufferData(gl.ARRAY_BUFFER,B,gl.DYNAMIC_DRAW);gl.drawElements(gl.TRIANGLES,I.length,gl.UNSIGNED_SHORT,0)}}
  size();return{draw,size,get:()=>RS[0],set:R=>{Object.assign(RS[0],R);if(R.also)RS.splice(1,RS.length,...R.also)},use:R=>{RS.splice(0,RS.length,R,...(R.also||[]))},cut:c=>{for(const R of RS)R.cut=c}};
};
})();
