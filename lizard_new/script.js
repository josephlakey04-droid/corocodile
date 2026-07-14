const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
function resize(){ canvas.width = innerWidth; canvas.height = innerHeight; }
resize();
window.addEventListener('resize', resize);

// ---------- INPUT ----------
const mouse = { x: innerWidth/2, y: innerHeight/2, down: false };
let petting = false;
window.addEventListener('mousemove', e => { mouse.x = e.clientX; mouse.y = e.clientY; });
window.addEventListener('mousedown', e => {
  mouse.down = true;
  const d = Math.hypot(e.clientX - spine[0].x, e.clientY - spine[0].y);
  if (d < 130) petting = true;
});
window.addEventListener('mouseup', () => { mouse.down = false; petting = false; });
window.addEventListener('touchmove', e => {
  if (e.touches[0]) { mouse.x = e.touches[0].clientX; mouse.y = e.touches[0].clientY; }
}, { passive: true });
window.addEventListener('touchstart', e => {
  if (e.touches[0]) {
    const d = Math.hypot(e.touches[0].clientX - spine[0].x, e.touches[0].clientY - spine[0].y);
    if (d < 130) petting = true;
  }
}, { passive: true });
window.addEventListener('touchend', () => { petting = false; });

// ---------- SPINE (chain / follow-the-leader) ----------
const N = 17;
const SEG_LEN = 17;
const MAX_SPEED = 6;
let spine = [];
for (let i = 0; i < N; i++) {
  spine.push({ x: innerWidth/2 - i*SEG_LEN, y: innerHeight/2 });
}

const WIDTHS = [16,20,25,29,32,33,32,30,27,23,19,15,11,8,5,3,1];

function segDir(i){
  const a = spine[Math.max(0,i-1)];
  const b = spine[Math.min(N-1,i+1)];
  const dx = b.x-a.x, dy = b.y-a.y;
  const len = Math.hypot(dx,dy) || 1;
  return { x: dx/len, y: dy/len };
}
function perpAt(i){
  const d = segDir(i);
  return { x: -d.y, y: d.x };
}

function updateSpine(){
  if (!petting){
    const dx = mouse.x - spine[0].x, dy = mouse.y - spine[0].y;
    const dist = Math.hypot(dx,dy);
    if (dist > 1){
      const speed = Math.min(dist, MAX_SPEED);
      spine[0].x += dx/dist*speed;
      spine[0].y += dy/dist*speed;
    }
  } else {
    spine[0].x += Math.sin(Date.now()/180)*0.2;
    spine[0].y += Math.cos(Date.now()/230)*0.15;
  }
  for (let i=1;i<N;i++){
    const dx = spine[i].x - spine[i-1].x, dy = spine[i].y - spine[i-1].y;
    const dist = Math.hypot(dx,dy) || 0.0001;
    const diff = (dist - SEG_LEN)/dist;
    spine[i].x -= dx*diff;
    spine[i].y -= dy*diff;
  }
}

// ---------- LEGS (6 legs, 2-bone IK, tripod-ish gait) ----------
const THIGH = 24, SHIN = 27, LEG_SPREAD = 26, STEP_THRESHOLD = 32, STEP_FRAMES = 9, LIFT_HEIGHT = 10;

const legs = [
  { idx: 3,  side: -1 }, { idx: 3,  side: 1 },
  { idx: 7,  side: -1 }, { idx: 7,  side: 1 },
  { idx: 11, side: -1 }, { idx: 11, side: 1 },
].map((l,i) => ({
  ...l,
  foot: { x:0, y:0 },
  stepping: false,
  from: { x:0, y:0 },
  to: { x:0, y:0 },
  stepT: 0,
  lift: 0,
  phase: i * 0.35
}));

function idealFoot(leg){
  const p = perpAt(leg.idx);
  const sh = shoulderPos(leg);
  return { x: sh.x + p.x*leg.side*LEG_SPREAD, y: sh.y + p.y*leg.side*LEG_SPREAD };
}
function shoulderPos(leg){
  const p = perpAt(leg.idx);
  const w = WIDTHS[leg.idx];
  return { x: spine[leg.idx].x + p.x*leg.side*w*0.45, y: spine[leg.idx].y + p.y*leg.side*w*0.45 };
}

// init feet at rest positions
legs.forEach(leg => { const f = idealFoot(leg); leg.foot.x = f.x; leg.foot.y = f.y; });

