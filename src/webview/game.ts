// @ts-ignore
const vscode = acquireVsCodeApi();

interface Block {
    text: string;
    line: number;
    indent: number;
    x: number;
    y: number;
    width: number;
    height: number;
    status: number; // 1 = active, 0 = destroyed
    color: string;
    initialY: number;
}

enum GameState {
    MENU,
    PLAYING,
    GAMEOVER
}

class AudioEngine {
    private ctx: AudioContext | null = null;
    
    constructor() {
        try {
            this.ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
        } catch (e) {
            console.warn('Web Audio API not supported');
        }
    }
    
    private playTone(freq: number, type: OscillatorType, duration: number, vol = 0.1) {
        if (!this.ctx) return;
        
        if (this.ctx.state === 'suspended') {
            this.ctx.resume();
        }
        
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, this.ctx.currentTime + duration);
        
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        
        osc.start();
        osc.stop(this.ctx.currentTime + duration);
    }
    
    playBounce() {
        this.playTone(400, 'square', 0.1, 0.05);
    }
    
    playBreak() {
        this.playTone(150, 'sawtooth', 0.2, 0.1);
        setTimeout(() => this.playTone(100, 'square', 0.3, 0.1), 50);
    }
    
    playPowerUp() {
        this.playTone(600, 'sine', 0.1, 0.05);
        setTimeout(() => this.playTone(800, 'sine', 0.1, 0.05), 100);
        setTimeout(() => this.playTone(1200, 'sine', 0.2, 0.05), 200);
    }
    
    playGameOver() {
        this.playTone(300, 'sawtooth', 0.5, 0.1);
        setTimeout(() => this.playTone(250, 'sawtooth', 0.5, 0.1), 300);
        setTimeout(() => this.playTone(200, 'sawtooth', 1.0, 0.1), 600);
    }
}

class Particle {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    maxLife: number;
    color: string;
    size: number;
    
    constructor(x: number, y: number, color: string) {
        this.x = x;
        this.y = y;
        this.vx = (Math.random() - 0.5) * 8;
        this.vy = (Math.random() - 0.5) * 8;
        this.maxLife = 30 + Math.random() * 20;
        this.life = this.maxLife;
        this.color = color;
        this.size = 2 + Math.random() * 4;
    }
    
    update() {
        this.x += this.vx;
        this.y += this.vy;
        this.life--;
    }
    
    draw(ctx: CanvasRenderingContext2D) {
        const alpha = this.life / this.maxLife;
        ctx.fillStyle = this.color;
        ctx.globalAlpha = alpha;
        ctx.fillRect(this.x, this.y, this.size, this.size);
        ctx.globalAlpha = 1;
    }
}

class PowerUp {
    x: number;
    y: number;
    width = 30;
    height = 15;
    vy = 2;
    type: 'EXPAND' | 'MULTIBALL';
    active = true;
    
    constructor(x: number, y: number) {
        this.x = x;
        this.y = y;
        this.type = Math.random() > 0.5 ? 'EXPAND' : 'MULTIBALL';
    }
    
    update() {
        this.y += this.vy;
    }
    
    draw(ctx: CanvasRenderingContext2D) {
        if (!this.active) return;
        ctx.fillStyle = this.type === 'EXPAND' ? '#00FF00' : '#FF00FF';
        ctx.shadowBlur = 10;
        ctx.shadowColor = ctx.fillStyle;
        ctx.fillRect(this.x, this.y, this.width, this.height);
        
        ctx.fillStyle = '#FFF';
        ctx.font = '10px Arial';
        ctx.shadowBlur = 0;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.type === 'EXPAND' ? 'W' : 'M', this.x + this.width/2, this.y + this.height/2);
        ctx.textAlign = 'left';
    }
}

class Ball {
    x: number;
    y: number;
    dx: number;
    dy: number;
    radius = 6;
    active = true;
    trail: {x: number, y: number}[] = [];
    
    constructor(x: number, y: number, dx: number, dy: number) {
        this.x = x;
        this.y = y;
        this.dx = dx;
        this.dy = dy;
    }
}

class Game {
    private canvas: HTMLCanvasElement;
    private ctx: CanvasRenderingContext2D;
    
    private state: GameState = GameState.MENU;
    private audio: AudioEngine;
    
