<!DOCTYPE html>
<html>
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Habesha Bingo Clone</title>
    <script src="/socket.io/socket.io.js"></script>
    <script src="https://telegram.org/js/telegram-web-app.js"></script>
    <style>
        :root { --bg: #0f1710; --panel: #1e2a22; --gold: #d4af37; --green: #2e7d32; --red: #c62828; }
        body { background-color: var(--bg); color: white; font-family: sans-serif; margin: 0; padding: 5px; text-align: center; font-size: 14px;}
        
        /* Top Bar (Akkuma Fakkii 3ffaa) */
        .top-bar { display: grid; grid-template-columns: repeat(5, 1fr); background: #152018; border: 1px solid var(--green); border-radius: 5px; padding: 5px; margin-bottom: 10px; font-size: 10px; color: #aaa;}
        .top-bar span { display: block; font-size: 14px; color: var(--gold); font-weight: bold; margin-top: 2px;}
        
        /* Recent Balls */
        .recent-balls { display: flex; justify-content: center; gap: 5px; margin-bottom: 10px; overflow-x: auto;}
        .ball { width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-weight: bold; background: var(--panel); border: 2px solid var(--gold); }
        
        /* Game Layout */
        .game-area { display: flex; gap: 5px; }
        .grid-container { flex: 1; display: grid; grid-template-columns: repeat(5, 1fr); gap: 2px; background: #152018; padding: 5px; border: 1px solid #333; border-radius: 5px;}
        .grid-cell { background: #23352a; padding: 8px 0; font-size: 11px; color: #888; border-radius: 3px;}
        .grid-cell.called { background: var(--green); color: white; font-weight: bold;}
        .grid-cell.last-called { background: var(--gold); color: black; font-weight: bold; border: 2px solid white;}
        
        .right-panel { flex: 0.8; display: flex; flex-direction: column; gap: 5px;}
        .last-num-box { background: #152018; border: 1px solid var(--gold); border-radius: 5px; padding: 10px;}
        .last-num-box h3 { margin: 0; font-size: 12px; color: #aaa;}
        .last-num-box .big-num { font-size: 35px; color: var(--gold); font-weight: bold; margin-top: 5px;}
        
        /* Main Card (for selection & playing) */
        .card-selection { display: grid; grid-template-columns: repeat(5, 1fr); gap: 5px; margin-top: 15px;}
        .select-btn { background: #23352a; border: 1px solid #4caf50; color: white; padding: 15px 0; border-radius: 5px; font-weight: bold;}
        .select-btn.taken { background: #5a1a1a; border-color: var(--red); color: #888; text-decoration: line-through;}
        
        /* Bingo Card 5x5 */
        .my-bingo-card { display: grid; grid-template-columns: repeat(5, 1fr); gap: 4px; max-width: 300px; margin: 10px auto; background: #152018; padding: 10px; border-radius: 10px; border: 2px solid var(--gold);}
        .bingo-cell { background: var(--panel); padding: 12px 0; border-radius: 5px; font-size: 16px; font-weight: bold; border: 1px solid #444;}
        .bingo-cell.marked { background: var(--green); color: white;}
        .bingo-cell.free { background: #4caf50; color: black;}
        
        .hidden { display: none !important; }
        button.action-btn { background: var(--gold); color: black; padding: 12px; border: none; border-radius: 20px; font-weight: bold; font-size: 16px; width: 80%; margin-top: 15px;}
    </style>
</head>
<body>

    <!-- TOP BAR (Fakkii 3ffaa) -->
    <div class="top-bar">
        <div>ROOM<span>10</span></div>
        <div>STATUS<span id="game-status">waiting</span></div>
        <div>PLAYERS<span id="player-count">1</span></div>
        <div>DERASH<span id="prize-pool">10</span></div>
        <div>CALLED<span id="called-count">0/75</span></div>
    </div>

    <!-- SCREEN 1: CARD SELECTION (Fakkii 5ffaa) -->
    <div id="screen-selection">
        <h2 style="color: var(--gold); font-size: 18px;">Select Card (1-130)</h2>
        <p>Derash: <b id="derash-val" style="color: var(--green);">10 ETB</b> | Card Price: <b>10 ETB</b></p>
        <button class="action-btn" onclick="startGame()">▶️ Jalqabi (Start Game)</button>
        
        <div class="card-selection" id="card-grid">
            <!-- JS will populate cards 1-130 here -->
        </div>
    </div>

    <!-- SCREEN 2: GAME ROOM (Fakkii 3ffaa) -->
    <div id="screen-game" class="hidden">
        <!-- 1-75 Grid & Right Panel -->
        <div class="game-area">
            <div class="grid-container" id="number-grid">
                <!-- JS will populate 1-75 grid here -->
            </div>
            <div class="right-panel">
                <div class="last-num-box">
                    <h3>Last Number</h3>
                    <div class="big-num" id="last-num">-</div>
                </div>
            </div>
        </div>

        <!-- My 5x5 Bingo Card -->
        <div class="my-bingo-card" id="my-bingo-card"></div>
        
        <!-- BINGO Button -->
        <button class="action-btn" style="background: var(--red); color: white;" onclick="callBingo()">🔥 BINGO!</button>
    </div>

    <script>
        const tg = window.Telegram.WebApp;
        tg.expand(); 
        const socket = io();
        
        let myCard = [];
        let calledNumbersList = [];

        // 1. Card Grid (1-130) Uumuu
        const cardGrid = document.getElementById('card-grid');
        for(let i=1; i<=130; i++) {
            let btn = document.createElement('div');
            btn.className = 'select-btn';
            btn.innerText = i;
            // Fake logic: cards 27 and 46 taken
            if(i === 27 || i === 46) { btn.classList.add('taken'); } 
            else {
                btn.onclick = () => { alert(`Card ${i} selected!`); };
            }
            cardGrid.appendChild(btn);
        }

        // 2. 1-75 Grid Uumuu
        const numGrid = document.getElementById('number-grid');
        for(let i=1; i<=75; i++) {
            let cell = document.createElement('div');
            cell.className = 'grid-cell';
            cell.id = `grid-${i}`;
            cell.innerText = i;
            numGrid.appendChild(cell);
        }

        // 3. Room Stats
        socket.on('room_stats', (stats) => {
            document.getElementById('player-count').innerText = stats.players;
            document.getElementById('prize-pool').innerText = stats.prize;
            document.getElementById('derash-val').innerText = stats.prize + " ETB";
        });

        // 4. Kaardii Koo (5x5)
        socket.on('your_card', (card) => {
            myCard = card;
            const cardDiv = document.getElementById('my-bingo-card');
            cardDiv.innerHTML = '';
            for (let r = 0; r < 5; r++) {
                for (let c = 0; c < 5; c++) {
                    const cell = document.createElement('div');
                    cell.className = 'bingo-cell';
                    const val = myCard[r][c];
                    if (val === 'FREE') {
                        cell.classList.add('free');
                        cell.innerText = 'FREE';
                    } else {
                        cell.innerText = val;
                        cell.id = `cell-${val}`; 
                    }
                    cardDiv.appendChild(cell);
                }
            }
        });

        // 5. Yeroo lakkoofsi dhufu
        socket.on('new_number', (num) => {
            calledNumbersList.push(num);
            document.getElementById('last-num').innerText = num;
            document.getElementById('called-count').innerText = `${calledNumbersList.length}/75`;
            
            // Grid irratti halluu jijjiiri
            const gridCell = document.getElementById(`grid-${num}`);
            if(gridCell) { 
                gridCell.classList.add('called'); 
                // Last called reset
                document.querySelectorAll('.last-called').forEach(el => el.classList.remove('last-called'));
                gridCell.classList.add('last-called');
            }
            
            // Kaardii koo irratti mallattoo
            const cell = document.getElementById(`cell-${num}`);
            if (cell) cell.classList.add('marked');
        });

        // 6. Jalqabuu
        function startGame() {
            document.getElementById('screen-selection').classList.add('hidden');
            document.getElementById('screen-game').classList.remove('hidden');
            document.getElementById('game-status').innerText = 'playing';
            socket.emit('start_game');
        }

        // 7. Bingo Button (Moo'annaa)
        function callBingo() {
            alert("Bingo check implemented next step! 🔥");
        }
    </script>
</body>
</html>