function easeInOutQuad(t){ return t<0.5 ? 2*t*t : 1-Math.pow(-2*t+2,2)/2; }

function updateLegs(){
  legs.forEach(leg => {
    if (!leg.stepping){
      const target = idealFoot(leg);
      const d = Math.hypot(target.x-leg.foot.x, target.y-leg.foot.y);
      if (!petting && d > STEP_THRESHOLD){
        leg.stepping = true;
        leg.stepT = 0;
        leg.from.x = leg.foot.x; leg.from.y = leg.foot.y;
        const p = perpAt(leg.idx);
        leg.to.x = target.x + p.x*leg.side*6;
        leg.to.y = target.y + p.y*leg.side*6;
      }
    } else {
      leg.stepT += 1/STEP_FRAMES;
      const t = Math.min(1, leg.stepT);
      const e = easeInOutQuad(t);
      leg.foot.x = leg.from.x + (leg.to.x-leg.from.x)*e;
      leg.foot.y = leg.from.y + (leg.to.y-leg.from.y)*e;
      leg.lift = Math.sin(t*Math.PI) * LIFT_HEIGHT;
      if (t >= 1){ leg.stepping = false; leg.lift = 0; }
    }
  });
}

function solveIK(S, F, l1, l2, side){
  let dx = F.x-S.x, dy = F.y-S.y;
  let d = Math.hypot(dx,dy) || 0.0001;
  d = Math.min(d, l1+l2-0.5);
  d = Math.max(d, Math.abs(l1-l2)+0.5);
  const a = (l1*l1 - l2*l2 + d*d)/(2*d);
  const h = Math.sqrt(Math.max(0, l1*l1 - a*a));
  const mx = S.x + dx*(a/d), my = S.y + dy*(a/d);
  const nx = -dy/d, ny = dx/d;
  return { x: mx + nx*h*side, y: my + ny*h*side };
}

// ---------- HEARTS (petting feedback) ----------
let hearts = [];
let heartTimer = 0;
function updateHearts(){
  if (petting){
    heartTimer--;
    if (heartTimer <= 0){
      heartTimer = 14;
      hearts.push({
        x: spine[0].x + (Math.random()-0.5)*40,
        y: spine[0].y - 20,
        vy: -0.7 - Math.random()*0.4,
        vx: (Math.random()-0.5)*0.4,
        life: 1
      });
    }
  }
  hearts.forEach(h => { h.x += h.vx; h.y += h.vy; h.life -= 0.013; });
  hearts = hearts.filter(h => h.life > 0);
}

// ---------- BLINK ----------
let blinkTimer = 200 + Math.random()*200;
let blinking = false;
function updateBlink(){
  if (petting) return;
  blinkTimer--;
  if (blinkTimer <= 0){
    blinking = !blinking;
    blinkTimer = blinking ? 8 : (200 + Math.random()*200);
  }
}

// ---------- DRAWING ----------
const INK = '#5b3a1a';
const INK_LIGHT = '#8a5a2b';

function drawLeg(leg){
  const S = shoulderPos(leg);
  const F = { x: leg.foot.x, y: leg.foot.y - leg.lift };
  const knee = solveIK(S, F, THIGH, SHIN, leg.side);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(S.x, S.y);
  ctx.lineTo(knee.x, knee.y);
  ctx.lineTo(F.x, F.y);
  ctx.stroke();
  // little claws
  const dx = F.x-knee.x, dy = F.y-knee.y;
  const len = Math.hypot(dx,dy) || 1;
  const dirx = dx/len, diry = dy/len;
  const px = -diry, py = dirx;
  ctx.lineWidth = 2;
  for (const s of [-1, 0, 1]){
    ctx.beginPath();
    ctx.moveTo(F.x, F.y);
    ctx.lineTo(F.x + dirx*7 + px*s*4, F.y + diry*7 + py*s*4);
    ctx.stroke();
  }
}