    // Paddle state
    private paddleHeight = 10;
    private paddleWidth = 100;
    private paddleX: number;
    private expandTimer = 0;
    
    // Balls 
    private balls: Ball[] = [];
    private baseSpeed = 5;
    
    // Controls
    private rightPressed = false;
    private leftPressed = false;
    
    // Entities
    private blocks: Block[] = [];
    private particles: Particle[] = [];
    private powerups: PowerUp[] = [];
    private blockHeight = 20;
    private font = '14px Consolas, monospace';
    
    // Effects
    private screenShakeTimer = 0;
    
    // Game state
    private score = 0;
    private highScore = 0;
    private hasWon = false;
    
    // DOM Elements
    private scoreDisplay = document.getElementById('scoreDisplay')!;
    private highScoreDisplay = document.getElementById('highScoreDisplay')!;
    private menuLayer = document.getElementById('menuLayer')!;
    private playBtn = document.getElementById('playBtn')!;
    private gameOverLayer = document.getElementById('gameOverLayer')!;
    private restartBtn = document.getElementById('restartBtn')!;
    
    constructor() {
        this.canvas = document.getElementById('gameCanvas') as HTMLCanvasElement;
        this.ctx = this.canvas.getContext('2d')!;
        this.audio = new AudioEngine();
        
        this.resizeCanvas();
        window.addEventListener('resize', () => this.resizeCanvas());
        
        this.paddleX = (this.canvas.width - this.paddleWidth) / 2;
        
        this.setupControls();
        this.setupMessages();
        
        requestAnimationFrame(() => this.loop());
    }
    
    private resizeCanvas() {
        this.canvas.width = window.innerWidth;
        this.canvas.height = window.innerHeight;
    }
    
