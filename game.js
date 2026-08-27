const canvas = document.getElementById('game-board');
const context = canvas.getContext('2d');
const scoreElement = document.getElementById('score');
const comboElement = document.getElementById('combo');
const bestScoreElement = document.getElementById('best-score');
const statusElement = document.getElementById('status');
const gameOverElement = document.getElementById('game-over');
const finalScoreElement = document.getElementById('final-score');
const finalComboElement = document.getElementById('final-combo');
const finalLevelElement = document.getElementById('final-level');
const gameOverTitle = document.getElementById('game-over-title');
const newBestBadge = document.getElementById('new-best-badge');
const restartButton = document.getElementById('restart-button');
const startScreen = document.getElementById('start-screen');
const startButton = document.getElementById('start-button');
const pauseScreen = document.getElementById('pause-screen');
const resumeButton = document.getElementById('resume-button');
const pauseButton = document.getElementById('pause-button');
const soundToggle = document.getElementById('sound-toggle');
const levelBanner = document.getElementById('level-banner');
const boardWrap = document.querySelector('.board-wrap');

const tileCount = 24;
const tileSize = canvas.width / tileCount;
const directions = { up:{x:0,y:-1}, down:{x:0,y:1}, left:{x:-1,y:0}, right:{x:1,y:0} };

let snake, prevSnake, items, obstacles, direction, nextDirection;
let score = 0, level = 1, combo = 1, bestCombo = 1;
let state = 'idle'; // idle | playing | paused | over
let gameTimer, currentDelay = 135, lastTickTime = 0;
let particles = [], flash = 0, shakeMag = 0, levelBannerTimeout;
let slowUntil = 0, magnetUntil = 0, shieldUntil = 0;
let bestScore = Number(localStorage.getItem('fruit-snake-best') || 0);
bestScoreElement.textContent = bestScore;

const itemSprites = {
	apple:{x:3,y:0}, meat:{x:2,y:0}, poison:{x:0,y:0}, carrot:{x:1,y:0},
	redBottle:{x:1,y:1}, blueBottle:{x:2,y:1}, greenBottle:{x:3,y:1}, shieldBottle:{x:0,y:1}
};
const iconImage = new Image();
iconImage.src = 'icons_32x32.png';

/* ---------------------------- sound engine ---------------------------- */

let audioCtx = null;
let soundOn = localStorage.getItem('fruit-snake-sound') !== 'off';
updateSoundButton();

