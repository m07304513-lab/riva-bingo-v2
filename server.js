const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { Telegraf, Markup } = require('telegraf');
const https = require('https');
const dns = require('dns');
const mongoose = require('mongoose'); // Database

dns.setDefaultResultOrder('ipv4first');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const bot = new Telegraf(process.env.BOT_TOKEN, {
    telegram: { agent: new https.Agent({ family: 4 }) }
});

const WEB_APP_URL = process.env.WEB_APP_URL || 'https://example.com';

// 🟢 1. DATABASE WALQABSIISUU
mongoose.connect(process.env.MONGODB_URI)
    .then(() => console.log("📁 MongoDB Database connect ta'eera!"))
    .catch(err => console.error("Database Error:", err));

// Bifa Herregaa (User Schema)
const UserSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    firstName: String,
    phone: String,
    mainBalance: { type: Number, default: 0 },
    playBalance: { type: Number, default: 0 }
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

// 🟢 2. BOT MENU FI CONTACT
bot.start(async (ctx) => {
    const user = await getUser(ctx.from.id, ctx.from.first_name);
    if (user.phone) return showMainMenu(ctx);

    const welcomeText = `🎉 <b>እንኳን ወደ ሪቫ ደራሽ ቢንጎ በደህና መጡ!</b>\n\n📱 ስልክ ቁጥርዎን ያግኙ እና <b>15 ብር</b> የእንኳን ደህና መጡ ቦነስ ይውሰዱ! 🎁\n\n👇 ከታች ያለውን ቁልፍ ይጫኑ`;

    ctx.replyWithPhoto(
        { url: 'https://images.unsplash.com/photo-1596470503456-4468cdbd9ec1?q=80&w=1000&auto=format&fit=crop' },
        {
            caption: welcomeText,
            parse_mode: 'HTML',
            reply_markup: {
                keyboard: [[Markup.button.contactRequest('📱 ስልክ ቁጥሬን አጋራ / Share Contact')]],
                resize_keyboard: true
            }
        }
    ).catch(() => {
        ctx.replyWithHTML(welcomeText, Markup.keyboard([
            [Markup.button.contactRequest('📱 ስልክ ቁጥሬን አጋራ / Share Contact')]
        ]).resize());
    });
});

bot.on('contact', async (ctx) => {
    const phoneNumber = ctx.message.contact.phone_number;
    const user = await getUser(ctx.from.id, ctx.from.first_name);
    
    user.phone = phoneNumber;
    if (user.playBalance === 0) user.playBalance = 15; // Welcome bonus
    await user.save();
    
    ctx.replyWithHTML(`✅ ስልክ ቁጥርዎ ተቀብለናል፡ <b>${phoneNumber}</b>\n🎉 15 ብር ተሰጥቶዎታል! 🎁`);
    showMainMenu(ctx);
});

function showMainMenu(ctx) {
    ctx.replyWithHTML(`👇 ከታች ያለውን ቁልፍ ይጫኑ`, 
        Markup.keyboard([
            [{ text: '🎮 Play' }, { text: '💰 Deposit' }],
            [{ text: '📊 Balance' }, { text: '💸 Withdraw' }],
            [{ text: '🎁 Earn 10 birr' }, { text: '❓ Help' }]
        ]).resize()
    );
}

bot.hears('🎮 Play', async (ctx) => {
    const user = await getUser(ctx.from.id);
    ctx.replyWithHTML(
        `🎮 <b>ጨዋታ ለመጀመር / Start Game</b>\n\n💰 <b>Balance:</b> ${user.playBalance} ETB\n\nካርድ ይምረጡ እና ይጫወቱ`,
        Markup.inlineKeyboard([[Markup.button.webApp('🎮 ካርድ / OPEN GAME', WEB_APP_URL)]])
    );
});

bot.hears('📊 Balance', async (ctx) => {
    const user = await getUser(ctx.from.id);
    ctx.reply(`💰 Main Balance: ${user.mainBalance} ETB\n💵 Play Balance: ${user.playBalance} ETB`);
});

bot.hears('💰 Deposit', async (ctx) => {
    const user = await getUser(ctx.from.id);
    user.playBalance += 50; 
    await user.save();
    ctx.reply(`✅ 50 ETB Deposit successful! (Test)\n💵 New Play Balance: ${user.playBalance} ETB`);
});

bot.launch().catch(err => console.error("Bot Launch Error:", err));
app.use(express.static('public'));

// 🟢 3. GAME LOGIC FI WIN LOGIC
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

    socket.on('claim_bingo', async (data) => {
        const { card, name, userId } = data; 
        let isWinner = false;

        for (let r = 0; r < 5; r++) {
            if (card[r].every(num => num === 'FREE' || calledNumbers.includes(num))) { isWinner = true; break; }
        }
        if (!isWinner) {
            for (let c = 0; c < 5; c++) {
                let colWin = true;
                for (let r = 0; r < 5; r++) {
                    if (card[r][c] !== 'FREE' && !calledNumbers.includes(card[r][c])) { colWin = false; break; }
                }
                if (colWin) { isWinner = true; break; }
            }
        }
        if (!isWinner) {
            let diag1 = true, diag2 = true;
            for (let i = 0; i < 5; i++) {
                if (card[i][i] !== 'FREE' && !calledNumbers.includes(card[i][i])) diag1 = false;
                if (card[i][4 - i] !== 'FREE' && !calledNumbers.includes(card[i][4 - i])) diag2 = false;
            }
            if (diag1 || diag2) isWinner = true;
        }

        if (isWinner) {
            const prize = playersInRoom * 10; 
            
            // Database irratti maallaqa moo'ataaf dabaluu
            if(userId) {
                const user = await User.findOne({ telegramId: userId });
                if(user) {
                    user.playBalance += prize;
                    await user.save();
                }
            }
            
            io.emit('winner_announced', { name: name, prize: prize });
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