function drawBody(){
  const left = [], right = [];
  for (let i=0;i<N;i++){
    const p = perpAt(i), w = WIDTHS[i];
    left.push({ x: spine[i].x + p.x*w/2, y: spine[i].y + p.y*w/2 });
    right.push({ x: spine[i].x - p.x*w/2, y: spine[i].y - p.y*w/2 });
  }
  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i=1;i<N;i++) ctx.lineTo(left[i].x, left[i].y);
  for (let i=N-1;i>=0;i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
  ctx.fillStyle = 'rgba(107,66,38,0.10)';
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // wood-grain rib ticks
  ctx.strokeStyle = INK_LIGHT;
  ctx.lineWidth = 1.2;
  for (let i=1;i<N-1;i+=2){
    ctx.beginPath();
    ctx.moveTo(left[i].x, left[i].y);
    ctx.lineTo(right[i].x, right[i].y);
    ctx.stroke();
  }

  // dorsal zigzag spikes
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i=1;i<N-2;i++){
    const p = perpAt(i);
    const w = WIDTHS[i];
    const h = (i % 2 === 0) ? 11 : 4;
    const ax = spine[i].x + p.x*(w/2 + h);
    const ay = spine[i].y + p.y*(w/2 + h);
    if (i === 1) ctx.moveTo(ax, ay); else ctx.lineTo(ax, ay);
  }
  ctx.stroke();
}

function drawHead(){
  const fx = spine[0].x - spine[1].x, fy = spine[0].y - spine[1].y;
  const flen = Math.hypot(fx,fy) || 1;
  const fdx = fx/flen, fdy = fy/flen;
  const p = perpAt(0);
  const snoutTip = { x: spine[0].x + fdx*30, y: spine[0].y + fdy*30 };
  const snoutMid = { x: spine[0].x + fdx*16, y: spine[0].y + fdy*16 };
  const cheekL = { x: spine[0].x + p.x*9, y: spine[0].y + p.y*9 };
  const cheekR = { x: spine[0].x - p.x*9, y: spine[0].y - p.y*9 };

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';

  // upper jaw
  ctx.beginPath();
  ctx.moveTo(cheekL.x, cheekL.y);
  ctx.quadraticCurveTo(snoutMid.x + p.x*7, snoutMid.y + p.y*7, snoutTip.x, snoutTip.y);
  ctx.stroke();
  // lower jaw
  ctx.beginPath();
  ctx.moveTo(cheekR.x, cheekR.y);
  ctx.quadraticCurveTo(snoutMid.x - p.x*6, snoutMid.y - p.y*6, snoutTip.x, snoutTip.y);
  ctx.stroke();
  // mouth line
  ctx.strokeStyle = INK_LIGHT;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(spine[0].x, spine[0].y);
  ctx.lineTo(snoutTip.x, snoutTip.y);
  ctx.stroke();
  // teeth
  ctx.fillStyle = '#f2e9dc';
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1;
  for (let t=0.25; t<0.95; t+=0.22){
    const bx = snoutMid.x + (snoutTip.x-snoutMid.x)*t;
    const by = snoutMid.y + (snoutTip.y-snoutMid.y)*t;
    ctx.beginPath();
    ctx.moveTo(bx - p.x*3, by - p.y*3);
    ctx.lineTo(bx, by + 5);
    ctx.lineTo(bx + p.x*3, by + p.y*3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  // nostrils
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.arc(snoutTip.x - fdx*4 + p.x*3, snoutTip.y - fdy*4 + p.y*3, 1.4, 0, Math.PI*2);
  ctx.arc(snoutTip.x - fdx*4 - p.x*3, snoutTip.y - fdy*4 - p.y*3, 1.4, 0, Math.PI*2);
  ctx.fill();

  // eyes
  const eyeBase = spine[1];
  const ep = perpAt(1);
  [1,-1].forEach(side => {
    const ex = eyeBase.x + ep.x*side*8 + fdx*6;
    const ey = eyeBase.y + ep.y*side*8 + fdy*6;
    if (petting){
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(ex, ey, 4, Math.PI*0.15, Math.PI*0.85);
      ctx.stroke();
    } else if (blinking){
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(ex-4, ey);
      ctx.lineTo(ex+4, ey);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#e9c96b';
      ctx.beginPath();
      ctx.arc(ex, ey, 4.2, 0, Math.PI*2);
      ctx.fill();
      ctx.strokeStyle = INK;
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(ex, ey, 1.6, 0, Math.PI*2);
      ctx.fill();
    }
  });
}

function drawHearts(){
  ctx.font = '18px serif';
  ctx.textAlign = 'center';
  hearts.forEach(h => {
    ctx.globalAlpha = Math.max(0, h.life);
    ctx.fillStyle = '#c0392b';
    ctx.fillText('❤', h.x, h.y);
  });
  ctx.globalAlpha = 1;
}

function draw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  legs.forEach(drawLeg);
  drawBody();
  drawHead();
  drawHearts();
}

function tick(){
  updateSpine();
  updateLegs();
  updateHearts();
  updateBlink();
  draw();
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
