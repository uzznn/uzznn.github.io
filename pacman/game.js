(() => {
  'use strict';

  const cv  = document.getElementById('game');
  const ctx = cv.getContext('2d');
  const W = 448, H = 496;
  cv.width  = W;
  cv.height = H;

  const FONT  = '"Courier New", monospace';
  const KFONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif';

  /* ── 맵 (28열 × 31행) ── 모든 행 정확히 28자 */
  const MAP_SRC = [
    '############################',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#o####.#####.##.#####.####o#',
    '#.####.#####.##.#####.####.#',
    '#..........................#',
    '#.####.##.########.##.####.#',
    '#.####.##.########.##.####.#',
    '#......##....##....##......#',
    '######.##### ## #####.######',
    '######.##### ## #####.######',
    '######.##          ##.######',
    '######.## ###  ### ##.######',
    '######.## #      # ##.######',
    '      .   #GGGG  #   .      ',
    '######.## #      # ##.######',
    '######.## ######## ##.######',
    '######.##          ##.######',
    '######.## ######## ##.######',
    '######.## ######## ##.######',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#.####.#####.##.#####.####.#',
    '#o..##.......P .......##..o#',
    '###.##.##.########.##.##.###',
    '###.##.##.########.##.##.###',
    '#......##....##....##......#',
    '#.##########.##.##########.#',
    '#.##########.##.##########.#',
    '#..........................#',
    '############################',
  ];

  const ROWS = MAP_SRC.length;
  const COLS = MAP_SRC[0].length;
  const CS   = W / COLS;
  const HUD  = 40;

  // 캔버스 높이를 맵 + HUD에 맞게 재설정
  cv.height = ROWS * CS + HUD * 2;
  const CH = cv.height;

  const T = { WALL:0, DOT:1, POWER:2, EMPTY:3 };

  let map = [], totalDots = 0, pacStart = {r:23,c:13}, ghostStarts = [];

  function buildMap() {
    map = []; totalDots = 0; ghostStarts = [];
    for (let r = 0; r < ROWS; r++) {
      map[r] = [];
      for (let c = 0; c < COLS; c++) {
        const ch = MAP_SRC[r][c];
        if      (ch === '#') map[r][c] = T.WALL;
        else if (ch === '.') { map[r][c] = T.DOT;   totalDots++; }
        else if (ch === 'o') { map[r][c] = T.POWER; totalDots++; }
        else if (ch === 'P') { map[r][c] = T.DOT;   totalDots++; pacStart = {r,c}; }
        else if (ch === 'G') { map[r][c] = T.EMPTY; ghostStarts.push({r,c}); }
        else                  map[r][c] = T.EMPTY;
      }
    }
    if (!ghostStarts.length) ghostStarts = [{r:14,c:13}];
  }

  /* ── 좌표 변환 ── */
  function cellToPixel(r, c) {
    return { x: c * CS + CS / 2, y: r * CS + CS / 2 + HUD };
  }
  function pixelToCell(x, y) {
    return { r: Math.floor((y - HUD) / CS), c: Math.floor(x / CS) };
  }
  function tileAt(r, c) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return T.WALL;
    return map[r][c];
  }
  function isWallAt(r, c) { return tileAt(r,c) === T.WALL; }

  /* ── 상태 ── */
  let state = 'title', score = 0, hi = 0, lives = 3, dotsEaten = 0, level = 1;
  let t = 0, blink = 0, deadTimer = 0, clearTimer = 0, deadPending = false;
  try { hi = +localStorage.getItem('pacman_hi') || 0; } catch(e){}

  /* ── 팩맨 ── */
  let pac = {};
  function resetPac() {
    const {x,y} = cellToPixel(pacStart.r, pacStart.c);
    pac = { x, y, dir:{x:0,y:0}, next:{x:-1,y:0}, speed:CS*7, mouth:0, mouthDir:1, angle:0, alive:true };
  }

  /* ── 고스트 ── */
  const GCOL = ['#FF0000','#FFB8FF','#00FFFF','#FFB852'];
  const GNAME = ['Blinky','Pinky','Inky','Clyde'];
  let ghosts = [];
  function resetGhosts() {
    ghosts = GNAME.map((name,i) => {
      const gs = ghostStarts[i % ghostStarts.length];
      const {x,y} = cellToPixel(gs.r, gs.c);
      return { name, x, y, dir:{x:i%2===0?1:-1,y:0}, speed:CS*6, mode:'scatter',
               frightenedT:0, exitDelay:i*2, inHouse:true, color:GCOL[i] };
    });
  }

  /* ── 오디오 ── */
  let AC = null, muted = false;
  function initAudio() {
    if (AC) return;
    try { AC = new (window.AudioContext||window.webkitAudioContext)(); } catch(e){}
  }
  function beep(freq,dur,type,vol,end) {
    if (muted||!AC) return;
    try {
      const o=AC.createOscillator(), g=AC.createGain(), now=AC.currentTime;
      o.type=type||'square';
      o.frequency.setValueAtTime(freq,now);
      if(end) o.frequency.exponentialRampToValueAtTime(end,now+dur);
      g.gain.setValueAtTime(vol||0.04,now);
      g.gain.exponentialRampToValueAtTime(0.0001,now+dur);
      o.connect(g); g.connect(AC.destination);
      o.start(now); o.stop(now+dur);
    } catch(e){}
  }
  const sfx = {
    dot:   ()=>beep(440,0.05,'square',0.02),
    power: ()=>beep(200,0.15,'sawtooth',0.06,400),
    eat:   ()=>beep(300,0.2,'sawtooth',0.05,80),
    die:   ()=>[440,415,392,370,349,330,311,294,277,262,247,233,220]
                 .forEach((f,i)=>setTimeout(()=>beep(f,0.09,'square',0.05),i*80)),
    start: ()=>[440,494,523,587,659,698,784]
                 .forEach((f,i)=>setTimeout(()=>beep(f,0.1,'square',0.04),i*90)),
    clear: ()=>[523,659,784,1047]
                 .forEach((f,i)=>setTimeout(()=>beep(f,0.15,'square',0.05),i*120)),
  };

  /* ── 입력 ── */
  const keys = {};
  let swipeStart = null;
  function tryStart() {
    if (state==='title'||state==='gameover'||state==='clear') startGame();
  }
  addEventListener('keydown', e => {
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space'].includes(e.code)) e.preventDefault();
    keys[e.code]=true; initAudio();
    if(e.repeat) return;
    if(e.code==='Enter'||e.code==='Space') tryStart();
    if(e.code==='KeyP'||e.code==='Escape'){
      if(state==='play') state='pause';
      else if(state==='pause') state='play';
    }
    if(e.code==='KeyM') muted=!muted;
  });
  addEventListener('keyup', e=>{keys[e.code]=false;});
  addEventListener('blur', ()=>{
    for(const k in keys) keys[k]=false;
    if(state==='play') state='pause';
  });
  cv.addEventListener('pointerdown', e=>{
    initAudio(); swipeStart={x:e.clientX,y:e.clientY};
    tryStart(); if(state==='pause') state='play';
  });
  cv.addEventListener('pointerup', e=>{
    if(!swipeStart) return;
    const dx=e.clientX-swipeStart.x, dy=e.clientY-swipeStart.y;
    const adx=Math.abs(dx), ady=Math.abs(dy);
    if(Math.max(adx,ady)<15){swipeStart=null;return;}
    if(adx>ady) pac.next={x:dx>0?1:-1,y:0};
    else        pac.next={x:0,y:dy>0?1:-1};
    swipeStart=null;
  });
  cv.addEventListener('contextmenu',e=>e.preventDefault());
  cv.focus();

  /* ── 게임 흐름 ── */
  function startGame() {
    score=0; lives=3; dotsEaten=0; level=1; deadPending=false;
    buildMap(); resetPac(); resetGhosts();
    state='play'; sfx.start();
  }
  function nextLevel() {
    level++; dotsEaten=0; deadPending=false;
    buildMap(); resetPac(); resetGhosts();
    pac.speed = CS * Math.min(10, 7+level*0.25);
    ghosts.forEach(g=>{ g.speed = CS * Math.min(9, 6+level*0.2); });
  }

  /* ── 이동 헬퍼 ── */
  function snapCenter(px,py) {
    const c=Math.floor(px/CS), r=Math.floor((py-HUD)/CS);
    return { x:c*CS+CS/2, y:r*CS+CS/2+HUD };
  }
  function nearCenter(px,py) {
    const s=snapCenter(px,py);
    return Math.abs(px-s.x)<CS*0.35 && Math.abs(py-s.y)<CS*0.35;
  }
  function canGo(px,py,dx,dy) {
    const nx=px+dx*CS, ny=py+dy*CS;
    const c=pixelToCell(nx,ny);
    return !isWallAt(c.r,c.c);
  }

  /* ── 팩맨 업데이트 ── */
  function updatePac(dt) {
    if (!pac.alive) { deadTimer-=dt; return; }

    if(keys.ArrowLeft ||keys.KeyA) pac.next={x:-1,y:0};
    else if(keys.ArrowRight||keys.KeyD) pac.next={x:1,y:0};
    else if(keys.ArrowUp   ||keys.KeyW) pac.next={x:0,y:-1};
    else if(keys.ArrowDown ||keys.KeyS) pac.next={x:0,y:1};

    if (nearCenter(pac.x,pac.y)) {
      const s=snapCenter(pac.x,pac.y);
      pac.x=s.x; pac.y=s.y;
      // next 방향 전환 시도
      if((pac.next.x||pac.next.y) && canGo(pac.x,pac.y,pac.next.x,pac.next.y)) {
        pac.dir={...pac.next};
      }
      // 현재 방향 막히면 정지
      if((pac.dir.x||pac.dir.y) && !canGo(pac.x,pac.y,pac.dir.x,pac.dir.y)) {
        pac.dir={x:0,y:0};
      }
    }

    pac.x += pac.dir.x*pac.speed*dt;
    pac.y += pac.dir.y*pac.speed*dt;

    // 터널
    if(pac.x < 0)   pac.x = W;
    if(pac.x > W)   pac.x = 0;

    // 각도
    if(pac.dir.x>0)  pac.angle=0;
    else if(pac.dir.x<0) pac.angle=Math.PI;
    else if(pac.dir.y<0) pac.angle=-Math.PI/2;
    else if(pac.dir.y>0) pac.angle=Math.PI/2;

    // 입 애니메이션
    if(pac.dir.x||pac.dir.y) {
      pac.mouth+=pac.mouthDir*4.5*dt;
      if(pac.mouth>=1){pac.mouth=1;pac.mouthDir=-1;}
      if(pac.mouth<=0){pac.mouth=0;pac.mouthDir=1;}
    }

    // 도트 먹기
    const cell=pixelToCell(pac.x,pac.y);
    if(cell.r>=0&&cell.r<ROWS&&cell.c>=0&&cell.c<COLS) {
      const tile=map[cell.r][cell.c];
      if(tile===T.DOT) {
        map[cell.r][cell.c]=T.EMPTY; score+=10; dotsEaten++; sfx.dot();
        if(dotsEaten>=totalDots){state='clear';clearTimer=2.5;sfx.clear();}
      } else if(tile===T.POWER) {
        map[cell.r][cell.c]=T.EMPTY; score+=50; dotsEaten++; sfx.power();
        ghosts.forEach(g=>{if(g.mode!=='eaten'){g.mode='frightened';g.frightenedT=Math.max(4,7-level*0.4);}});
        if(dotsEaten>=totalDots){state='clear';clearTimer=2.5;sfx.clear();}
      }
    }
  }

  /* ── 고스트 AI ── */
  const GDIRS=[{x:1,y:0},{x:-1,y:0},{x:0,y:1},{x:0,y:-1}];
  function ghostTarget(g) {
    if(g.mode==='frightened') return null;
    if(g.mode==='eaten') return cellToPixel(ghostStarts[0].r,ghostStarts[0].c);
    if(g.name==='Blinky') return {x:pac.x,y:pac.y};
    if(g.name==='Pinky')  return {x:pac.x+pac.dir.x*CS*4,y:pac.y+pac.dir.y*CS*4};
    if(g.name==='Inky') {
      const b=ghosts[0];
      const ax=pac.x+pac.dir.x*CS*2, ay=pac.y+pac.dir.y*CS*2;
      return {x:ax+(ax-b.x),y:ay+(ay-b.y)};
    }
    return Math.hypot(g.x-pac.x,g.y-pac.y)>CS*8?{x:pac.x,y:pac.y}:{x:0,y:CH};
  }
  function chooseDir(g) {
    const tgt=ghostTarget(g), rev={x:-g.dir.x,y:-g.dir.y};
    let best=null, bv=Infinity;
    for(const d of GDIRS) {
      if(d.x===rev.x&&d.y===rev.y) continue;
      const nx=g.x+d.x*CS, ny=g.y+d.y*CS;
      const c=pixelToCell(nx,ny);
      if(isWallAt(c.r,c.c)) continue;
      const v=(g.mode==='frightened'||!tgt)?Math.random():Math.hypot(nx-tgt.x,ny-tgt.y);
      if(v<bv){bv=v;best=d;}
    }
    return best||rev;
  }
  function updateGhost(g,dt) {
    if(g.inHouse){g.exitDelay-=dt;if(g.exitDelay>0)return;g.inHouse=false;}
    if(g.mode==='frightened'){g.frightenedT-=dt;if(g.frightenedT<=0)g.mode='chase';}
    if(nearCenter(g.x,g.y)){
      const s=snapCenter(g.x,g.y); g.x=s.x; g.y=s.y;
      g.dir=chooseDir(g);
    }
    const spd=g.mode==='frightened'?g.speed*0.5:g.mode==='eaten'?g.speed*1.8:g.speed;
    const nx=g.x+g.dir.x*spd*dt, ny=g.y+g.dir.y*spd*dt;
    const c=pixelToCell(nx,ny);
    if(!isWallAt(c.r,c.c)){g.x=nx;g.y=ny;}
    else g.dir=chooseDir(g);
    if(g.x<0) g.x=W; if(g.x>W) g.x=0;
    if(g.mode==='eaten'){
      const hp=cellToPixel(ghostStarts[0].r,ghostStarts[0].c);
      if(Math.hypot(g.x-hp.x,g.y-hp.y)<CS*0.6) g.mode='scatter';
    }
  }

  /* ── 충돌 ── */
  function checkCol() {
    if(!pac.alive||deadPending) return;
    for(const g of ghosts) {
      if(Math.hypot(g.x-pac.x,g.y-pac.y)>CS*0.8) continue;
      if(g.mode==='frightened'){g.mode='eaten';score+=200;sfx.eat();}
      else if(g.mode!=='eaten'){
        deadPending=true; pac.alive=false; deadTimer=2.0; lives--; sfx.die();
        if(lives<=0){
          setTimeout(()=>{
            state='gameover';
            if(score>hi){hi=score;try{localStorage.setItem('pacman_hi',String(hi));}catch(e){}}
          },2100);
        } else {
          setTimeout(()=>{deadPending=false;resetPac();resetGhosts();state='play';},2100);
        }
        state='dead'; return;
      }
    }
  }

  /* ── 업데이트 ── */
  function update(dt) {
    t+=dt; blink+=dt;
    if(state==='play'||state==='dead'){
      updatePac(dt);
      if(state==='play'){ghosts.forEach(g=>updateGhost(g,dt));checkCol();}
    }
    if(state==='clear'){clearTimer-=dt;if(clearTimer<=0){nextLevel();state='play';}}
  }

  /* ── 그리기 ── */
  function drawMap() {
    for(let r=0;r<ROWS;r++) for(let c=0;c<COLS;c++) {
      const x=c*CS, y=r*CS+HUD, tile=map[r][c];
      if(tile===T.WALL){
        ctx.fillStyle='#1a1aff';
        ctx.fillRect(x+1,y+1,CS-2,CS-2);
        ctx.strokeStyle='#4466ff'; ctx.lineWidth=1;
        ctx.strokeRect(x+2,y+2,CS-4,CS-4);
      } else if(tile===T.DOT){
        ctx.fillStyle='#ffdbac';
        ctx.beginPath();
        ctx.arc(x+CS/2,y+CS/2,CS*0.1,0,Math.PI*2);
        ctx.fill();
      } else if(tile===T.POWER){
        ctx.globalAlpha=0.65+0.35*Math.sin(t*6);
        ctx.fillStyle='#ffdbac';
        ctx.beginPath();
        ctx.arc(x+CS/2,y+CS/2,CS*0.25,0,Math.PI*2);
        ctx.fill();
        ctx.globalAlpha=1;
      }
    }
  }

  function drawPac() {
    ctx.save();
    ctx.translate(pac.x,pac.y);
    if(!pac.alive){
      const prog=Math.max(0,Math.min(1,1-deadTimer/2));
      const a=prog*Math.PI;
      ctx.fillStyle='#FFD700';
      ctx.beginPath();
      if(a<Math.PI-0.05){ctx.moveTo(0,0);ctx.arc(0,0,CS*0.44,a,Math.PI*2-a);ctx.closePath();}
      ctx.fill();
    } else {
      ctx.rotate(pac.angle);
      const ma=pac.mouth*(Math.PI/5);
      ctx.fillStyle='#FFD700';
      ctx.beginPath();
      ctx.moveTo(0,0);
      ctx.arc(0,0,CS*0.44,ma,Math.PI*2-ma);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle='#000';
      ctx.beginPath();
      ctx.arc(CS*0.1,-CS*0.2,CS*0.07,0,Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawGhost(g) {
    const r=CS*0.44;
    let color;
    if(g.mode==='frightened'){
      const bl=g.frightenedT<2&&((t*5)|0)%2===0;
      color=bl?'#fff':'#2121DE';
    } else if(g.mode==='eaten') color=null;
    else color=g.color;

    ctx.save(); ctx.translate(g.x,g.y);
    if(g.mode==='eaten'){
      ctx.fillStyle='#fff';
      for(const sx of[-1,1]){
        ctx.beginPath();ctx.arc(sx*CS*0.16,-CS*0.08,CS*0.1,0,Math.PI*2);ctx.fill();
        ctx.fillStyle='#2121DE';
        ctx.beginPath();ctx.arc(sx*CS*0.16+g.dir.x*CS*0.05,-CS*0.08+g.dir.y*CS*0.05,CS*0.055,0,Math.PI*2);ctx.fill();
        ctx.fillStyle='#fff';
      }
    } else {
      ctx.fillStyle=color;
      ctx.beginPath();ctx.arc(0,0,r,Math.PI,0);
      const sw=r*2/3; ctx.lineTo(r,r*0.5);
      for(let i=2;i>=0;i--){
        const bx=-r+sw*i+sw/2, sgn=i%2===0?1:-1;
        ctx.quadraticCurveTo(bx+sw/2*sgn*0.7,r,bx+sw,r*0.5);
      }
      ctx.closePath(); ctx.fill();
      if(g.mode!=='frightened'){
        ctx.fillStyle='#fff';
        for(const sx of[-1,1]){ctx.beginPath();ctx.arc(sx*CS*0.16,-CS*0.1,CS*0.11,0,Math.PI*2);ctx.fill();}
        ctx.fillStyle='#2121DE';
        for(const sx of[-1,1]){ctx.beginPath();ctx.arc(sx*CS*0.16+g.dir.x*CS*0.06,-CS*0.1+g.dir.y*CS*0.06,CS*0.06,0,Math.PI*2);ctx.fill();}
      } else {
        ctx.fillStyle=color==='#fff'?'#2121DE':'#fff';
        for(const ox of[-CS*0.16,CS*0.16]){ctx.beginPath();ctx.arc(ox,-CS*0.1,CS*0.07,0,Math.PI*2);ctx.fill();}
      }
    }
    ctx.restore();
  }

  function drawHUD() {
    ctx.fillStyle='#000';
    ctx.fillRect(0,0,W,HUD);
    ctx.fillRect(0,CH-HUD,W,HUD);

    ctx.font='bold 12px '+FONT; ctx.textBaseline='top';
    ctx.textAlign='left'; ctx.fillStyle='#ff4d6d'; ctx.fillText('1UP',10,4);
    ctx.fillStyle='#fff'; ctx.font='bold 16px '+FONT;
    ctx.fillText(String(score).padStart(6,'0'),10,18);

    ctx.font='bold 12px '+FONT; ctx.textAlign='center';
    ctx.fillStyle='#ff4d6d'; ctx.fillText('HI-SCORE',W/2,4);
    ctx.fillStyle='#FFD700'; ctx.font='bold 16px '+FONT;
    ctx.fillText(String(hi).padStart(6,'0'),W/2,18);

    ctx.font='bold 12px '+FONT; ctx.textAlign='right';
    ctx.fillStyle='#4cc9f0'; ctx.fillText('Lv.'+level,W-10,4);

    // 목숨
    for(let i=0;i<Math.min(lives-1,5);i++){
      ctx.fillStyle='#FFD700';
      ctx.beginPath();ctx.moveTo(12+i*22,CH-HUD+10);
      ctx.arc(12+i*22,CH-HUD+10,8,0.3,Math.PI*2-0.3);
      ctx.closePath();ctx.fill();
    }
    if(muted){ctx.fillStyle='#888';ctx.font='11px '+FONT;ctx.textAlign='right';ctx.fillText('MUTE',W-10,CH-HUD+6);}
  }

  function txt(s,x,y,sz,color,align,font){
    ctx.font='bold '+sz+'px '+(font||FONT);
    ctx.textAlign=align||'center';
    ctx.textBaseline='middle';
    ctx.fillStyle=color||'#fff';
    ctx.fillText(s,x,y);
  }
  function overlay(a){ctx.fillStyle='rgba(0,0,0,'+a+')';ctx.fillRect(0,0,W,CH);}

  function drawTitle(){
    overlay(0.7);
    const p=1+Math.sin(t*2.5)*0.04;
    ctx.save();ctx.translate(W/2,CH*0.3);ctx.scale(p,p);
    txt('PAC',0,-24,52,'#FFD700');txt('MAN',0,30,52,'#FFD700');
    ctx.restore();
    // 애니메이션 팩맨
    ctx.save();ctx.translate(W/2,CH*0.52);
    const m=0.5+0.5*Math.abs(Math.sin(t*3)),ma=m*(Math.PI/4);
    ctx.fillStyle='#FFD700';ctx.beginPath();ctx.moveTo(0,0);
    ctx.arc(0,0,24,ma,Math.PI*2-ma);ctx.closePath();ctx.fill();
    ctx.restore();
    txt('← → ↑ ↓ / WASD 이동',W/2,CH*0.63,13,'#cfd8ff','center',KFONT);
    txt('P 일시정지   M 음소거',W/2,CH*0.69,13,'#cfd8ff','center',KFONT);
    txt('모바일: 스와이프',W/2,CH*0.74,12,'#8fa0d8','center',KFONT);
    if(((blink*2)|0)%2===0) txt('PRESS ENTER OR SPACE',W/2,CH*0.84,18,'#FFD700');
  }
  function drawGameOver(){
    overlay(0.7);
    txt('GAME',W/2,CH/2-30,48,'#ff4d6d');txt('OVER',W/2,CH/2+22,48,'#ff4d6d');
    txt('SCORE '+score,W/2,CH/2+80,18,'#fff');txt('HI '+hi,W/2,CH/2+106,18,'#FFD700');
    if(((blink*2)|0)%2===0) txt('PRESS ENTER TO RETRY',W/2,CH/2+150,16,'#FFD700');
  }
  function drawClear(){
    overlay(0.5);
    const p=1+Math.sin(t*6)*0.05;
    ctx.save();ctx.translate(W/2,CH/2);ctx.scale(p,p);
    txt('STAGE',0,-20,42,'#7CFC00');txt('CLEAR!',0,26,42,'#7CFC00');
    ctx.restore();
  }

  function draw(){
    ctx.fillStyle='#000';ctx.fillRect(0,0,W,CH);
    drawMap();
    ghosts.forEach(drawGhost);
    drawPac();
    drawHUD();
    if(state==='title')    drawTitle();
    if(state==='gameover') drawGameOver();
    if(state==='clear')    drawClear();
    if(state==='pause'){
      overlay(0.6);
      txt('PAUSE',W/2,CH/2-10,44,'#fff');
      txt('P 또는 터치로 계속하기',W/2,CH/2+36,14,'#cfd8ff','center',KFONT);
    }
  }

  /* ── 메인 루프 ── */
  buildMap(); resetPac(); resetGhosts();
  let last=performance.now();
  function frame(now){
    const dt=Math.min(0.05,(now-last)/1000); last=now;
    if(state!=='pause') update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
