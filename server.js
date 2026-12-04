const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Telegraf, Markup } = require('telegraf');
const https = require('https');
const dns = require('dns');

// Dogoggora networkii ittisuuf
dns.setDefaultResultOrder('ipv4first');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const bot = new Telegraf(process.env.BOT_TOKEN, {
    telegram: { agent: new https.Agent({ family: 4 }) }
});

const WEB_APP_URL = process.env.WEB_APP_URL || 'https://example.com';

// Wallet (Herrega) salphaa
const users = {}; 

function getUser(id) {
    if(!users[id]) {
        users[id] = { mainBalance: 0, playBalance: 15 }; // Yeroo jalqabaaf 15 ETB
    }
    return users[id];
}

// 🟢 1. BOT MENU GUUTUU
bot.start((ctx) => {
    const user = getUser(ctx.from.id);
    ctx.replyWithPhoto(
        { url: 'https://i.ibb.co/6P0Z9Zk/bingo-banner.jpg' }, // Suuraa banner
        {
            caption: `🎉 እንኳን ወደ ሪቫ ደራሽ ቢንጎ በደህና መጡ!\n\n📱 ስልክ ቁጥርዎን ያግኙ እና 15 ብር የእንኳን ደህና መጡ ቦነስ ይውሰዱ! 🎁\n\n👇 ከታች ያለውን ቁልፍ ይጫኑ`,
            reply_markup: {
                keyboard: [
                    [{ text: '🎮 Play' }, { text: '💰 Deposit' }],
                    [{ text: '📊 Balance' }, { text: '💸 Withdraw' }],
                    [{ text: '🎁 Earn 10 birr' }, { text: '❓ Help' }],
                    [{ text: '📢 Channel' }]
                ],
                resize_keyboard: true
            }
        }
    );
});

bot.hears('🎮 Play', (ctx) => {
    const user = getUser(ctx.from.id);
    ctx.replyWithHTML(
        `🎮 <b>ጨዋታ ለመጀመር / Start Game</b>\n\n💰 <b>Balance:</b> ${user.playBalance} ETB\n\nካርድ ይምረጡ እና ይጫወቱ / Pick your card and play`,
        Markup.inlineKeyboard([
            [Markup.button.webApp('🎮 ካርድ / OPEN GAME', WEB_APP_URL)]
        ])
    );
});

bot.hears('📊 Balance', (ctx) => {
    const user = getUser(ctx.from.id);
    ctx.reply(`💰 Main Balance: ${user.mainBalance} ETB\n💵 Play Balance: ${user.playBalance} ETB\n\n📊 Total: ${user.mainBalance + user.playBalance} ETB`);
});

bot.hears('💰 Deposit', (ctx) => {
    const user = getUser(ctx.from.id);
    user.playBalance += 50; // Fake deposit for testing
    ctx.reply(`✅ 50 ETB Deposit successful! (Test)\n💵 New Play Balance: ${user.playBalance} ETB`);
});

bot.launch().catch(err => console.error("Bot Launch Error:", err));
console.log("🤖 Botiin Telegram hojjechaa jira...");

app.use(express.static('public'));

// 🟢 2. GAME LOGIC
let calledNumbers = [];
let interval = null;
let playersInRoom = 0;

function generateBingoCard() {
    const card = [];
    const columns = [
        { min: 1, max: 15 }, { min: 16, max: 30 }, { min: 31, max: 45 }, { min: 46, max: 60 }, { min: 61, max: 75 }
    ];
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
    for(let r=0; r<5; r++){
        formattedCard.push([card[0][r], card[1][r], card[2][r], card[3][r], card[4][r]]);
    }
    return formattedCard;
}

io.on('connection', (socket) => {
    playersInRoom++;
    io.emit('room_stats', { players: playersInRoom, prize: playersInRoom * 10 });
    
    socket.emit('your_card', generateBingoCard());
    socket.emit('initial_numbers', calledNumbers);

    socket.on('start_game', () => {
        if (interval) return;
        calledNumbers = [];
        io.emit('game_started');
        interval = setInterval(() => {
            if (calledNumbers.length >= 75) {
                clearInterval(interval); interval = null; io.emit('game_over'); return;
            }
            let num;
            do { num = Math.floor(Math.random() * 75) + 1; } while (calledNumbers.includes(num));
            calledNumbers.push(num); 
            io.emit('new_number', num);
        }, 3000);
    });

    socket.on('disconnect', () => {
        playersInRoom--;
        io.emit('room_stats', { players: playersInRoom, prize: playersInRoom * 10 });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Serverii portii ${PORT} irratti hojjechaa jira...`));