    private setupControls() {
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Right' || e.key === 'ArrowRight') this.rightPressed = true;
            else if (e.key === 'Left' || e.key === 'ArrowLeft') this.leftPressed = true;
        });
        
        document.addEventListener('keyup', (e) => {
            if (e.key === 'Right' || e.key === 'ArrowRight') this.rightPressed = false;
            else if (e.key === 'Left' || e.key === 'ArrowLeft') this.leftPressed = false;
        });
        
        document.addEventListener('mousemove', (e) => {
            if (this.state !== GameState.PLAYING) return;
            const relativeX = e.clientX - this.canvas.offsetLeft;
            if (relativeX > 0 && relativeX < this.canvas.width) {
                this.paddleX = relativeX - this.paddleWidth / 2;
            }
        });
        
        this.playBtn.addEventListener('click', () => {
            if (this.audio) {
                // Resume audio context on user gesture
                (this.audio as any).ctx?.resume();
            }
            this.startGame();
        });
        
        this.restartBtn.addEventListener('click', () => {
             this.stopAudio();
             // Restore text via backend edit
            vscode.postMessage({ command: 'game-restart' });
            
            // Instantly start the game
            this.startGame();
        });
        
        const backBtn = document.getElementById('backBtn');
        if (backBtn) {
            backBtn.addEventListener('click', () => {
                this.stopAudio();
                vscode.postMessage({ command: 'close-panel' });
            });
        }
    }
    
    private stopAudio() {
        const winSound = document.getElementById('winSound') as HTMLAudioElement;
        if (winSound) {
            winSound.pause();
            winSound.currentTime = 0;
        }
        const failSound = document.getElementById('failSound') as HTMLAudioElement;
        if (failSound) {
            failSound.pause();
            failSound.currentTime = 0;
        }
    }

    private startGame() {
        this.state = GameState.PLAYING;
        this.menuLayer.style.display = 'none';
        this.gameOverLayer.style.display = 'none';
        
        this.score = 0;
        this.scoreDisplay.innerText = '0';
        this.expandTimer = 0;
        this.paddleWidth = 100;
        this.hasWon = false;
        this.blocks.forEach(b => {
             b.status = 1;
             b.y = b.initialY;
        });
        this.particles = [];
        this.powerups = [];
        
        this.spawnBall();
    }
    
    private spawnBall() {
        this.balls = [new Ball(this.canvas.width / 2, this.canvas.height - 30, this.baseSpeed, -this.baseSpeed)];
        this.paddleX = (this.canvas.width - this.paddleWidth) / 2;
    }
    
    private gameOver(win: boolean) {
        if (this.state === GameState.GAMEOVER) return;
        this.state = GameState.GAMEOVER;
        this.hasWon = win;
        this.balls = []; // Stop balls from moving around under UI
        this.gameOverLayer.style.display = 'flex';
        const msg = document.getElementById('gameOverMsg')!;
        msg.innerText = win ? "SYSTEM OVERRIDDEN - YOU WIN!" : "ACCESS DENIED - GAME OVER";
        msg.style.color = win ? "#00FF00" : "#FF0000";
        msg.style.textShadow = `0 0 10px ${win ? "#00FF00" : "#FF0000"}`;
        
        if (win) {
             const winSound = document.getElementById('winSound') as HTMLAudioElement;
             if (winSound) {
                 winSound.play().catch(e => console.warn("Audio play failed", e));
             }
             vscode.postMessage({ command: 'game-win' });
             
             // Initial victory explosion
             for (let i = 0; i < 5; i++) {
                 this.createExplosion(
                     Math.random() * this.canvas.width, 
                     Math.random() * this.canvas.height / 2, 
                     '#FFD700'
                 );
             }
        } else {
             const failSound = document.getElementById('failSound') as HTMLAudioElement;
             if (failSound) {
                 failSound.play().catch(e => console.warn("Audio play failed", e));
             }
             vscode.postMessage({ command: 'game-over' });
        }
    }
    
    private setupMessages() {
        window.addEventListener('message', event => {
            const message = event.data;
            if (message.command === 'init-blocks') {
                this.highScore = message.highScore || 0;
                this.highScoreDisplay.innerText = this.highScore.toString();
                this.initBlocks(message.blocks);
            }
        });
    }
    
    private initBlocks(rawBlocks: any[]) {
        this.ctx.font = this.font;
        
        const safeTargetY = this.canvas.height * 0.55; 
        let currentY = safeTargetY;
        const colors = ['#f07178', '#c3e88d', '#82aaff', '#c792ea', '#ffcb6b', '#89ddff'];
        
        this.blocks = rawBlocks.slice().reverse().map((rb, index) => {
            const width = Math.max(this.ctx.measureText(rb.text).width + 10, 50); 
            const x = rb.indent * 10 + 20; 
            const color = colors[index % colors.length];
            const b = {
                text: rb.text,
                line: rb.line,
                indent: rb.indent,
                x: x,
                y: currentY,
                initialY: currentY,
                width: width,
                height: this.blockHeight,
                status: 1,
                color: color
            };
            currentY -= (this.blockHeight + 5);
            return b;
        }).reverse(); // Keep array ordered by original line number just in case
    }
    
    private createExplosion(x: number, y: number, color: string) {
        for (let i = 0; i < 15; i++) {
            this.particles.push(new Particle(x, y, color));
        }
    }
    
    private updateScore(points: number) {
        this.score += points;
        this.scoreDisplay.innerText = this.score.toString();
        
        if (this.score > this.highScore) {
            this.highScore = this.score;
            this.highScoreDisplay.innerText = this.highScore.toString();
            vscode.postMessage({ command: 'save-highscore', score: this.highScore });
        }
    }
    
    private update() {
        // Handle fireworks during win screen
        if (this.state === GameState.GAMEOVER && this.hasWon) {
            if (Math.random() < 0.05) { // 5% chance per frame to launch fireworks
                 const colors = ['#f07178', '#c3e88d', '#82aaff', '#c792ea', '#ffcb6b', '#89ddff'];
                 this.createExplosion(
                     Math.random() * this.canvas.width, 
                     Math.random() * this.canvas.height, 
                     colors[Math.floor(Math.random() * colors.length)]
                 );
            }
        }
        
        // Entities update (allows particles to animate during game over)
        this.particles.forEach(p => p.update());
        this.particles = this.particles.filter(p => p.life > 0);
        
        if (this.state !== GameState.PLAYING) return;
        
        // Paddle Expansion Timer
        if (this.expandTimer > 0) {
            this.expandTimer--;
            if (this.expandTimer === 0) {
                this.paddleWidth = 100;
            }
        }
        
        // Paddle movement
        if (this.rightPressed && this.paddleX < this.canvas.width - this.paddleWidth) {
            this.paddleX += 8;
        }
        else if (this.leftPressed && this.paddleX > 0) {
            this.paddleX -= 8;
        }
        
        // Entities update
        this.particles.forEach(p => p.update());
        this.particles = this.particles.filter(p => p.life > 0);
        
        this.powerups.forEach(p => {
             p.update();
             // Paddle collision
             if (p.active && p.y + p.height >= this.canvas.height - this.paddleHeight && 
                 p.x + p.width >= this.paddleX && p.x <= this.paddleX + this.paddleWidth) {
                  
                  p.active = false;
                  this.audio.playPowerUp();
                  
                  if (p.type === 'EXPAND') {
                      this.paddleWidth = 200;
                      this.expandTimer = 600; // 10 seconds approx
                  } else if (p.type === 'MULTIBALL') {
                      if (this.balls.length > 0) {
                          const mainBall = this.balls[0];
                          this.balls.push(new Ball(mainBall.x, mainBall.y, -mainBall.dx, -mainBall.dy));
                      }
                  }
             }
        });
        
        // Balls update
        for (let b of this.balls) {
            if (!b.active) continue;
            
            // Trail
            b.trail.push({x: b.x, y: b.y});
            if (b.trail.length > 5) b.trail.shift();
            
            b.x += b.dx;
            b.y += b.dy;
            
            // Wall collisions
            if (b.x + b.dx > this.canvas.width - b.radius || b.x + b.dx < b.radius) {
                b.dx = -b.dx;
                this.audio.playBounce();
            }
            // If ball goes above screen, just bounce it (or could lose it)
            if (b.y + b.dy < -b.radius * 2) {
                b.dy = -b.dy;
                // this.audio.playBounce(); // no sound for offscreen
            } else if (b.y + b.dy > this.canvas.height - b.radius * 2) {
                if (b.x > this.paddleX && b.x < this.paddleX + this.paddleWidth) {
                    b.dy = -b.dy;
                    // Add English (spin) based on where it hit the paddle
                    const hitPoint = b.x - (this.paddleX + this.paddleWidth / 2);
                    b.dx = hitPoint * 0.15;
                    // Normalize speed
                    const speed = Math.sqrt(b.dx*b.dx + b.dy*b.dy);
                    b.dx = (b.dx / speed) * this.baseSpeed;
                    b.dy = (b.dy / speed) * this.baseSpeed;
                    
                    this.audio.playBounce();
                    b.y = this.canvas.height - this.paddleHeight - b.radius; // prevent sticking
                } else if (b.y > this.canvas.height + b.radius) {
                    b.active = false;
                }
            }
            
            // Block collisions
            for (let i = 0; i < this.blocks.length; i++) {
                const block = this.blocks[i];
                if (block.status === 1) {
                    // Simple AABB vs Circle
                    if (b.x > block.x - b.radius && b.x < block.x + block.width + b.radius && 
                        b.y > block.y - b.radius && b.y < block.y + block.height + b.radius) {
                        
                        // Bounce calculation
                        if (b.y < block.y || b.y > block.y + block.height) {
                            b.dy = -b.dy;
                        } else {
                            b.dx = -b.dx;
                        }
                        
                        block.status = 0;
                        this.updateScore(10);
                        this.audio.playBreak();
                        this.screenShakeTimer = 5;
                        
                        this.createExplosion(block.x + block.width/2, block.y + block.height/2, block.color);
                        
                        // Powerup spawn chance 15%
                        if (Math.random() < 0.15) {
                            this.powerups.push(new PowerUp(block.x + block.width/2 - 15, block.y));
                        }
                        
                        vscode.postMessage({
                            command: 'block-destroyed',
                            data: { line: block.line }
                        });
                        
                        if (this.blocks.filter(block => block.status === 1).length === 0) {
                            this.gameOver(true);
                        }
                    }
                }
            }
        }
        
        // --- Code Scrolling Mechanics ---
        let lowestActiveY = -Infinity;
        let activeCount = 0;
        for (let i = 0; i < this.blocks.length; i++) {
            if (this.blocks[i].status === 1) {
                activeCount++;
                const bottom = this.blocks[i].y + this.blocks[i].height;
                if (bottom > lowestActiveY) {
                    lowestActiveY = bottom;
                }
            }
        }
        
        const safeTargetY = this.canvas.height * 0.55;
        
        let didShift = false;
        if (activeCount > 0 && lowestActiveY < safeTargetY) {
            const shiftSpeed = 2; // Pixel per frame
            const actualShift = Math.min(shiftSpeed, safeTargetY - lowestActiveY);
            if (actualShift > 0) didShift = true;
            for (let i = 0; i < this.blocks.length; i++) {
                this.blocks[i].y += actualShift;
            }
        }
        
        // Increase speed slightly when code shifts down (a row was cleared)
        if (didShift) {
             for (let b of this.balls) {
                 if (b.active) {
                     const currentSpeed = Math.sqrt(b.dx*b.dx + b.dy*b.dy);
                     let targetSpeed = currentSpeed + 0.02; // Slower, more engaging increase
                     if (targetSpeed > this.baseSpeed * 2.5) targetSpeed = this.baseSpeed * 2.5;
                     
                     b.dx = (b.dx / currentSpeed) * targetSpeed;
                     b.dy = (b.dy / currentSpeed) * targetSpeed;
                 }
             }
        }
        
        // Remove inactive balls/powerups
        this.balls = this.balls.filter(b => b.active);
        
        if (this.balls.length === 0) {
            this.gameOver(false);
        }
        
        if (this.screenShakeTimer > 0) this.screenShakeTimer--;
    }
    
    private draw() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        
        if (this.screenShakeTimer > 0) {
            const dx = (Math.random() - 0.5) * 6;
            const dy = (Math.random() - 0.5) * 6;
            this.ctx.translate(dx, dy);
        }
        
        // Blocks
        this.ctx.font = this.font;
        this.ctx.textBaseline = 'middle';
        
        for (let i = 0; i < this.blocks.length; i++) {
            const b = this.blocks[i];
            if (b.status === 1) {
                this.ctx.beginPath();
                this.ctx.rect(b.x, b.y, b.width, b.height);
                this.ctx.fillStyle = '#2d2d2d';
                this.ctx.fill();
                this.ctx.strokeStyle = b.color;
                this.ctx.lineWidth = 1;
                this.ctx.stroke();
                this.ctx.closePath();
                
                this.ctx.fillStyle = b.color; 
                this.ctx.fillText(b.text, b.x + 5, b.y + b.height / 2);
            }
        }
        
        // Particles
        this.particles.forEach(p => p.draw(this.ctx));
        
        // Powerups
        this.powerups.forEach(p => p.draw(this.ctx));
        
        if (this.state === GameState.PLAYING) {
            // Paddle
            this.ctx.beginPath();
            this.ctx.rect(this.paddleX, this.canvas.height - this.paddleHeight, this.paddleWidth, this.paddleHeight);
            this.ctx.fillStyle = this.expandTimer > 0 ? '#00FF00' : '#0095DD';
            this.ctx.shadowBlur = 15;
            this.ctx.shadowColor = this.ctx.fillStyle;
            this.ctx.fill();
            this.ctx.closePath();
            this.ctx.shadowBlur = 0;
            
            // Balls
            for (let b of this.balls) {
                 if (!b.active) continue;
                 
                 // Draw Trail
                 for (let i = 0; i < b.trail.length; i++) {
                     const alpha = (i + 1) / b.trail.length;
                     this.ctx.beginPath();
                     this.ctx.arc(b.trail[i].x, b.trail[i].y, b.radius * alpha, 0, Math.PI * 2);
                     this.ctx.fillStyle = `rgba(0, 149, 221, ${alpha * 0.5})`;
                     this.ctx.fill();
                     this.ctx.closePath();
                 }
                 
                 this.ctx.beginPath();
                 this.ctx.arc(b.x, b.y, b.radius, 0, Math.PI * 2);
                 this.ctx.fillStyle = '#FFFFFF';
                 this.ctx.shadowBlur = 10;
                 this.ctx.shadowColor = '#00FFFF';
                 this.ctx.fill();
                 this.ctx.closePath();
                 this.ctx.shadowBlur = 0;
            }
        }
        
        this.ctx.resetTransform();
    }
    
    private loop() {
        this.update();
        this.draw();
        requestAnimationFrame(() => this.loop());
    }
}

new Game();
