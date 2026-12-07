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

// 🟢 ADMIN IDs (Render irratti Environment Variable godhii galchi)
const FINANCE_ADMIN_ID = process.env.FINANCE_ADMIN_ID || "YOUR_FINANCE_ID";
const SUPER_ADMIN_ID = process.env.SUPER_ADMIN_ID || "YOUR_SUPER_ID";

// 🟢 TTS PROXY (Sagalee Google - Dubartii)
app.get('/api/tts', (req, res) => {
    const text = req.query.text;
    if (!text) return res.status(400).send('No text provided');
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=am&client=tw-ob&idx=0&total=1&textlen=${text.length}`;
    https.get(url, (response) => {
        if (response.statusCode === 200) { res.set('Content-Type', 'audio/mpeg'); response.pipe(res); } 
        else { res.status(response.statusCode).send('Error fetching audio'); }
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
    playBalance: { type: Number, default: 15 } // Bonus
});
const User = mongoose.model('User', UserSchema);

const TxSchema = new mongoose.Schema({
    userId: String, userName: String, type: String, amount: Number, method: String, details: String, date: { type: Date, default: Date.now }
});
const Transaction = mongoose.model('Transaction', TxSchema);

// 🟢 SETTINGS (Herrega Deposit jijjiiruuf)
const SettingSchema = new mongoose.Schema({ key: String, value: String });
const Setting = mongoose.model('Setting', SettingSchema);

async function getUser(id, name) {
    let user = await User.findOne({ telegramId: id });
    if (!user) { user = new User({ telegramId: id, firstName: name, playBalance: 15 }); await user.save(); }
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

// 🟢 ADMIN COMMANDS (Bot)
bot.command('deposit', async (ctx) => {
    if (ctx.from.id.toString() !== FINANCE_ADMIN_ID) return;
    const args = ctx.message.text.split(' ');
    if (args.length !== 3) return ctx.reply("Usage: /deposit [User_ID] [Amount]");
    let user = await User.findOne({ telegramId: args[1] });
    if (user) { user.mainBalance += parseInt(args[2]); await user.save(); ctx.reply(`✅ Added ${args[2]} ETB to ${user.firstName}`); }
});

bot.command('withdraw', async (ctx) => {
    if (ctx.from.id.toString() !== FINANCE_ADMIN_ID) return;
    const args = ctx.message.text.split(' ');
    if (args.length !== 3) return ctx.reply("Usage: /withdraw [User_ID] [Amount]");
    let user = await User.findOne({ telegramId: args[1] });
    if (user) { user.mainBalance -= parseInt(args[2]); await user.save(); ctx.reply(`✅ Removed ${args[2]} ETB from ${user.firstName}`); }
});

// 🟢 ADMIN 2 (SUPER ADMIN) - DEPOSIT ACCOUNT JIJJIIRAA
bot.command('setdeposit', async (ctx) => {
    if (ctx.from.id.toString() !== SUPER_ADMIN_ID) return ctx.reply("⛔ Unauthorized!");
    const args = ctx.message.text.split(' ');
    if (args.length < 3) return ctx.reply("Usage: /setdeposit [Account_Number] [Account_Name]");
    
    const accNumber = args[1];
    const accName = args.slice(2).join(' ');
    
    await Setting.findOneAndUpdate({ key: 'deposit_account' }, { value: accNumber }, { upsert: true });
    await Setting.findOneAndUpdate({ key: 'deposit_name' }, { value: accName }, { upsert: true });
    
    ctx.reply(`✅ Deposit Account Updated!\nNumber: ${accNumber}\nName: ${accName}`);
});

// 🟢 ADMIN CALLBACKS (Approve/Reject)
bot.action(/approve_(deposit|withdraw)_(\d+)_(\d+)/, async (ctx) => {
    if (ctx.from.id.toString() !== FINANCE_ADMIN_ID) return ctx.answerCbQuery("Unauthorized");
    const type = ctx.match[1];
    const userId = ctx.match[2];
    const amount = parseInt(ctx.match[3]);

    let user = await User.findOne({ telegramId: userId });
    if(user) {
        if(type === 'deposit') user.mainBalance += amount;
        if(type === 'withdraw') user.mainBalance -= amount;
        await user.save();
        
        await new Transaction({ userId, userName: user.firstName, type, amount, method: 'Admin', details: 'Approved via Bot' }).save();
        
        bot.telegram.sendMessage(userId, "✅ Your request is approved");
        ctx.editMessageText(`✅ <b>APPROVED</b>\nUser: ${user.firstName}\nAmount: ${amount} ETB`, {parse_mode: 'HTML'});
    }
    ctx.answerCbQuery();
});

bot.action(/reject_(deposit|withdraw)_(\d+)/, async (ctx) => {
    if (ctx.from.id.toString() !== FINANCE_ADMIN_ID) return ctx.answerCbQuery("Unauthorized");
    const userId = ctx.match[2];
    bot.telegram.sendMessage(userId, "❌ Your request is rejected");
    ctx.editMessageText(`❌ <b>REJECTED</b>\nUser ID: ${userId}`, {parse_mode: 'HTML'});
    ctx.answerCbQuery();
});

bot.launch().catch(err => console.error("Bot Error:", err));
app.use(express.static('public'));

// 🟢 GAME LOGIC
let roomState = { players: 0, timer: 40, isGameRunning: false, calledNumbers: [], globalSelectedCards: [] };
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

function updateRoomStats() {
    const totalCards = roomState.globalSelectedCards.length;
    const prize = Math.floor(totalCards * 10 * 0.85);
    io.emit('room_stats', { players: roomState.players, prize: prize });
}

function checkTimer() {
    if (roomState.globalSelectedCards.length >= 3 && !roomState.isGameRunning && !timerInterval) {
        roomState.timer = 40;
        io.emit('timer_update', roomState.timer);
        timerInterval = setInterval(() => {
            roomState.timer--;
            io.emit('timer_update', roomState.timer);
            if (roomState.timer <= 0) { clearInterval(timerInterval); timerInterval = null; startGameRound(); }
        }, 1000);
    } else if (roomState.globalSelectedCards.length < 3 && timerInterval) {
        clearInterval(timerInterval); timerInterval = null; roomState.timer = 40; io.emit('timer_update', roomState.timer);
    }
}

// 🟢 ALMOST BINGO CALC
function getMissingCount(card, called) {
    let minMissing = 99;
    for (let r = 0; r < 5; r++) { let m = 0; for (let c = 0; c < 5; c++) if (card[r][c] !== 'FREE' && !called.includes(card[r][c])) m++; if (m < minMissing) minMissing = m; }
    for (let c = 0; c < 5; c++) { let m = 0; for (let r = 0; r < 5; r++) if (card[r][c] !== 'FREE' && !called.includes(card[r][c])) m++; if (m < minMissing) minMissing = m; }
    let d1 = 0, d2 = 0; for (let i = 0; i < 5; i++) { if (card[i][i] !== 'FREE' && !called.includes(card[i][i])) d1++; if (card[i][4 - i] !== 'FREE' && !called.includes(card[i][4 - i])) d2++; } if (d1 < minMissing) minMissing = d1; if (d2 < minMissing) minMissing = d2;
    let cm = 0; [card[0][0], card[0][4], card[4][0], card[4][4]].forEach(n => { if(n !== 'FREE' && !called.includes(n)) cm++; }); if (cm < minMissing) minMissing = cm;
    let tm = 0; [[0,0],[0,1],[0,2],[0,3],[0,4], [1,0],[2,0], [1,4],[2,4]].forEach(coord => { let v = card[coord[0]][coord[1]]; if (v !== 'FREE' && !called.includes(v)) tm++; }); if (tm < minMissing) minMissing = tm;
    return minMissing;
}

function startGameRound() {
    roomState.isGameRunning = true;
    roomState.calledNumbers = [];
    io.emit('status_update', 'playing');
    
    gameInterval = setInterval(async () => {
        if (roomState.calledNumbers.length >= 75) {
            clearInterval(gameInterval); gameInterval = null; roomState.isGameRunning = false; io.emit('status_update', 'waiting');
            roomState.globalSelectedCards = []; io.emit('update_global_cards', roomState.globalSelectedCards); updateRoomStats(); checkTimer(); return;
        }
        let num; do { num = Math.floor(Math.random() * 75) + 1; } while (roomState.calledNumbers.includes(num));
        roomState.calledNumbers.push(num); io.emit('new_number', num);

        for (const [socketId, socket] of io.sockets.sockets) {
            if (socket.myCards) {
                socket.myCards.forEach((card, index) => {
                    const missing = getMissingCount(card, roomState.calledNumbers);
                    if (missing === 0) { 
                        const prize = Math.floor(roomState.globalSelectedCards.length * 10 * 0.85); 
                        if(socket.userId) { User.findOne({ telegramId: socket.userId }).then(user => { if(user) { user.mainBalance += prize; user.save(); } }); }
                        io.emit('winner_announced', { name: socket.userName || 'Player', prize: prize, winningCard: card, winningNumber: num });
                        clearInterval(gameInterval); gameInterval = null; roomState.isGameRunning = false;
                        setTimeout(() => { io.emit('status_update', 'waiting'); roomState.globalSelectedCards = []; io.emit('update_global_cards', roomState.globalSelectedCards); updateRoomStats(); checkTimer(); }, 5000);
                        return; 
                    } else if (missing <= 3 && missing > 0) {
                        socket.emit('almost_bingo', { index: index, missing: missing });
                    }
                });
            }
        }
    }, 3000); 
}

io.on('connection', (socket) => {
    roomState.players++; updateRoomStats(); io.emit('update_global_cards', roomState.globalSelectedCards);
    if (roomState.isGameRunning) socket.emit('late_joiner'); else socket.emit('timer_update', roomState.timer);
    checkTimer();

    // 🟢 AUTO UPDATE BALANCE
    socket.on('get_user_data', async (userId) => {
        const user = await User.findOne({ telegramId: userId });
        if (user) {
            socket.emit('user_data_update', { main: user.mainBalance, play: user.playBalance });
        }
    });

    socket.on('get_deposit_info', async () => {
        const acc = await Setting.findOne({ key: 'deposit_account' });
        const name = await Setting.findOne({ key: 'deposit_name' });
        socket.emit('deposit_info', { 
            account: acc ? acc.value : "0918195785", 
            name: name ? name.value : "Hailemichael Zemene" 
        });
    });

    socket.on('card_selected', async (data) => {
        const { cardId, allSelected, userId, userName } = data;
        socket.userId = userId; socket.userName = userName;
        if (!roomState.globalSelectedCards.includes(cardId)) {
            roomState.globalSelectedCards.push(cardId); io.emit('update_global_cards', roomState.globalSelectedCards);
            if(userId) { const user = await User.findOne({ telegramId: userId }); if(user && user.playBalance >= 10) { user.playBalance -= 10; await user.save(); socket.emit('balance_update', { main: user.mainBalance, play: user.playBalance }); } }
            updateRoomStats(); checkTimer();
        }
        if (allSelected && allSelected.length > 0) {
            let userCards = []; for(let i=0; i<allSelected.length; i++) userCards.push(generateBingoCard());
            socket.myCards = userCards; socket.emit('your_cards', { cards: userCards, cardIds: allSelected });
        }
    });

    socket.on('card_deselected', async (data) => {
        const { cardId, allSelected, userId } = data;
        roomState.globalSelectedCards = roomState.globalSelectedCards.filter(id => id !== cardId); io.emit('update_global_cards', roomState.globalSelectedCards);
        if(userId) { const user = await User.findOne({ telegramId: userId }); if(user) { user.playBalance += 10; await user.save(); socket.emit('balance_update', { main: user.mainBalance, play: user.playBalance }); } }
        updateRoomStats(); checkTimer();
        if (allSelected && allSelected.length > 0) {
            let userCards = []; for(let i=0; i<allSelected.length; i++) userCards.push(generateBingoCard());
            socket.myCards = userCards; socket.emit('your_cards', { cards: userCards, cardIds: allSelected });
        } else { socket.myCards = []; socket.emit('clear_cards'); }
    });

    socket.on('submit_transaction', async (data) => {
        const { type, amount, method, details, userId, userName } = data;
        const msg = `🔔 <b>NEW TRANSACTION</b>\n\n👤 <b>User:</b> ${userName} (ID: <code>${userId}</code>)\n💰 <b>Type:</b> ${type.toUpperCase()}\n💵 <b>Amount:</b> ${amount} ETB\n🏦 <b>Method:</b> ${method}\n📝 <b>Details:</b> ${details}`;
        const keyboard = Markup.inlineKeyboard([[Markup.button.callback('✅ Approve', `approve_${type}_${userId}_${amount}`), Markup.button.callback('❌ Reject', `reject_${type}_${userId}`)]]);
        bot.telegram.sendMessage(FINANCE_ADMIN_ID, msg, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }).catch(e => console.log(e));
        await new Transaction({ userId, userName, type, amount, method, details }).save();
        socket.emit('tx_submitted');
    });

    socket.on('get_history', async (userId) => {
        const history = await Transaction.find({ userId }).sort({ date: -1 }).limit(10);
        socket.emit('history_data', history);
    });

    socket.on('disconnect', () => { roomState.players--; updateRoomStats(); checkTimer(); });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Serverii portii ${PORT} irratti hojjechaa jira...`));
