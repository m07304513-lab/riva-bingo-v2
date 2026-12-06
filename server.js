const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Telegraf, Markup } = require('telegraf');
const https = require('https');
const dns = require('dns');
const mongoose = require('mongoose');
const { spawn } = require('child_process');
const ffmpegPath = require('ffmpeg-static'); // FFmpeg for voice pitch

dns.setDefaultResultOrder('ipv4first');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const bot = new Telegraf(process.env.BOT_TOKEN, {
    telegram: { agent: new https.Agent({ family: 4 }) }
});

const WEB_APP_URL = process.env.WEB_APP_URL || 'https://example.com';

// 🟢 TTS PROXY FI PITCH SHIFT (Sagalee Dhiiraa)
app.get('/api/tts', (req, res) => {
    const text = req.query.text;
    if (!text) return res.status(400).send('No text provided');
    
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=am&client=tw-ob&idx=0&total=1&textlen=${text.length}`;
    
    https.get(url, (response) => {
        if (response.statusCode === 200) {
            res.set('Content-Type', 'audio/mpeg');
            
            // 🟢 FFmpeg: Pitch Shift (Sagalee gadi buusuu)
            const ffmpeg = spawn(ffmpegPath, [
                '-i', 'pipe:0',
                '-af', 'asetrate=44100*0.85,aresample=44100,atempo=1.176', // Pitch shift + speed correction
                '-f', 'mp3',
                'pipe:1'
            ]);
            
            response.pipe(ffmpeg.stdin);
            ffmpeg.stdout.pipe(res);
            ffmpeg.on('error', (err) => console.error('FFmpeg error:', err));
        } else {
            res.status(response.statusCode).send('Error fetching audio');
        }
    }).on('error', (err) => res.status(500).send(err.message));
});

// 🟢 DATABASE
mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log("📁 MongoDB Database connect ta'eera!"))
    .catch(err => console.error("Database Error:", err));

const UserSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    firstName: String,
    phone: String,
    mainBalance: { type: Number, default: 0 },
    playBalance: { type: Number, default: 15 } // 15 ETB bonus
});
const User = mongoose.model('User', UserSchema);

async function getUser(id, name) {
    let user = await User.findOne({ telegramId: id });
    if (!user) {
        user = new User({ telegramId: id, firstName: name, playBalance: 15 });
        await user.save();
    }
    return user;
}

// 🟢 BOT MENU
bot.start(async (ctx) => {
    const user = await getUser(ctx.from.id, ctx.from.first_name);
    if (user.phone) return showMainMenu(ctx);
    ctx.replyWithHTML(`🎉 <b>እንኳን ወደ ሪቫ ቢንጎ በደህና መጡ!</b>\n\n📱 ስልክ ቁጥርዎን ያግኙ እና <b>15 ብር</b> ቦነስ ይውሰዱ! 🎁`,
        Markup.keyboard([[Markup.button.contactRequest('📱 ስልክ ቁጥርዎን ያጋሩ / Share Contact')]]).resize());
});

bot.on('contact', async (ctx) => {
    const user = await getUser(ctx.from.id, ctx.from.first_name);
    user.phone = ctx.message.contact.phone_number;
    if (user.playBalance === 0) user.playBalance = 15;
    await user.save();
    ctx.reply(`✅ ስልክ ቁጥርዎ ተቀብለናል፡ ${user.phone}`);
    showMainMenu(ctx);
});

function showMainMenu(ctx) {
    ctx.replyWithHTML(`👇 ከታች ያለውን ቁልፍ ይጫኑ`, 
        Markup.keyboard([[{ text: '🎮 Play' }, { text: '💰 Deposit' }],[{ text: '📊 Balance' }, { text: '💸 Withdraw' }]]).resize());
}

bot.hears('🎮 Play', async (ctx) => {
    const user = await getUser(ctx.from.id);
    ctx.replyWithHTML(`🎮 <b>ጨዋታ ለመጀመር / Start Game</b>\n💰 <b>Balance:</b> ${user.playBalance} ETB\n\n👉 Stake: 10 ETB`,
        Markup.inlineKeyboard([[Markup.button.webApp('🎮 ካርድ / OPEN GAME', WEB_APP_URL)]]));
});

bot.launch().catch(err => console.error("Bot Error:", err));
app.use(express.static('public'));

// 🟢 GAME LOGIC FI STATE
let roomState = {
    players: 0,
    timer: 40,
    isGameRunning: false,
    calledNumbers: [],
    globalSelectedCards: [] 
};

let timerInterval = null;
let gameInterval = null;

function generateBingoCard() {
    const card = [];
    const columns = [{ min: 1, max: 15 }, { min: 16, max: 30 }, { min: 31, max: 45 }, { min: 46, max: 60 }, { min: 61, max: 75 }];
    for (let col = 0; col < 5; col++) {
        let colNumbers = [];
        while (colNumbers.length < 5) {
            let num = Math.floor(Math.random() * (columns[col].max - columns[col].min + 1)) + columns[col].min;
            if (!colNumbers.includes(num)) colNumbers.push(num);
        }
        card.push(colNumbers);
    }
    card[2][2] = "FREE"; 
    let formattedCard = [];
    for(let r=0; r<5; r++) formattedCard.push([card[0][r], card[1][r], card[2][r], card[3][r], card[4][r]]);
    return formattedCard;
}

function checkTimer() {
    if (roomState.globalSelectedCards.length >= 3 && !roomState.isGameRunning && !timerInterval) {
        roomState.timer = 40;
        io.emit('timer_update', roomState.timer);
        
        timerInterval = setInterval(() => {
            roomState.timer--;
            io.emit('timer_update', roomState.timer);
            
            if (roomState.timer <= 0) {
                clearInterval(timerInterval);
                timerInterval = null;
                startGameRound();
            }
        }, 1000);
    } else if (roomState.globalSelectedCards.length < 3 && timerInterval) {
        clearInterval(timerInterval);
        timerInterval = null;
        roomState.timer = 40;
        io.emit('timer_update', roomState.timer);
    }
}

function checkWin(card, called) {
    // 1. Rows
    for (let r = 0; r < 5; r++) {
        if (card[r].every(num => num === 'FREE' || called.includes(num))) return true;
    }
    // 2. Columns
    for (let col = 0; col < 5; col++) {
        let colWin = true;
        for (let r = 0; r < 5; r++) {
            if (card[r][col] !== 'FREE' && !called.includes(card[r][col])) { colWin = false; break; }
        }
        if (colWin) return true;
    }
    // 3. Diagonals
    let diag1 = true, diag2 = true;
    for (let i = 0; i < 5; i++) {
        if (card[i][i] !== 'FREE' && !called.includes(card[i][i])) diag1 = false;
        if (card[i][4 - i] !== 'FREE' && !called.includes(card[i][4 - i])) diag2 = false;
    }
    if (diag1 || diag2) return true;

    // 4. Four Corners
    const corners = [card[0][0], card[0][4], card[4][0], card[4][4]];
    if (corners.every(num => num === 'FREE' || called.includes(num))) return true;

    // 5. T Corners
    const tCoords = [[0,0],[0,1],[0,2],[0,3],[0,4], [1,0],[2,0], [1,4],[2,4]];
    let tWin = true;
    for (let coord of tCoords) {
        let val = card[coord[0]][coord[1]];
        if (val !== 'FREE' && !called.includes(val)) { tWin = false; break; }
    }
    if (tWin) return true;

    return false;
}

function startGameRound() {
    roomState.isGameRunning = true;
    roomState.calledNumbers = [];
    io.emit('status_update', 'playing');
    
    gameInterval = setInterval(async () => {
        if (roomState.calledNumbers.length >= 75) {
            clearInterval(gameInterval); 
            gameInterval = null; 
            roomState.isGameRunning = false;
            io.emit('status_update', 'waiting');
            roomState.globalSelectedCards = []; 
            io.emit('update_global_cards', roomState.globalSelectedCards);
            checkTimer();
            return;
        }
        let num;
        do { num = Math.floor(Math.random() * 75) + 1; } while (roomState.calledNumbers.includes(num));
        roomState.calledNumbers.push(num); 
        io.emit('new_number', num);

        // 🟢 AUTO-BINGO CHECK (Server-side)
        for (const [socketId, socket] of io.sockets.sockets) {
            if (socket.myCards) {
                for (let card of socket.myCards) {
                    if (checkWin(card, roomState.calledNumbers)) {
                        // Winner Found!
                        const totalPool = roomState.players * 10; 
                        const prize = Math.floor(totalPool * 0.85); 
                        
                        if(socket.userId) {
                            const user = await User.findOne({ telegramId: socket.userId });
                            if(user) { user.playBalance += prize; await user.save(); }
                        }

                        io.emit('winner_announced', { 
                            name: socket.userName || 'Player', 
                            prize: prize, 
                            winningCard: card, 
                            winningNumber: num 
                        });
                        
                        clearInterval(gameInterval); 
                        gameInterval = null;
                        roomState.isGameRunning = false;

                        // Reset after 5s
                        setTimeout(() => {
                            io.emit('status_update', 'waiting');
                            roomState.globalSelectedCards = []; 
                            io.emit('update_global_cards', roomState.globalSelectedCards);
                            checkTimer();
                        }, 5000);
                        return; // Exit loop
                    }
                }
            }
        }
    }, 3000); 
}

io.on('connection', (socket) => {
    roomState.players++;
    io.emit('room_stats', { players: roomState.players, prize: Math.floor(roomState.players * 10 * 0.85) });
    io.emit('update_global_cards', roomState.globalSelectedCards);
    
    if (roomState.isGameRunning) {
        socket.emit('late_joiner');
    } else {
        socket.emit('timer_update', roomState.timer);
    }

    checkTimer();

    socket.on('card_selected', async (data) => {
        const { cardId, allSelected, userId, userName } = data;
        socket.userId = userId;
        socket.userName = userName;

        if (!roomState.globalSelectedCards.includes(cardId)) {
            roomState.globalSelectedCards.push(cardId);
            io.emit('update_global_cards', roomState.globalSelectedCards);
            
            // Deduct 10 ETB
            if(userId) {
                const user = await User.findOne({ telegramId: userId });
                if(user && user.playBalance >= 10) {
                    user.playBalance -= 10;
                    await user.save();
                    socket.emit('balance_update', user.playBalance);
                }
            }
            
            checkTimer();
        }
        if (allSelected && allSelected.length > 0) {
            let userCards = [];
            for(let i=0; i<allSelected.length; i++) userCards.push(generateBingoCard());
            socket.myCards = userCards; // Save cards to socket for Auto-Bingo
            socket.emit('your_cards', { cards: userCards, cardIds: allSelected });
        }
    });

    socket.on('card_deselected', async (data) => {
        const { cardId, allSelected, userId } = data;
        roomState.globalSelectedCards = roomState.globalSelectedCards.filter(id => id !== cardId);
        io.emit('update_global_cards', roomState.globalSelectedCards);
        
        // Refund 10 ETB
        if(userId) {
            const user = await User.findOne({ telegramId: userId });
            if(user) {
                user.playBalance += 10;
                await user.save();
                socket.emit('balance_update', user.playBalance);
            }
        }

        checkTimer();
        
        if (allSelected && allSelected.length > 0) {
            let userCards = [];
            for(let i=0; i<allSelected.length; i++) userCards.push(generateBingoCard());
            socket.myCards = userCards;
            socket.emit('your_cards', { cards: userCards, cardIds: allSelected });
        } else {
            socket.myCards = [];
            socket.emit('clear_cards');
        }
    });

    socket.on('disconnect', () => {
        roomState.players--;
        io.emit('room_stats', { players: roomState.players, prize: Math.floor(roomState.players * 10 * 0.85) });
        checkTimer();
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Serverii portii ${PORT} irratti hojjechaa jira...`));
