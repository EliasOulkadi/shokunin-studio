/*
 * An orthographic point surface for a fixed set of review priorities.
 * Based on Shokunin's deterministic ridge field (MIT, see Shokunin-LICENSE.txt).
 * Screen positions stay fixed while reviewing evidence. The pulse follows selection.
 */
const summits=[[.517,-.14,.83],[.204,-.28,.53],[.813,-.21,.438],[.342,.355,.32],[.693,.425,.238]];
function summitPos([x,z,h]){return [100*(x-.027*z),100*(.854+.32*z-.704*h)]}
const surfaceCache=new Map();
let relief;
function terrainImage(canvas,selection,light){
  if(!canvas)return;
  const w=1980,h=960,key=selection+':'+light;
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{alpha:false});
  if(!ctx)return;
  if(surfaceCache.has(key)){ctx.drawImage(surfaceCache.get(key),0,0);return}
  const {min,max,sqrt,floor,abs,exp}=Math, clamp=x=>max(0,min(1,x)),curve=x=>x*x*(3-2*x),lerp=(a,b,t)=>a+(b-a)*t;
  const cols=305,rows=226, depth=2.6,dx=1/cols,dz=depth/rows;
  const [cx,cz]=summits[selection]||[-3,-3];
  // The mesh does not depend on selection, palette or canvas size.
  if(!relief) relief=buildRelief();
  const {field,data}=relief;
  function buildRelief(){
    let seed=9842;
    const field=Float32Array.from({length:65536},()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296});
    function noise(x,z){
      let a=floor(x),b=floor(z),u=curve(x-a),v=curve(z-b),p=(a+256*b)&65535;
      return lerp(lerp(field[p],field[(p+1)&65535],u),lerp(field[(p+256)&65535],field[(p+257)&65535],u),v)
    }
    const data=new Float32Array((cols+1)*(rows+1));
    for(let j=0;j<=rows;j++){
      const z=j*dz-1.42;
      for(let i=0;i<=cols;i++){
        const x=i*dx;let top=0,dist=2;
        for(let [a,b,t] of summits){
          let d=Math.hypot((x-a)*2.09,(z-b)*.855);
          dist=min(dist,d);top=max(top,t*exp(-d*(2.05+1.3*d)/(.74+.46*t)))
        }
        let u=9*x+1.15*noise(6*x,3*z),v=3.3*z+noise(4*z,8*x),amp=.108,rough=0;
        for(let f=0;f<5;f++){
          rough+=amp*(.53-abs(noise(u,v)*2-1));
          [u,v]=[1.71*u+1.16*v,1.71*v-1.16*u];amp*=.54
        }
        data[j*(cols+1)+i]=top+min(1,dist*7)*rough*(.4+top*1.55)
      }
    }
    return {field,data};
  }
  const base=light?'#faf9f5':'#050505',ink=light?'#141413':'#f5f4ed',signal=light?'#ae310c':'#ff7148';
  ctx.fillStyle=base;ctx.fillRect(0,0,w,h);
  const horizon=new Float32Array(w).fill(h);
  for(let j=rows-1;j>0;j--){
    let z=j*dz-1.42;
    for(let i=1;i<cols;i++){
      let x=i*dx, k=j*(cols+1)+i,t=data[k],y=.854+.32*z-.704*t,px=(x-.027*z)*w,py=y*h;
      const offset=floor(px);
      if(py>horizon[offset]+1.1||offset<0||offset>=w)continue;
      horizon.fill(py,max(0,offset-3),offset+4);
      let fade=curve(clamp((1-y)/.235))*curve(clamp((1.05-Math.hypot((x-.5)*1.3,z))/.49))*curve(clamp(min(x,1-x)*9));
      if(fade<.005)continue;
      let sx=(data[k+1]-data[k-1])/(4*dx),sz=(data[k+cols+1]-data[k-cols-1])/(2*dz);
      let slope=clamp((.59+.83*sx-.18*sz)/sqrt(1+sx*sx+sz*sz));
      let grain=field[k%65536],glow=curve(clamp(1-Math.hypot((x-cx)*2.2,z-cz)/.16));
      let alpha=fade*clamp((.10+.80*slope+.45*t)*(.68+.56*grain)+glow*.52);
      const r=(.54+1.13*slope+.55*grain+.37*t+glow*.52);
      ctx.fillStyle=glow>.085?signal:ink;
      ctx.globalAlpha=clamp(alpha*(light?1.05:1));
      ctx.beginPath();ctx.arc(px,py,r,0,Math.PI*2);ctx.fill();
      if(t>.06&&i<cols-1){
        const tn=data[k+1],band=t*11;
        if(abs(band-Math.round(band))<.064||t>.46&&abs(t*24-Math.round(t*24))<.045){
          ctx.strokeStyle=ctx.fillStyle;ctx.globalAlpha=fade*(.085+slope*.16);ctx.lineWidth=1.3;
          ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px+dx*w,py+(t-tn)*h*.704);ctx.stroke()
        }
      }
    }
  }
  ctx.globalAlpha=1;
  let cache=document.createElement('canvas');cache.width=w;cache.height=h;cache.getContext('2d').drawImage(canvas,0,0);
  if(surfaceCache.size>=4)surfaceCache.delete(surfaceCache.keys().next().value);
  surfaceCache.set(key,cache)
}
