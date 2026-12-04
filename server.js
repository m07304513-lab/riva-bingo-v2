const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Telegraf, Markup } = require('telegraf');
const https = require('https');
const dns = require('dns');

// Dogoggora networkii Render irratti uumamu ittisuuf (IPv4 dirqisiisuu)
dns.setDefaultResultOrder('ipv4first');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Token Botii fi Network Agent qopheessuu
const bot = new Telegraf(process.env.BOT_TOKEN, {
    telegram: { agent: new https.Agent({ family: 4 }) }
});

// ⚠️ LINKII RENDER KEE ASITTI GAAFA (Booda jijjiirra)
const WEB_APP_URL = process.env.WEB_APP_URL || 'https://example.com'; 

bot.start((ctx) => {
    ctx.reply("Baga nagaan dhuftan Riva Bingo! 🎉", 
    Markup.keyboard([
        [Markup.button.webApp('🎮 Taphi (Play)', WEB_APP_URL)] 
    ]).resize());
});

// Dogoggora botii qabachuuf
bot.launch().catch(err => console.error("Bot Launch Error:", err));
console.log("🤖 Botiin Telegram hojjechaa jira...");

app.use(express.static('public'));

let calledNumbers = [];
let interval = null;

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
            calledNumbers.push(num); io.emit('new_number', num);
        }, 3000);
    });
});

// Portii Render irraa fudhachuuf
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Serverii portii ${PORT} irratti hojjechaa jira...`));