function ensureAudio() {
	if (!soundOn) return;
	if (!audioCtx) {
		const AC = window.AudioContext || window.webkitAudioContext;
		if (AC) audioCtx = new AC();
	}
	if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function tone(freq, dur, type = 'sine', delay = 0, gain = 0.16) {
	if (!soundOn || !audioCtx) return;
	const osc = audioCtx.createOscillator();
	const g = audioCtx.createGain();
	osc.type = type;
	osc.frequency.value = freq;
	osc.connect(g);
	g.connect(audioCtx.destination);
	const t0 = audioCtx.currentTime + delay;
	g.gain.setValueAtTime(0.0001, t0);
	g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
	g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
	osc.start(t0);
	osc.stop(t0 + dur + 0.03);
}

function playApple() { tone(660, .08, 'triangle'); tone(880, .09, 'triangle', .05); }
function playMeat() { tone(180, .12, 'sawtooth'); tone(120, .16, 'sawtooth', .05); }
function playCarrot() { tone(520, .07, 'square'); tone(780, .07, 'square', .05); tone(1040, .09, 'square', .1); }
function playPoison() { tone(220, .22, 'sawtooth'); tone(140, .28, 'sawtooth', .08); }
function playPotion(color) {
	const freq = color === 'red' ? 300 : color === 'blue' ? 500 : 420;
	tone(freq, .14, 'sine');
	tone(freq * 1.4, .12, 'sine', .06);
}
function playShield() { tone(600, .09, 'sine'); tone(900, .09, 'sine', .06); tone(1200, .11, 'sine', .12); }
function playLevelUp() { [523, 659, 784, 1046].forEach((f, i) => tone(f, .12, 'triangle', i * .08)); }
function playGameOver() { [400, 340, 280, 220].forEach((f, i) => tone(f, .18, 'sawtooth', i * .11, .13)); }
function playClick() { tone(500, .05, 'square', 0, .08); }
function playObstacle() { tone(160, .2, 'square'); tone(90, .25, 'square', .07); }

function updateSoundButton() {
	soundToggle.textContent = soundOn ? '🔊' : '🔇';
	soundToggle.setAttribute('aria-pressed', String(soundOn));
}

soundToggle.addEventListener('click', () => {
	soundOn = !soundOn;
	localStorage.setItem('fruit-snake-sound', soundOn ? 'on' : 'off');
	updateSoundButton();
	if (soundOn) { ensureAudio(); playClick(); }
});

/* ------------------------------ game flow ------------------------------ */

function startGame() {
	ensureAudio();
	snake = [
		{x:12,y:12},{x:11,y:12},{x:10,y:12},
		{x:9,y:12},{x:8,y:12}
	];
	prevSnake = snake.map(s => ({x:s.x, y:s.y}));
	direction = directions.right;
	nextDirection = direction;
	score = 0; level = 1; combo = 1; bestCombo = 1;
	particles = []; flash = 0; shakeMag = 0;
	slowUntil = 0; magnetUntil = 0; shieldUntil = 0;
	obstacles = [];
	state = 'playing';

	scoreElement.textContent = score;
	comboElement.textContent = 'COMBO x1';
	statusElement.textContent = "Eat smart. Don't crash.";
	gameOverElement.hidden = true;
	startScreen.hidden = true;
	pauseScreen.hidden = true;
	pauseButton.hidden = false;
	pauseButton.textContent = 'Pause';
	levelBanner.hidden = true;

	items = [];
	for (let i=0;i<3;i++) spawnItem('apple');
	spawnItem('meat');
	spawnItem('poison');
	spawnItem('carrot');
	spawnItem('redBottle');
	spawnItem('blueBottle');
	spawnItem('greenBottle');
	spawnItem('shieldBottle');

	lastTickTime = performance.now();
	restartTimer();
}

function restartTimer() {
	clearInterval(gameTimer);
	const baseDelay = Math.max(65, 135 - (level - 1) * 7);
	currentDelay = Date.now() < slowUntil ? Math.min(210, baseDelay * 1.7) : baseDelay;
	if (state === 'playing') gameTimer = setInterval(tick, currentDelay);
}

function pauseGame() {
	if (state !== 'playing') return;
	state = 'paused';
	clearInterval(gameTimer);
	pauseScreen.hidden = false;
	pauseButton.textContent = 'Resume';
	statusElement.textContent = 'Paused';
	playClick();
}

function resumeGame() {
	if (state !== 'paused') return;
	state = 'playing';
	pauseScreen.hidden = true;
	pauseButton.textContent = 'Pause';
	prevSnake = snake.map(s => ({x:s.x, y:s.y}));
	lastTickTime = performance.now();
	restartTimer();
	statusElement.textContent = "Eat smart. Don't crash.";
	playClick();
}

function togglePause() {
	if (state === 'playing') pauseGame();
	else if (state === 'paused') resumeGame();
}

/* -------------------------------- spawns -------------------------------- */

function spawnItem(type) {
	let item, tries = 0;
	do {
		item = {
			x: Math.floor(Math.random()*tileCount),
			y: Math.floor(Math.random()*tileCount),
			type,
			expiresAt: type === 'poison' ? Date.now()+15000 : type === 'carrot' ? Date.now()+6000 : Infinity
		};
		tries++;
	} while (tries < 300 && (
		snake.some(s=>s.x===item.x && s.y===item.y) ||
		items.some(i=>i.x===item.x && i.y===item.y) ||
		obstacles.some(o=>o.x===item.x && o.y===item.y)
	));
	items.push(item);
}

function spawnObstacle() {
	const head = snake[0];
	let cell, tries = 0;
	do {
		cell = {x: Math.floor(Math.random()*tileCount), y: Math.floor(Math.random()*tileCount)};
		tries++;
	} while (tries < 300 && (
		snake.some(s=>s.x===cell.x && s.y===cell.y) ||
		items.some(i=>i.x===cell.x && i.y===cell.y) ||
		obstacles.some(o=>o.x===cell.x && o.y===cell.y) ||
		(Math.abs(cell.x-head.x) <= 2 && Math.abs(cell.y-head.y) <= 2)
	));
	obstacles.push(cell);
}

function updateObstacles() {
	const desired = Math.max(0, Math.min(10, level - 2));
	while (obstacles.length < desired) spawnObstacle();
}

/* --------------------------------- tick --------------------------------- */

function tick() {
	if (state !== 'playing') return;
	prevSnake = snake.map(s => ({x:s.x, y:s.y}));
	direction = nextDirection;
	const now = Date.now();

	const expired = items.filter(i => i.expiresAt !== Infinity && i.expiresAt <= now);
	if (expired.length) {
		items = items.filter(i => !expired.includes(i));
		expired.forEach(e => {
			statusElement.textContent = e.type === 'poison' ? 'The poison faded away.' : 'The carrot slipped away.';
			spawnItem(e.type);
		});
	}

	if (now < magnetUntil) attractNearbyApples();
	else magnetUntil = 0;

	const head = {x:snake[0].x+direction.x, y:snake[0].y+direction.y};
	const collected = items.find(i=>i.x===head.x && i.y===head.y);
	const grows = collected && (collected.type==='apple' || collected.type==='meat');
	const body = grows ? snake : snake.slice(0,-1);

	const shielded = now < shieldUntil;
	const hitWall = head.x<0 || head.x>=tileCount || head.y<0 || head.y>=tileCount;
	const hitSelf = !shielded && body.some(s=>s.x===head.x && s.y===head.y);
	const hitObstacle = !shielded && obstacles.some(o=>o.x===head.x && o.y===head.y);
	if (hitWall || hitSelf || hitObstacle) {
		if (hitObstacle && !hitWall && !hitSelf) playObstacle();
		endGame();
		return;
	}

	snake.unshift(head);

	if (collected) {
		collectItem(collected);
		items = items.filter(i=>i!==collected);
	} else {
		snake.pop();
	}

	lastTickTime = performance.now();
}

function collectItem(item) {
	switch (item.type) {
		case 'apple':
			score += 1 * combo;
			combo = Math.min(combo+1,9);
			bestCombo = Math.max(bestCombo,combo);
			statusElement.textContent = 'Apple! +1 length.';
			playApple();
			spawnItem('apple');
			break;

		case 'meat':
			for (let i=0;i<4;i++) {
				const tail = snake[snake.length-1];
				snake.push({x:tail.x,y:tail.y});
			}
			score += 5 * combo;
			combo = Math.min(combo+1,9);
			bestCombo = Math.max(bestCombo,combo);
			statusElement.textContent = 'MEAT! +5 length.';
			playMeat();
			spawnItem('meat');
			break;

		case 'carrot': {
			const bonus = 8 * level;
			score += bonus;
			statusElement.textContent = `Carrot! +${bonus} bonus score.`;
			playCarrot();
			spawnItem('carrot');
			break;
		}

		case 'poison':
			score = Math.max(0, score-10);
			combo = 1;
			statusElement.textContent = 'POISON! -10 score!';
			playPoison();
			spawnItem('poison');
			break;

		case 'redBottle':
			snake.length = Math.max(5, snake.length-5);
			combo = 1;
			statusElement.textContent = 'Red potion: -5 length (minimum 5).';
			playPotion('red');
			spawnItem('redBottle');
			break;

		case 'blueBottle':
			magnetUntil = Date.now()+8000;
			statusElement.textContent = 'Magnet active! Apples are coming to you.';
			playPotion('blue');
			spawnItem('blueBottle');
			break;

		case 'greenBottle':
			slowUntil = Date.now()+8000;
			statusElement.textContent = 'Calm mode: slower for 8s.';
			playPotion('green');
			spawnItem('greenBottle');
			restartTimer();
			break;

		case 'shieldBottle':
			shieldUntil = Date.now()+6000;
			statusElement.textContent = 'Shield up! Immune to yourself and hedges for 6s.';
			playShield();
			spawnItem('shieldBottle');
			break;
	}

	score = Math.max(0,score);
	scoreElement.textContent = score;

	const newLevel = Math.floor(score / 10) + 1;
	if (newLevel !== level) {
		const leveledUp = newLevel > level;
		level = newLevel;
		restartTimer();
		updateObstacles();
		if (leveledUp) showLevelBanner();
	}

	if (score > bestScore) {
		bestScore = score;
		bestScoreElement.textContent = bestScore;
		localStorage.setItem('fruit-snake-best',bestScore);
	}

	burst(item.x,item.y,item.type);
	flash=.14;
	if (item.type === 'poison') shakeMag = 7;
	else if (item.type === 'meat') shakeMag = 3;
	comboElement.textContent=`COMBO x${combo}`;
	comboElement.classList.remove('combo-pop');
	void comboElement.offsetWidth;
	comboElement.classList.add('combo-pop');
}

function showLevelBanner() {
	levelBanner.textContent = `Level ${level} — the garden grows wilder`;
	levelBanner.hidden = false;
	levelBanner.classList.remove('show');
	void levelBanner.offsetWidth;
	levelBanner.classList.add('show');
	playLevelUp();
	clearTimeout(levelBannerTimeout);
	levelBannerTimeout = setTimeout(() => { levelBanner.hidden = true; }, 1700);
}

function attractNearbyApples() {
	const head = snake[0];
	items.forEach(item=>{
		if (item.type!=='apple') return;
		const dx=head.x-item.x, dy=head.y-item.y;
		const distance=Math.sqrt(dx*dx+dy*dy);
		if (distance>0 && distance<=3) {
			if (Math.abs(dx)>=Math.abs(dy)) item.x += Math.sign(dx);
			else item.y += Math.sign(dy);
			item.x=Math.max(0,Math.min(tileCount-1,item.x));
			item.y=Math.max(0,Math.min(tileCount-1,item.y));
		}
	});
}

function endGame() {
	state = 'over';
	clearInterval(gameTimer);
	pauseButton.hidden = true;
	clearTimeout(levelBannerTimeout);
	levelBanner.hidden = true;
	finalScoreElement.textContent = score;
	finalComboElement.textContent = bestCombo;
	finalLevelElement.textContent = level;
	newBestBadge.hidden = !(score > 0 && score === bestScore);
	gameOverTitle.textContent = score>=50?'SNAKE LEGEND.':score>=20?'That was clean!':'One more run?';
	statusElement.textContent = 'Game over';
	gameOverElement.hidden = false;
	shakeMag = 14;
	playGameOver();
}

function setDirection(name) {
	const chosen = directions[name];
	if (!chosen || state !== 'playing' ||
		(chosen.x===-direction.x && chosen.y===-direction.y)) return;
	nextDirection = chosen;
}

function burst(x,y,type) {
	for(let i=0;i<(type==='poison'?16:11);i++){
		const angle=Math.random()*Math.PI*2, speed=.4+Math.random()*1.2;
		particles.push({
			x:x*tileSize+tileSize/2,y:y*tileSize+tileSize/2,
			vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:1,type
		});
	}
}

/* -------------------------------- render -------------------------------- */

function render(t) {
	context.save();
	if (shakeMag > 0.3) {
		context.translate((Math.random()-0.5)*shakeMag, (Math.random()-0.5)*shakeMag);
	}

	context.fillStyle='#d9efd0';
	context.fillRect(-12,-12,canvas.width+24,canvas.height+24);

	for(let y=0;y<tileCount;y++){
		for(let x=0;x<tileCount;x++){
			if((x+y)%2===0){
				context.fillStyle='rgba(255,255,255,.10)';
				context.fillRect(x*tileSize,y*tileSize,tileSize,tileSize);
			}
		}
	}

	drawObstacles();
	drawItems();
	drawParticles();

	snake.forEach((segment,index)=>{
		const prev = prevSnake[index] || prevSnake[prevSnake.length-1] || segment;
		const ix = prev.x + (segment.x-prev.x)*t;
		const iy = prev.y + (segment.y-prev.y)*t;
		const x=ix*tileSize, y=iy*tileSize;
		const pad=index===0?2:3, size=tileSize-pad*2;
		const shielded = Date.now() < shieldUntil;
		context.globalAlpha = shielded ? (0.7 + 0.3*Math.sin(Date.now()/90)) : 1;
		context.fillStyle=index===0?'#0d5139':'#19a974';
		roundRect(x+pad,y+pad,size,size,7);
		context.fill();
		context.globalAlpha = 1;
		if(index===0) drawFace(x,y,segment,prev,t);
	});

	const head = snake[0];
	const prevHead = prevSnake[0] || head;
	const hx = (prevHead.x + (head.x-prevHead.x)*t)*tileSize + tileSize/2;
	const hy = (prevHead.y + (head.y-prevHead.y)*t)*tileSize + tileSize/2;

	if(Date.now()<magnetUntil){
		context.strokeStyle='rgba(59,156,255,.38)';
		context.lineWidth=2;
		context.setLineDash([6,5]);
		context.beginPath();
		context.arc(hx,hy,tileSize*3.2,0,Math.PI*2);
		context.stroke();
		context.setLineDash([]);
	}

	if(Date.now()<shieldUntil){
		const pulse = 1 + Math.sin(Date.now()/120)*0.1;
		context.strokeStyle='rgba(255,200,87,.7)';
		context.lineWidth=3;
		context.beginPath();
		context.arc(hx,hy,tileSize*0.85*pulse,0,Math.PI*2);
		context.stroke();
	}

	if(flash>0){
		context.fillStyle=`rgba(255,255,255,${flash})`;
		context.fillRect(-12,-12,canvas.width+24,canvas.height+24);
	}

	context.restore();
}

function drawObstacles() {
	obstacles.forEach(o=>{
		const x=o.x*tileSize, y=o.y*tileSize;
		context.fillStyle='#0b3d2e';
		roundRect(x+2,y+2,tileSize-4,tileSize-4,5);
		context.fill();
		context.strokeStyle='rgba(255,255,255,.14)';
		context.lineWidth=1;
		context.beginPath();
		context.moveTo(x+5,y+tileSize-5);
		context.lineTo(x+tileSize-5,y+5);
		context.moveTo(x+5,y+5);
		context.lineTo(x+tileSize-5,y+tileSize-5);
		context.stroke();
		context.fillStyle='#ef5b4f';
		[[x+6,y+6],[x+tileSize-6,y+6],[x+6,y+tileSize-6],[x+tileSize-6,y+tileSize-6]].forEach(([px,py])=>{
			context.beginPath();
			context.arc(px,py,2,0,Math.PI*2);
			context.fill();
		});
	});
}

function drawItems() {
	items.forEach(item=>{
		const cx=item.x*tileSize+tileSize/2, cy=item.y*tileSize+tileSize/2;
		let alpha=1;

		if(item.type==='poison' || item.type==='carrot'){
			const remaining=item.expiresAt-Date.now();
			const window = item.type==='poison' ? 5000 : 2500;
			if(remaining<=window) alpha=.35+.65*Math.abs(Math.sin(Date.now()/130));
		}

		context.save();
		context.globalAlpha=alpha;
		const sprite = itemSprites[item.type];
		if (iconImage.complete && iconImage.naturalWidth) {
			context.imageSmoothingEnabled = false;
			context.drawImage(iconImage, sprite.x * 32, sprite.y * 32, 32, 32, cx - tileSize * .42, cy - tileSize * .42, tileSize * .84, tileSize * .84);
		}
		context.restore();
	});
}

function drawFace(x,y,segment,prev,t) {
	const cx=x+tileSize/2, cy=y+tileSize/2;
	let eye1={x:cx+6,y:cy-5}, eye2={x:cx+6,y:cy+5};

	if(direction.x<0){
		eye1={x:cx-6,y:cy-5}; eye2={x:cx-6,y:cy+5};
	}else if(direction.y!==0){
		eye1={x:cx-5,y:cy+direction.y*5};
		eye2={x:cx+5,y:cy+direction.y*5};
	}

	context.fillStyle='#fff';
	context.beginPath();
	context.arc(eye1.x,eye1.y,3,0,Math.PI*2);
	context.arc(eye2.x,eye2.y,3,0,Math.PI*2);
	context.fill();

	context.fillStyle='#15251f';
	context.beginPath();
	context.arc(eye1.x,eye1.y,1.4,0,Math.PI*2);
	context.arc(eye2.x,eye2.y,1.4,0,Math.PI*2);
	context.fill();
}

function drawParticles() {
	particles.forEach(p=>{
		const color=
			p.type==='poison'?'#7b4fd1':
			p.type==='meat'?'#c94c5d':
			p.type==='carrot'?'#ff9f45':
			p.type==='redBottle'?'#ef4444':
			p.type==='blueBottle'?'#3b9cff':
			p.type==='greenBottle'?'#39b96b':
			p.type==='shieldBottle'?'#ffc857':'#ff6b55';

		context.globalAlpha=Math.max(0,p.life);
		context.fillStyle=color;
		context.beginPath();
		context.arc(p.x,p.y,3*p.life,0,Math.PI*2);
		context.fill();
	});
	context.globalAlpha=1;
}

function roundRect(x,y,w,h,r) {
	context.beginPath();
	context.moveTo(x+r,y);
	context.arcTo(x+w,y,x+w,y+h,r);
	context.arcTo(x+w,y+h,x,y+h,r);
	context.arcTo(x,y+h,x,y,r);
	context.arcTo(x,y,x+w,y,r);
	context.closePath();
}

/* ------------------------------- main loop ------------------------------- */

function loop(now) {
	const dt = Math.min(50, now - (loop.last || now));
	loop.last = now;

	if (particles.length) {
		particles.forEach(p=>{ p.x += p.vx*dt/100; p.y += p.vy*dt/100; p.life -= 0.055*dt/100; });
		particles = particles.filter(p=>p.life>0);
	}
	flash = Math.max(0, flash - 0.03*dt/16.7);
	shakeMag = shakeMag > 0.05 ? shakeMag * Math.pow(0.9, dt/16.7) : 0;

	if (snake) {
		const t = (state==='playing' && currentDelay>0) ? Math.min(1,(now-lastTickTime)/currentDelay) : 1;
		render(t);
	}

	requestAnimationFrame(loop);
}

/* -------------------------------- input --------------------------------- */

document.addEventListener('keydown', event => {
	const keyDirections = { ArrowUp:'up', w:'up', W:'up', ArrowDown:'down', s:'down', S:'down', ArrowLeft:'left', a:'left', A:'left', ArrowRight:'right', d:'right', D:'right' };
	if (event.key === ' ') {
		event.preventDefault();
		togglePause();
		return;
	}
	if (keyDirections[event.key]) { event.preventDefault(); setDirection(keyDirections[event.key]); }
});
document.querySelectorAll('[data-direction]').forEach(button => button.addEventListener('click', () => setDirection(button.dataset.direction)));

let touchStart = null;
boardWrap.addEventListener('touchstart', e => {
	const t = e.changedTouches[0];
	touchStart = {x:t.clientX, y:t.clientY};
}, {passive:true});
boardWrap.addEventListener('touchend', e => {
	if (!touchStart) return;
	const t = e.changedTouches[0];
	const dx = t.clientX - touchStart.x;
	const dy = t.clientY - touchStart.y;
	touchStart = null;
	if (Math.max(Math.abs(dx),Math.abs(dy)) < 24) return;
	if (Math.abs(dx) > Math.abs(dy)) setDirection(dx>0?'right':'left');
	else setDirection(dy>0?'down':'up');
}, {passive:true});

startButton.addEventListener('click', () => { ensureAudio(); playClick(); startGame(); });
resumeButton.addEventListener('click', resumeGame);
pauseButton.addEventListener('click', togglePause);
restartButton.addEventListener('click', () => { playClick(); startGame(); });

if ('serviceWorker' in navigator) {
	window.addEventListener('load', () => {
		navigator.serviceWorker.register('sw.js').catch(() => {});
	});
}

requestAnimationFrame(loop);
