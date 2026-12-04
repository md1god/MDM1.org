/* MDM1 Office — native lightweight WebGL 1.0 office floor.
   No remote 3D engine, no model downloads, capped rendering cost, and safe DOM text. */
(function () {
  'use strict';
  var root = document.getElementById('tab-office');
  if (!root || document.getElementById('office3dShell')) return;
  var anchor = root.querySelector('.office-stage');
  if (!anchor) return;

  var style = document.createElement('style');
  style.textContent = [
    '.office3d-shell{margin:14px 0 18px;border:1px solid rgba(201,168,76,.34);border-radius:16px;overflow:hidden;background:linear-gradient(145deg,rgba(19,16,11,.98),rgba(7,7,7,.98));box-shadow:0 18px 42px rgba(0,0,0,.34)}',
    '.office3d-header{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 14px;border-bottom:1px solid var(--border);flex-wrap:wrap}.office3d-header h3{font-size:15px;color:var(--gold-bright);margin:0 0 2px}.office3d-header p{font-size:11px;color:var(--muted);margin:0}',
    '.office3d-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}#office3dSummary{font-size:11px;color:var(--light);line-height:1.7}',
    '.office3d-idle-prompt{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;background:rgba(46,34,13,.42);border-bottom:1px solid rgba(201,168,76,.28)}.office3d-idle-prompt[hidden]{display:none!important}.office3d-idle-prompt strong{display:block;color:var(--gold-bright);font-size:12px}.office3d-idle-prompt p{margin:3px 0 0;color:var(--muted);font-size:11px;line-height:1.7}',
    '@media(max-width:760px){.office3d-idle-prompt{align-items:stretch;flex-direction:column}}',
    '.office3d-viewport{height:clamp(390px,58vh,620px);min-height:360px;position:relative;overflow:hidden;background:radial-gradient(ellipse at 50% 25%,rgba(126,93,38,.15),rgba(7,6,5,.98) 74%);isolation:isolate}',
    '#office3dCanvas{display:block;width:100%;height:100%;touch-action:none;outline:none;cursor:grab}#office3dCanvas:active{cursor:grabbing}',
    '.office3d-room-labels,.office3d-nameplates{position:absolute;inset:0;pointer-events:none;overflow:hidden}',
    '.office3d-room-label{position:absolute;transform:translate(-50%,-50%);padding:3px 8px;border:1px solid rgba(201,168,76,.48);background:rgba(7,6,5,.76);color:#f0c060;border-radius:6px;font-size:10px;font-weight:800;white-space:nowrap;max-width:180px;overflow:hidden;text-overflow:ellipsis}',
    '.office3d-nameplate{position:absolute;transform:translate(-50%,-100%);display:flex;align-items:center;gap:4px;max-width:150px;padding:3px 7px;border:1px solid rgba(201,168,76,.38);border-radius:8px;background:rgba(10,9,8,.90);color:var(--text);font:600 10px Cairo,sans-serif;white-space:nowrap;cursor:pointer;pointer-events:auto}',
    '.office3d-nameplate:hover,.office3d-nameplate.selected{border-color:var(--gold-bright);background:rgba(52,39,17,.96)}.office3d-name-avatar{font-size:13px}.office3d-name-text{overflow:hidden;text-overflow:ellipsis}.office3d-name-state{font-size:9px;color:#9ed7b6;border-inline-start:1px solid rgba(255,255,255,.18);padding-inline-start:4px}',
    '.office3d-inspector{position:absolute;bottom:12px;inset-inline-start:12px;width:min(290px,calc(100% - 24px));padding:10px 12px;background:rgba(8,7,6,.9);border:1px solid rgba(201,168,76,.42);border-radius:10px;display:grid;gap:3px;pointer-events:none;color:var(--text);font-size:11px;line-height:1.65}',
    '.office3d-inspector strong{color:var(--gold-bright);font-size:12px}.office3d-inspector span{color:#d9c69a}.office3d-inspector p{margin:0;color:var(--muted);overflow-wrap:anywhere}.office3d-inspector.is-empty{display:block;color:var(--muted)}',
    '.office3d-fallback-message{position:absolute;top:12px;inset-inline:12px;padding:10px;background:rgba(90,35,22,.94);border:1px solid rgba(255,170,80,.4);border-radius:8px;color:#fff;font-size:12px}',
    '.office3d-legend{display:flex;gap:14px;flex-wrap:wrap;padding:9px 14px;border-top:1px solid var(--border);font-size:11px;color:var(--muted)}.office3d-legend span{display:flex;align-items:center;gap:6px}',
    '.office3d-dot{width:9px;height:9px;border-radius:50%;display:inline-block}.office3d-dot.is-available{background:#35b982}.office3d-dot.is-working{background:#e0a73a}.office3d-dot.is-waiting{background:#e57935}.office3d-dot.is-offline{background:#777f89}',
    '.office-list-fallback{margin:0 0 16px;border:1px solid var(--border);border-radius:12px;background:rgba(12,10,8,.7);overflow:hidden}.office-list-fallback>summary{cursor:pointer;padding:10px 14px;color:var(--gold-bright);font-size:12px;font-weight:800}.office-list-fallback .office-stage{padding:0 10px 10px}',
    '@media(max-width:760px){.office3d-header{align-items:flex-start}.office3d-actions{width:100%;justify-content:space-between}.office3d-viewport{height:440px;min-height:360px}.office3d-nameplate{max-width:114px;font-size:9px;padding:2px 5px}.office3d-room-label{font-size:9px;max-width:125px}.office3d-inspector{bottom:8px;inset-inline-start:8px;width:min(250px,calc(100% - 16px));}}'
  ].join('\n');
  document.head.appendChild(style);

  var shell=document.createElement('section');
  shell.id='office3dShell';shell.className='office3d-shell';shell.setAttribute('aria-label','المكتب ثلاثي الأبعاد');
  shell.innerHTML='<div class="office3d-header"><div><h3>🏢 المكتب ثلاثي الأبعاد</h3><p>اسحب لتدوير المشهد · عجلة الفأرة للتقريب · اضغط اسم الموظف لعرض عمله</p></div><div class="office3d-actions"><span id="office3dSummary" role="status">جارٍ تحميل المشهد والموظفين...</span><button type="button" class="btn btn-secondary" id="office3dReset">إعادة ضبط الكاميرا</button></div></div><div id="office3dIdlePrompt" class="office3d-idle-prompt" hidden><div><strong>الفريق جاهز، لكن لا توجد مهام مفتوحة.</strong><p>اطلب من المدير العام تجهيز خطة تشغيل وتوزيع أولويات على الأقسام. ستراجع الخطة قبل إنشاء المهام.</p></div><button type="button" class="btn btn-primary" id="office3dStartWork">اطلب خطة التشغيل الأولى</button></div><div class="office3d-viewport"><canvas id="office3dCanvas" tabindex="0" aria-label="مشهد ثلاثي الأبعاد لمكاتب وأقسام الشركة"></canvas><div id="office3dRoomLabels" class="office3d-room-labels" aria-hidden="true"></div><div id="office3dNameplates" class="office3d-nameplates" aria-label="الموظفون في المشهد"></div><div id="office3dInspector" class="office3d-inspector is-empty" aria-live="polite">اضغط على اسم أي موظف في المشهد لعرض عمله.</div><div id="office3dFallbackMessage" class="office3d-fallback-message" hidden></div></div><div class="office3d-legend"><span><i class="office3d-dot is-available"></i> متاح</span><span><i class="office3d-dot is-working"></i> يعمل</span><span><i class="office3d-dot is-waiting"></i> ينتظر موافقة</span><span><i class="office3d-dot is-offline"></i> غير متصل</span></div></section>';
  anchor.parentNode.insertBefore(shell,anchor);
  var details=document.createElement('details');
  details.className='office-list-fallback';details.open=true;
  var summary=document.createElement('summary');summary.textContent='قائمة الموظفين التفصيلية والبحث في كل قسم';
  anchor.parentNode.insertBefore(details,anchor);details.appendChild(summary);details.appendChild(anchor);

  var canvas=document.getElementById('office3dCanvas'),gl=null,program=null,buffer=null,raf=0,timer=0,ready=false,lost=false,lastFrame=0,lastSnapshot='';
  var yaw=-.72,pitch=.72,radius=25,dragging=false,lastX=0,lastY=0,selectedId='',agents=[],tasks=[],roomAgents=[],labels={},roomLabels={},framesRendered=0;
  var vp=new Float32Array(16),projection=new Float32Array(16),view=new Float32Array(16),model=new Float32Array(16),mvp=new Float32Array(16),loc={};
  var reducedMotion=!!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var rooms=[
    {title:'الإدارة التنفيذية والموارد البشرية',zones:['executive','hr-training'],color:[.72,.55,.22]},
    {title:'المالية والأمان',zones:['finance-security'],color:[.24,.55,.39]},
    {title:'التسويق والمحتوى والإبداع',zones:['marketing'],color:[.61,.36,.66]},
    {title:'المبيعات وخدمة العملاء',zones:['sales-support'],color:[.22,.55,.68]},
    {title:'البحث والخبراء والمطورون',zones:['research-lab','engineering-audit'],color:[.66,.46,.25]},
    {title:'القانون والامتثال',zones:['legal'],color:[.52,.56,.62]}
  ];
  var pos=[[-7.6,-4.25],[0,-4.25],[7.6,-4.25],[-7.6,4.25],[0,4.25],[7.6,4.25]];
  var slots=[[-1.65,-.75],[1.65,-.75],[-1.65,1.65],[1.65,1.65],[0,.45]];
  var statusMap={available:{label:'متاح',color:[.20,.72,.48]},working:{label:'يعمل',color:[.91,.68,.22]},waiting_approval:{label:'ينتظر موافقة',color:[.89,.48,.20]},offline:{label:'غير متصل',color:[.46,.49,.54]}};
  function dataSnapshot(){
    var a=[],s={};try{if(typeof D!=='undefined'&&D&&Array.isArray(D.agents)){a=D.agents;s=D.state||{};}}catch(_){}
    if((!a||!a.length)&&window.MDM1Office){var d=window.MDM1Office.data||{};a=Array.isArray(d.agents)?d.agents:[];s=window.MDM1Office.state||{};}
    return {agents:Array.isArray(a)?a:[],state:s&&typeof s==='object'?s:{}};
  }
  function shader(type,src){var sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){var e=gl.getShaderInfoLog(sh)||'Shader error';gl.deleteShader(sh);throw new Error(e);}return sh;}
  function vertices(){
    var v=[];function face(n,a,b,c,d){[a,b,c,a,c,d].forEach(function(p){v.push(p[0],p[1],p[2],n[0],n[1],n[2]);});}
    face([0,0,1],[-.5,-.5,.5],[.5,-.5,.5],[.5,.5,.5],[-.5,.5,.5]);face([0,0,-1],[.5,-.5,-.5],[-.5,-.5,-.5],[-.5,.5,-.5],[.5,.5,-.5]);
    face([1,0,0],[.5,-.5,.5],[.5,-.5,-.5],[.5,.5,-.5],[.5,.5,.5]);face([-1,0,0],[-.5,-.5,-.5],[-.5,-.5,.5],[-.5,.5,.5],[-.5,.5,-.5]);
    face([0,1,0],[-.5,.5,.5],[.5,.5,.5],[.5,.5,-.5],[-.5,.5,-.5]);face([0,-1,0],[-.5,-.5,-.5],[.5,-.5,-.5],[.5,-.5,.5],[-.5,-.5,.5]);return new Float32Array(v);
  }
  function init(){
    try{
      gl=canvas.getContext('webgl',{alpha:false,antialias:false,depth:true,stencil:false,preserveDrawingBuffer:false,powerPreference:'low-power'})||canvas.getContext('experimental-webgl');
      if(!gl)throw new Error('WebGL غير متاح في هذا المتصفح.');
      var vs=shader(gl.VERTEX_SHADER,'attribute vec3 aPosition;attribute vec3 aNormal;uniform mat4 uMvp;uniform mat4 uModel;varying float vLight;void main(){vec3 n=normalize((uModel*vec4(aNormal,0.0)).xyz);vLight=.48+.52*max(dot(n,normalize(vec3(-.38,.86,.42))),0.0);gl_Position=uMvp*vec4(aPosition,1.0);}');
      var fs=shader(gl.FRAGMENT_SHADER,'precision mediump float;uniform vec4 uColor;varying float vLight;void main(){gl_FragColor=vec4(uColor.rgb*vLight,uColor.a);}');
      program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)||'Program link error');
      gl.deleteShader(vs);gl.deleteShader(fs);loc.p=gl.getAttribLocation(program,'aPosition');loc.n=gl.getAttribLocation(program,'aNormal');loc.mvp=gl.getUniformLocation(program,'uMvp');loc.model=gl.getUniformLocation(program,'uModel');loc.color=gl.getUniformLocation(program,'uColor');
      buffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,vertices(),gl.STATIC_DRAW);gl.useProgram(program);gl.enableVertexAttribArray(loc.p);gl.enableVertexAttribArray(loc.n);
      gl.vertexAttribPointer(loc.p,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(loc.n,3,gl.FLOAT,false,24,12);gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.disable(gl.CULL_FACE);gl.clearColor(.025,.022,.018,1);ready=true;return true;
    }catch(e){
      var msg=document.getElementById('office3dFallbackMessage');
      var names=document.getElementById('office3dNameplates');
      var roomTags=document.getElementById('office3dRoomLabels');
      if(names)names.hidden=true;
      if(roomTags)roomTags.hidden=true;
      root.classList.add('is-webgl-fallback');
      if(msg){msg.hidden=false;msg.textContent='تعذّر تشغيل WebGL: '+String(e.message||e)+' — استخدم قائمة الموظفين أدناه.';}
      return false;
    }
  }
  function mul(out,a,b){var r=new Float32Array(16);for(var c=0;c<4;c++)for(var row=0;row<4;row++)r[c*4+row]=a[row]*b[c*4]+a[4+row]*b[c*4+1]+a[8+row]*b[c*4+2]+a[12+row]*b[c*4+3];out.set(r);}
  function persp(out,fovy,aspect,near,far){var f=1/Math.tan(fovy/2),nf=1/(near-far);out.fill(0);out[0]=f/aspect;out[5]=f;out[10]=(far+near)*nf;out[11]=-1;out[14]=2*far*near*nf;}
  function look(out,e,c,u){var zx=e[0]-c[0],zy=e[1]-c[1],zz=e[2]-c[2],l=Math.hypot(zx,zy,zz)||1;zx/=l;zy/=l;zz/=l;var xx=u[1]*zz-u[2]*zy,xy=u[2]*zx-u[0]*zz,xz=u[0]*zy-u[1]*zx,ll=Math.hypot(xx,xy,xz)||1;xx/=ll;xy/=ll;xz/=ll;var yx=zy*xz-zz*xy,yy=zz*xx-zx*xz,yz=zx*xy-zy*xx;out[0]=xx;out[1]=yx;out[2]=zx;out[3]=0;out[4]=xy;out[5]=yy;out[6]=zy;out[7]=0;out[8]=xz;out[9]=yz;out[10]=zz;out[11]=0;out[12]=-(xx*e[0]+xy*e[1]+xz*e[2]);out[13]=-(yx*e[0]+yy*e[1]+yz*e[2]);out[14]=-(zx*e[0]+zy*e[1]+zz*e[2]);out[15]=1;}
  function cube(x,y,z,sx,sy,sz,color,rot){
    var c=Math.cos(rot||0),s=Math.sin(rot||0);model[0]=c*sx;model[1]=0;model[2]=-s*sx;model[3]=0;model[4]=0;model[5]=sy;model[6]=0;model[7]=0;model[8]=s*sz;model[9]=0;model[10]=c*sz;model[11]=0;model[12]=x;model[13]=y;model[14]=z;model[15]=1;
    mul(mvp,vp,model);gl.uniformMatrix4fv(loc.model,false,model);gl.uniformMatrix4fv(loc.mvp,false,mvp);gl.uniform4f(loc.color,color[0],color[1],color[2],1);gl.drawArrays(gl.TRIANGLES,0,36);
  }
  function statusOf(a){return statusMap[a&&a.status||'available']||statusMap.available;}
  function taskFor(id){return tasks.find(function(t){return t.agentId===id&&(t.status==='queued'||t.status==='working');});}
  function statusText(a){var t=taskFor(a.id);return t?(t.status==='queued'?'في الطابور':'ينفذ مهمة'):statusOf(a).label;}
  function refresh(){
    var snap=dataSnapshot(),aa=snap.agents.slice(0,60),tt=Array.isArray(snap.state.tasks)?snap.state.tasks:[],sig=aa.map(function(a){return [a.id,a.status,a.bubble].join(':');}).join('|')+'#'+tt.map(function(t){return [t.id,t.status,t.agentId,t.title].join(':');}).join('|');
    if(sig===lastSnapshot)return;lastSnapshot=sig;agents=aa;tasks=tt;roomAgents=rooms.map(function(r,i){return {room:r,index:i,employees:agents.filter(function(a){return r.zones.indexOf(a.zone)!==-1;})};});makeLabels();summary();inspector();
  }
  function makeLabels(){
    var nr=document.getElementById('office3dNameplates'),rr=document.getElementById('office3dRoomLabels');nr.textContent='';rr.textContent='';labels={};roomLabels={};
    roomAgents.forEach(function(g){
      var rt=document.createElement('div');rt.className='office3d-room-label';rt.textContent=g.room.title;rr.appendChild(rt);roomLabels[g.index]=rt;
      g.employees.forEach(function(a){
        var b=document.createElement('button');b.type='button';b.className='office3d-nameplate';b.setAttribute('aria-label','عرض الموظف '+String(a.name||a.id));
        var av=document.createElement('span');av.className='office3d-name-avatar';av.textContent=String(a.avatar||'🤖');
        var nm=document.createElement('span');nm.className='office3d-name-text';nm.textContent=String(a.name||a.id||'موظف');
        var st=document.createElement('span');st.className='office3d-name-state';st.textContent=statusText(a);b.appendChild(av);b.appendChild(nm);b.appendChild(st);
        b.addEventListener('click',function(){select(String(a.id));});nr.appendChild(b);labels[a.id]=b;
      });
    });
  }
  function summary(){
    var e=document.getElementById('office3dSummary');if(!e)return;var c={available:0,working:0,waiting_approval:0,offline:0};
    agents.forEach(function(a){if(c[a.status]!==undefined)c[a.status]++;});var busy=tasks.filter(function(t){return t.status==='queued'||t.status==='working';}).length,review=tasks.filter(function(t){return t.status==='needs_review';}).length;
    e.textContent='موظفون: '+agents.length+' • مهام نشطة: '+busy+' • للمراجعة: '+review+' • متاح: '+c.available+' • يعمل: '+c.working+' • ينتظر: '+c.waiting_approval;
  }
  function inspector(){
    var p=document.getElementById('office3dInspector'),a=agents.find(function(x){return x.id===selectedId;});if(!a){p.classList.add('is-empty');p.textContent='اضغط على اسم أي موظف في المشهد لعرض عمله.';return;}
    p.classList.remove('is-empty');p.textContent='';var t=document.createElement('strong');t.textContent=String(a.avatar||'🤖')+' '+String(a.name||a.id);
    var role=document.createElement('span');role.textContent=String(a.department||'')+' — '+statusText(a);var b=document.createElement('p');b.textContent=String(a.bubble||'لا توجد رسالة حالة حالياً.');
    var task=tasks.filter(function(x){return x.agentId===a.id;}).sort(function(x,y){return String(y.createdAt||'').localeCompare(String(x.createdAt||''));})[0];var d=document.createElement('p');d.textContent=task?'آخر مهمة: '+String(task.title||'')+' — '+String(task.status||''):'لا توجد مهام مسجلة لهذا الموظف.';p.appendChild(t);p.appendChild(role);p.appendChild(b);p.appendChild(d);
  }
  function select(id){selectedId=id;inspector();Object.keys(labels).forEach(function(k){labels[k].classList.toggle('selected',k===id);});}
  function project(x,y,z){
    var a=vp[0]*x+vp[4]*y+vp[8]*z+vp[12],b=vp[1]*x+vp[5]*y+vp[9]*z+vp[13],c=vp[2]*x+vp[6]*y+vp[10]*z+vp[14],w=vp[3]*x+vp[7]*y+vp[11]*z+vp[15];if(w<=.1)return null;
    var nx=a/w,ny=b/w,nz=c/w;if(nz < -1||nz>1)return null;return {x:(nx*.5+.5)*canvas.clientWidth,y:(1-(ny*.5+.5))*canvas.clientHeight};
  }
  function labelsPosition(){
    roomAgents.forEach(function(g){
      var p=pos[g.index],rp=project(p[0],1.05,p[1]-3.25),rt=roomLabels[g.index];if(rt){if(rp){rt.style.display='block';rt.style.left=rp.x+'px';rt.style.top=rp.y+'px';}else rt.style.display='none';}
      g.employees.forEach(function(a,i){var s=slots[i%slots.length],q=project(p[0]+s[0],2.9,p[1]+s[1]+.45),b=labels[a.id];if(!b)return;
        if(q){b.style.display='flex';b.style.left=q.x+'px';b.style.top=q.y+'px';var st=b.querySelector('.office3d-name-state');if(st)st.textContent=statusText(a);}else b.style.display='none';
      });
    });
  }
  function drawRoom(g,time){
    var i=g.index,p=pos[i],x=p[0],z=p[1],ac=g.room.color;
    cube(x,-.20,z,7,.32,7.6,[.12,.105,.085]);cube(x,-.02,z,6.78,.06,7.38,[.20,.17,.125]);
    cube(x,.34,z-3.62,6.95,.74,.16,[.20,.18,.14]);cube(x-3.38,.25,z,.16,.55,7.25,[.15,.14,.12]);cube(x+3.38,.25,z,.16,.55,7.25,[.15,.14,.12]);cube(x,.05,z+3.62,6.95,.18,.16,ac);
    cube(x,.78,z-3.45,2.35,.08,.12,ac);cube(x-2.78,.70,z-2.92,.34,.9,.34,[.16,.29,.23]);cube(x-2.78,1.25,z-2.92,.55,.22,.55,[.24,.43,.31]);
    g.employees.forEach(function(a,j){
      var s=slots[j%slots.length],dx=x+s[0],dz=z+s[1],t=taskFor(a.id),working=!!t||a.status==='working',bob=working&&!reducedMotion?Math.sin(time/340+j)*.07:0,st=statusOf(a).color;
      cube(dx,.40,dz+.62,1.15,.12,.68,[.20,.16,.12]);cube(dx,.80,dz,1.55,.18,.92,[.43,.31,.18]);
      cube(dx,1.35,dz-.25,.78,.72,.10,[.13,.16,.18]);cube(dx,1.37,dz-.18,.64,.55,.035,ac);
      cube(dx,.85,dz+1.16,.68,.72,.64,[.22,.20,.17]);cube(dx,1.25,dz+.83,.78,.15,.72,[.32,.29,.24]);
      cube(dx,1.45+bob,dz+.48,.48,.72,.30,[.27,.42,.47]);cube(dx,2.05+bob,dz+.48,.42,.42,.40,[.78,.64,.48]);
      cube(dx-.32,1.60+bob,dz+.45,.17,.50,.17,[.68,.56,.42]);cube(dx+.32,1.60+bob,dz+.45,.17,.50,.17,[.68,.56,.42]);
      cube(dx-.14,1.05,dz+.48,.17,.42,.20,[.19,.22,.25]);cube(dx+.14,1.05,dz+.48,.17,.42,.20,[.19,.22,.25]);
      cube(dx,2.42+bob,dz+.46,.17,.17,.17,st);if(a.status==='waiting_approval')cube(dx+.44,2.58,dz+.4,.19,.19,.19,[.96,.52,.18]);
    });
  }
  function draw(now){
    if(!ready||lost)return;var w=canvas.clientWidth||900,h=canvas.clientHeight||520,dpr=Math.min(window.devicePixelRatio||1,1.15),cw=Math.max(1,Math.floor(w*dpr)),ch=Math.max(1,Math.floor(h*dpr));
    if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;gl.viewport(0,0,cw,ch);}gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    persp(projection,Math.PI/4.1,cw/Math.max(1,ch),.1,90);var eye=[Math.cos(pitch)*Math.sin(yaw)*radius,Math.sin(pitch)*radius,Math.cos(pitch)*Math.cos(yaw)*radius];look(view,eye,[0,.25,0],[0,1,0]);mul(vp,projection,view);
    cube(0,-.55,0,27,.24,19.2,[.075,.071,.063]);cube(0,-.40,0,26.6,.08,18.8,[.10,.095,.083]);
    roomAgents.forEach(function(g){drawRoom(g,now);});
    cube(0,.02,0,1.2,.1,17.2,[.13,.12,.10]);cube(0,.02,0,25.7,.1,.6,[.13,.12,.10]);
    cube(0,.55,-8.9,7.5,1,.28,[.16,.13,.095]);cube(-3.6,1.15,-8.72,.18,.22,.08,[.78,.58,.22]);cube(0,1.15,-8.72,.18,.22,.08,[.78,.58,.22]);cube(3.6,1.15,-8.72,.18,.22,.08,[.78,.58,.22]);
    labelsPosition();framesRendered++;
  }
  function stop(){if(raf){cancelAnimationFrame(raf);raf=0;}}
  function start(){
    if(!ready||raf||lost)return;
    function frame(now){raf=0;var t=document.getElementById('tab-office');if(!t||!t.classList.contains('active'))return;if(!lastFrame||now-lastFrame>52){lastFrame=now;draw(now);}raf=requestAnimationFrame(frame);}
    raf=requestAnimationFrame(frame);
  }
  function checkVisibility(){var t=document.getElementById('tab-office');if(t&&t.classList.contains('active'))start();else stop();}
  canvas.addEventListener('pointerdown',function(e){dragging=true;lastX=e.clientX;lastY=e.clientY;try{canvas.setPointerCapture(e.pointerId);}catch(_){}});
  canvas.addEventListener('pointermove',function(e){if(!dragging)return;var dx=e.clientX-lastX,dy=e.clientY-lastY;lastX=e.clientX;lastY=e.clientY;yaw-=dx*.008;pitch=Math.max(.18,Math.min(1.27,pitch+dy*.006));});
  canvas.addEventListener('pointerup',function(){dragging=false;});canvas.addEventListener('pointercancel',function(){dragging=false;});
  canvas.addEventListener('wheel',function(e){e.preventDefault();radius=Math.max(13,Math.min(39,radius+(e.deltaY>0?1.2:-1.2)));},{passive:false});
  canvas.addEventListener('keydown',function(e){if(e.key==='ArrowLeft')yaw-=.12;else if(e.key==='ArrowRight')yaw+=.12;else if(e.key==='ArrowUp')pitch=Math.min(1.27,pitch+.08);else if(e.key==='ArrowDown')pitch=Math.max(.18,pitch-.08);else if(e.key==='+'||e.key==='=')radius=Math.max(13,radius-1.5);else if(e.key==='-')radius=Math.min(39,radius+1.5);else return;e.preventDefault();});
  canvas.addEventListener('webglcontextlost',function(e){e.preventDefault();lost=true;stop();var m=document.getElementById('office3dFallbackMessage');m.hidden=false;m.textContent='فُقد اتصال الرسوميات مؤقتاً. أعد تحميل الصفحة لإعادة تشغيل المشهد.';});
  var reset=document.getElementById('office3dReset');if(reset)reset.onclick=function(){yaw=-.72;pitch=.72;radius=25;};
  function startManagerPlan(){
    if(typeof window.switchTab==='function')window.switchTab('chat');
    var mode=document.querySelector('.mode-btn[data-chatmode="assistant"]');
    if(mode)mode.click();
    else if(typeof window.switchChatMode==='function')window.switchChatMode('assistant');
    var input=document.getElementById('assistantChatInput');
    if(!input)return;
    input.value='يا مدير عام، راجع ما هو متاح لك فعلاً من معلومات وطلبات ومهام الشركة، ثم جهّز خطة تشغيل لليوم بأهم ثلاث أولويات قابلة للتنفيذ، ووزّع المهام على الموظفين المناسبين. اذكر ما ينقصك من بيانات، وافصل ما يحتاج موافقتي. لا تنشر أو تراسل أو تنفق أو تنفّذ أي إجراء خارجي. اعرض الخطة أولاً للمراجعة.';
    input.dispatchEvent(new Event('input',{bubbles:true}));
    input.focus();
    /* Do not overwrite an earlier GM plan awaiting the CEO's decision. */
    var activeSession = typeof assistantSession !== 'undefined' ? assistantSession : null;
    if(activeSession && (activeSession.status==='awaiting_confirmation' || activeSession.status==='awaiting_execution')){
      return;
    }
    /* The button explicitly asks the GM for a plan. Send that request now;
       creating tasks still requires the separate CEO confirmation in chat. */
    var form=document.getElementById('assistantChatForm');
    if(form && typeof form.requestSubmit==='function')form.requestSubmit();
    else if(typeof assistantSend==='function')assistantSend(input.value);
  }
  var startWorkButton=document.getElementById('office3dStartWork');if(startWorkButton)startWorkButton.addEventListener('click',startManagerPlan);
  if(typeof ResizeObserver==='function')new ResizeObserver(function(){if(ready)draw(performance.now());}).observe(canvas);else window.addEventListener('resize',function(){if(ready)draw(performance.now());});
  var tab=document.getElementById('tab-office');if(tab&&typeof MutationObserver==='function')new MutationObserver(checkVisibility).observe(tab,{attributes:true,attributeFilter:['class']});
  document.addEventListener('visibilitychange',checkVisibility);window.addEventListener('mdm1-office-data',function(){lastSnapshot='';refresh();});
  function refresh(){
    var s=dataSnapshot(),aa=s.agents.slice(0,60),tt=Array.isArray(s.state.tasks)?s.state.tasks:[],sig=aa.map(function(a){return [a.id,a.status,a.bubble].join(':');}).join('|')+'#'+tt.map(function(t){return [t.id,t.status,t.agentId,t.title].join(':');}).join('|');
    if(sig===lastSnapshot)return;lastSnapshot=sig;agents=aa;tasks=tt;roomAgents=rooms.map(function(r,i){return {room:r,index:i,employees:agents.filter(function(a){return r.zones.indexOf(a.zone)!==-1;})};});
    var n=document.getElementById('office3dNameplates'),r=document.getElementById('office3dRoomLabels');n.textContent='';r.textContent='';labels={};roomLabels={};
    roomAgents.forEach(function(g){var tag=document.createElement('div');tag.className='office3d-room-label';tag.textContent=g.room.title;r.appendChild(tag);roomLabels[g.index]=tag;
      g.employees.forEach(function(a){var b=document.createElement('button');b.type='button';b.className='office3d-nameplate';b.setAttribute('aria-label','عرض الموظف '+String(a.name||a.id));
        var av=document.createElement('span');av.className='office3d-name-avatar';av.textContent=String(a.avatar||'🤖');var nm=document.createElement('span');nm.className='office3d-name-text';nm.textContent=String(a.name||a.id||'موظف');
        var st=document.createElement('span');st.className='office3d-name-state';st.textContent=statusText(a);b.appendChild(av);b.appendChild(nm);b.appendChild(st);b.addEventListener('click',function(){select(a.id);});n.appendChild(b);labels[a.id]=b;});
    });
    var counts={available:0,working:0,waiting_approval:0,offline:0};agents.forEach(function(a){if(counts[a.status]!==undefined)counts[a.status]++;});
    var busy=tasks.filter(function(t){return t.status==='queued'||t.status==='working';}).length,review=tasks.filter(function(t){return t.status==='needs_review';}).length;
    document.getElementById('office3dSummary').textContent='موظفون: '+agents.length+' • مهام نشطة: '+busy+' • للمراجعة: '+review+' • متاح: '+counts.available+' • يعمل: '+counts.working+' • ينتظر: '+counts.waiting_approval;
    var pendingApprovals=Array.isArray(s.state.approvals)&&s.state.approvals.some(function(a){return a&&a.status==='pending';});
    var openWork=tasks.some(function(task){return ['queued','working','needs_review','failed'].indexOf(task.status)!==-1;});
    var idlePrompt=document.getElementById('office3dIdlePrompt');
    if(idlePrompt)idlePrompt.hidden=!!(openWork||pendingApprovals);
    inspector();
  }
  function taskFor(id){return tasks.find(function(t){return t.agentId===id&&(t.status==='queued'||t.status==='working');});}
  function statusText(a){var t=taskFor(a.id),s=statusMap[a.status||'available']||statusMap.available;return t?(t.status==='queued'?'في الطابور':'ينفذ مهمة'):s.label;}
  function inspector(){
    var p=document.getElementById('office3dInspector'),a=agents.find(function(x){return x.id===selectedId;});if(!a){p.classList.add('is-empty');p.textContent='اضغط على اسم أي موظف في المشهد لعرض عمله.';return;}
    p.classList.remove('is-empty');p.textContent='';var t=document.createElement('strong');t.textContent=String(a.avatar||'🤖')+' '+String(a.name||a.id);
    var role=document.createElement('span');role.textContent=String(a.department||'')+' — '+statusText(a);var b=document.createElement('p');b.textContent=String(a.bubble||'لا توجد رسالة حالة حالياً.');
    var task=tasks.filter(function(x){return x.agentId===a.id;}).sort(function(x,y){return String(y.createdAt||'').localeCompare(String(x.createdAt||''));})[0];var d=document.createElement('p');d.textContent=task?'آخر مهمة: '+String(task.title||'')+' — '+String(task.status||''):'لا توجد مهام مسجلة لهذا الموظف.';p.appendChild(t);p.appendChild(role);p.appendChild(b);p.appendChild(d);
  }
  function select(id){selectedId=id;inspector();Object.keys(labels).forEach(function(k){labels[k].classList.toggle('selected',k===id);});}
  refresh();
  window.MDM1Office3D={status:function(){return {ready:ready&&!lost,webgl:!!gl,framesRendered:framesRendered,employees:agents.length,rooms:rooms.length,activeTasks:tasks.filter(function(t){return t.status==='queued'||t.status==='working';}).length};},refresh:refresh,select:select,reset:function(){yaw=-.72;pitch=.72;radius=25;},dispose:function(){stop();if(timer)clearInterval(timer);if(gl&&buffer)gl.deleteBuffer(buffer);ready=false;}};
  if(!init())return;
  timer=setInterval(function(){refresh();checkVisibility();},1800);checkVisibility();
})();