const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Telegraf, Markup } = require('telegraf');
const https = require('https');
const dns = require('dns');
const mongoose = require('mongoose');

dns.setDefaultResultOrder('ipv4first');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const bot = new Telegraf(process.env.BOT_TOKEN, {
    telegram: { agent: new https.Agent({ family: 4 }) }
});

const WEB_APP_URL = process.env.WEB_APP_URL || 'https://example.com';

// DATABASE
mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log("📁 MongoDB Database connect ta'eera!"))
    .catch(err => console.error("Database Error:", err));

const UserSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    firstName: String,
    phone: String,
    mainBalance: { type: Number, default: 0 },
    playBalance: { type: Number, default: 15 }
});
const User = mongoose.model('User', UserSchema);

async function getUser(id, name) {
    let user = await User.findOne({ telegramId: id });
    if (!user) {
        user = new User({ telegramId: id, firstName: name });
        await user.save();
    }
    return user;
}

// BOT MENU
bot.start(async (ctx) => {
    const user = await getUser(ctx.from.id, ctx.from.first_name);
    if (user.phone) return showMainMenu(ctx);
    ctx.replyWithHTML(`🎉 <b>እንኳን ወደ ሪቫ ደራሽ ቢንጎ በደህና መጡ!</b>\n\n📱 ስልክ ቁጥርዎን ያግኙ እና <b>15 ብር</b> ቦነስ ይውሰዱ! 🎁`,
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
    ctx.replyWithHTML(`🎮 <b>ጨዋታ ለመጀመር / Start Game</b>\n💰 <b>Balance:</b> ${user.playBalance} ETB`,
        Markup.inlineKeyboard([[Markup.button.webApp('🎮 ካርድ / OPEN GAME', WEB_APP_URL)]]));
});

bot.hears('📊 Balance', async (ctx) => {
    const user = await getUser(ctx.from.id);
    ctx.reply(`💰 Main: ${user.mainBalance} ETB\n💵 Play: ${user.playBalance} ETB`);
});

bot.launch().catch(err => console.error("Bot Launch Error:", err));
app.use(express.static('public'));

// GAME LOGIC
let calledNumbers = [];
let interval = null;
let playersInRoom = 0;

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

io.on('connection', (socket) => {
    playersInRoom++;
    io.emit('room_stats', { players: playersInRoom, prize: playersInRoom * 10 });

    socket.on('start_game', (data) => {
        const count = data.cardIds ? data.cardIds.length : 1;
        let userCards = [];
        for(let i=0; i<count; i++) {
            userCards.push(generateBingoCard());
        }
        socket.emit('your_cards', userCards);

        if (interval) return;
        calledNumbers = [];
        interval = setInterval(() => {
            if (calledNumbers.length >= 75) {
                clearInterval(interval); interval = null; return;
            }
            let num;
            do { num = Math.floor(Math.random() * 75) + 1; } while (calledNumbers.includes(num));
            calledNumbers.push(num); 
            io.emit('new_number', num);
        }, 3000);
    });

    socket.on('claim_bingo', async (data) => {
        const { cards, name, userId } = data; 
        let isWinner = false;
        let winningCard = null;
        let winningNumber = calledNumbers[calledNumbers.length - 1]; // Lakkoofsa dhumaa dhufe

        for (let c = 0; c < cards.length; c++) {
            let card = cards[c];
            
            // Rows
            for (let r = 0; r < 5; r++) {
                if (card[r].every(num => num === 'FREE' || calledNumbers.includes(num))) { isWinner = true; winningCard = card; break; }
            }
            // Columns
            if (!isWinner) {
                for (let col = 0; col < 5; col++) {
                    let colWin = true;
                    for (let r = 0; r < 5; r++) {
                        if (card[r][col] !== 'FREE' && !calledNumbers.includes(card[r][col])) { colWin = false; break; }
                    }
                    if (colWin) { isWinner = true; winningCard = card; break; }
                }
            }
            // Diagonals
            if (!isWinner) {
                let diag1 = true, diag2 = true;
                for (let i = 0; i < 5; i++) {
                    if (card[i][i] !== 'FREE' && !calledNumbers.includes(card[i][i])) diag1 = false;
                    if (card[i][4 - i] !== 'FREE' && !calledNumbers.includes(card[i][4 - i])) diag2 = false;
                }
                if (diag1 || diag2) { isWinner = true; winningCard = card; }
            }
            if(isWinner) break;
        }

        if (isWinner) {
            const prize = playersInRoom * 10; 
            if(userId) {
                const user = await User.findOne({ telegramId: userId });
                if(user) { user.playBalance += prize; await user.save(); }
            }
            // Kaardii moo'annaa fi lakkoofsa moo'annaa ergii
            io.emit('winner_announced', { name: name, prize: prize, winningCard: winningCard, winningNumber: winningNumber });
            clearInterval(interval); interval = null;
        } else {
            socket.emit('bingo_invalid'); 
        }
    });

    socket.on('disconnect', () => {
        playersInRoom--;
        io.emit('room_stats', { players: playersInRoom, prize: playersInRoom * 10 });
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Serverii portii ${PORT} irratti hojjechaa jira...`));
