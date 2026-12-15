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
const bot = new Telegraf(process.env.BOT_TOKEN, { telegram: { agent: new https.Agent({ family: 4 }) } });
const WEB_APP_URL = process.env.WEB_APP_URL || 'https://example.com';
const INITIAL_SUPER_ADMIN_ID = process.env.INITIAL_SUPER_ADMIN_ID || "YOUR_ID_HERE";

// ===== TTS =====
app.get('/api/tts', (req, res) => {
    const text = req.query.text;
    if (!text) return res.status(400).send('No text');
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=am&client=tw-ob&idx=0&total=1&textlen=${text.length}`;
    https.get(url, (response) => {
        if (response.statusCode === 200) { res.set('Content-Type', 'audio/mpeg'); response.pipe(res); }
        else res.status(response.statusCode).send('Error');
    }).on('error', () => res.status(500).send('Err'));
});

// ===== DB =====
mongoose.connect(process.env.MONGODB_URI)
    .then(() => { console.log("📁 MongoDB connected!"); initSuperAdmin(); initDefaultMenus(); })
    .catch(err => console.error("DB Error:", err));

const User = mongoose.model('User', new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    firstName: String,
    phone: String,
    mainBalance: { type: Number, default: 0 },
    playBalance: { type: Number, default: 15 },
    isBanned: { type: Boolean, default: false },
    lastClaim: { type: Date, default: null }
}));

const Admin = mongoose.model('Admin', new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    name: String,
    role: { type: String, enum: ['super_admin', 'sub_admin'], default: 'sub_admin' },
    isActive: { type: Boolean, default: true }
}));

const Transaction = mongoose.model('Transaction', new mongoose.Schema({
    userId: String, userName: String, type: String, amount: Number, method: String, details: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    processedBy: String, processedByName: String, processedAt: Date,
    date: { type: Date, default: Date.now }
}));

const Setting = mongoose.model('Setting', new mongoose.Schema({ key: String, value: String }));
const Task = mongoose.model('Task', new mongoose.Schema({
    title: String, reward: Number, isActive: { type: Boolean, default: true }
}));

const MenuItem = mongoose.model('MenuItem', new mongoose.Schema({
    title: String, subtitle: String, icon: String,
    section: { type: String, enum: ['bonus', 'activity'], default: 'bonus' },
    action: String, isActive: { type: Boolean, default: true }, order: { type: Number, default: 0 }
}));

async function initSuperAdmin() {
    if (INITIAL_SUPER_ADMIN_ID === "YOUR_ID_HERE") return console.log("⚠️ INITIAL_SUPER_ADMIN_ID missing!");
    const existing = await Admin.findOne({ telegramId: INITIAL_SUPER_ADMIN_ID });
    if (!existing) {
        await new Admin({ telegramId: INITIAL_SUPER_ADMIN_ID, name: "Main Admin", role: "super_admin", isActive: true }).save();
        console.log("👑 Super Admin initialized.");
    } else {
        existing.role = 'super_admin'; existing.isActive = true; await existing.save();
    }
}

async function initDefaultMenus() {
    if (await MenuItem.countDocuments() > 0) return;
    await MenuItem.insertMany([
        { title: 'Daily Login Bonus', subtitle: 'Claim your +50 ETB', icon: '🎁', section: 'bonus', action: 'daily_bonus', order: 1 },
        { title: 'Transaction History', subtitle: 'View your past transactions', icon: '📜', section: 'activity', action: 'history', order: 2 },
        { title: 'Leaderboard', subtitle: 'Top players', icon: '👥', section: 'activity', action: 'leaderboard', order: 3 },
        { title: 'Help & Support', subtitle: 'Contact support', icon: '💬', section: 'activity', action: 'help', order: 4 }
    ]);
    console.log("📋 Default menus seeded!");
}

async function checkAdmin(id) {
    if (!id) return null;
    return await Admin.findOne({ telegramId: id.toString(), isActive: true });
}

// ===== BOT =====
bot.start(async (ctx) => {
    let user = await User.findOne({ telegramId: ctx.from.id });
    if (!user) { user = new User({ telegramId: ctx.from.id, firstName: ctx.from.first_name }); await user.save(); }
    const welcomeText = `🎉 <b>እንኳን ወደ ሪቫ ቢንጎ በደህና መጡ!</b>\n🎉 <b>Welcome to Riva Bingo!</b>\n\n📱 ስልክ ቁጥርዎን ያግኙ እና <b>15 ብር</b> ቦነስ ይውሰዱ! 🎁`;
    if (!user.phone) {
        return ctx.replyWithPhoto({ url: `${WEB_APP_URL}/logo.png` },
            { caption: welcomeText, parse_mode: 'HTML', reply_markup: { keyboard: [[Markup.button.contactRequest('📱 Share Contact / ስልክ ያጋሩ')]], resize_keyboard: true } }
        ).catch(() => ctx.replyWithHTML(welcomeText, Markup.keyboard([[Markup.button.contactRequest('📱 Share Contact / ስልክ ያጋሩ')]]).resize()));
    }
    await showMainMenu(ctx);
});

bot.on('contact', async (ctx) => {
    let user = await User.findOne({ telegramId: ctx.from.id });
    if (!user) user = new User({ telegramId: ctx.from.id, firstName: ctx.from.first_name });
    user.phone = ctx.message.contact.phone_number;
    await user.save();
    const successMsg = `✅ <b>Phone Verified!</b>\n\n🎉 <b>Welcome, ${user.firstName}!</b>\n📱 <code>${user.phone}</code>\n💰 Bonus: <b>15 ETB</b>\n\n👇 <i>Use the menu below to start playing!</i>`;
    await showMainMenu(ctx, successMsg);
});

async function showMainMenu(ctx, customText = null) {
    const admin = await checkAdmin(ctx.from.id);
    const keyboard = [
        [{ text: '🎮 Play / ጨዋታ' }, { text: '💰 Deposit / ገንዘብ ማስገባት' }],
        [{ text: '📊 Balance / ቀሪ ሂሳብ' }, { text: '💸 Withdraw / ገንዘብ ማውጣት' }],
        [{ text: '❓ Help / እርዳታ' }, { text: '📢 Channel / ቻናል' }]
    ];
    if (admin) keyboard.push([Markup.button.webApp('👨‍💻 Admin Panel', `${WEB_APP_URL}/admin.html?id=${ctx.from.id}`)]);
    ctx.replyWithHTML(customText || `👇 <b>Main Menu</b>`, Markup.keyboard(keyboard).resize());
}

bot.hears(['🎮 Play / ጨዋታ'], async (ctx) => {
    const user = await User.findOne({ telegramId: ctx.from.id });
    if (user?.isBanned) return ctx.reply("⛔ Account banned. Contact support.");
    const total = (user?.mainBalance || 0) + (user?.playBalance || 0);
    ctx.replyWithHTML(`🎮 <b>RIVA BINGO</b>\n\n👤 <b>${user.firstName}</b>\n💰 <b>${total} ETB</b>\n📉 Stake: <b>10 ETB</b>\n\n👇 <i>Open the game:</i>`,
        Markup.inlineKeyboard([[Markup.button.webApp('🎮 ENTER GAME ROOM', WEB_APP_URL)]]));
});

bot.hears(['📊 Balance / ቀሪ ሂሳብ'], async (ctx) => {
    const user = await User.findOne({ telegramId: ctx.from.id });
    if (!user) return;
    ctx.reply(`💰 Main: ${user.mainBalance} ETB\n🎁 Bonus: ${user.playBalance} ETB\n📊 Total: ${user.mainBalance + user.playBalance} ETB`);
});

bot.action(/process_(approve|reject)_(.+)/, async (ctx) => {
    const admin = await checkAdmin(ctx.from.id);
    if (!admin) return ctx.answerCbQuery("⛔ Unauthorized!");
    const action = ctx.match[1], txId = ctx.match[2];
    const tx = await Transaction.findOneAndUpdate(
        { _id: txId, status: 'pending' },
        { $set: { status: action === 'approve' ? 'approved' : 'rejected', processedBy: admin.telegramId, processedByName: admin.name, processedAt: new Date() } },
        { new: true }
    );
    if (!tx) return ctx.answerCbQuery("⚠️ Already processed!", { show_alert: true });
    const user = await User.findOne({ telegramId: tx.userId });
    if (user) {
        if (action === 'approve' && tx.type === 'deposit') user.mainBalance += tx.amount;
        if (action === 'reject' && tx.type === 'withdraw') user.mainBalance += tx.amount;
        await user.save();
        bot.telegram.sendMessage(tx.userId, action === 'approve' ? "✅ Request approved" : "❌ Request rejected").catch(() => {});
    }
    ctx.editMessageText(`${action === 'approve' ? '✅ APPROVED' : '❌ REJECTED'}\nBy: ${admin.name}`, { parse_mode: 'HTML' });
    ctx.answerCbQuery("Processed!");
});

bot.launch().catch(err => console.error("Bot Error:", err));
app.use(express.static('public'));

// ===== GAME =====
let roomState = { players: 0, timer: 40, isGameRunning: false, calledNumbers: [], globalSelectedCards: [] };
let timerInterval = null, gameInterval = null;
const cardDeductions = new Map();
const activePlayers = new Map();
const STAKE = 10, PRIZE_RATE = 0.85;

function generateBingoCard() {
    const cols = [{min:1,max:15},{min:16,max:30},{min:31,max:45},{min:46,max:60},{min:61,max:75}];
    const card = [];
    for (let i = 0; i < 5; i++) {
        const c = [];
        while (c.length < 5) { const n = Math.floor(Math.random() * (cols[i].max - cols[i].min + 1)) + cols[i].min; if (!c.includes(n)) c.push(n); }
        card.push(c);
    }
    card[2][2] = "FREE";
    return card;
}

function updateRoomStats() {
    io.emit('room_stats', {
        players: roomState.players,
        cards: roomState.globalSelectedCards.length,
        prize: Math.floor(roomState.globalSelectedCards.length * STAKE * PRIZE_RATE)
    });
}

function checkTimer() {
    if (roomState.globalSelectedCards.length >= 3 && !roomState.isGameRunning && !timerInterval) {
        roomState.timer = 40; io.emit('timer_update', roomState.timer);
        timerInterval = setInterval(() => {
            roomState.timer--; io.emit('timer_update', roomState.timer);
            if (roomState.timer <= 0) { clearInterval(timerInterval); timerInterval = null; startGameRound(); }
        }, 1000);
    } else if (roomState.globalSelectedCards.length < 3 && timerInterval) {
        clearInterval(timerInterval); timerInterval = null; roomState.timer = 40; io.emit('timer_update', roomState.timer);
    }
}

function getMissingCount(card, called) {
    let minM = 99;
    for (let r = 0; r < 5; r++) { let m = 0; for (let c = 0; c < 5; c++) if (card[r][c] !== 'FREE' && !called.includes(card[r][c])) m++; if (m < minM) minM = m; }
    for (let c = 0; c < 5; c++) { let m = 0; for (let r = 0; r < 5; r++) if (card[r][c] !== 'FREE' && !called.includes(card[r][c])) m++; if (m < minM) minM = m; }
    let d1 = 0, d2 = 0;
    for (let i = 0; i < 5; i++) { if (card[i][i] !== 'FREE' && !called.includes(card[i][i])) d1++; if (card[i][4 - i] !== 'FREE' && !called.includes(card[i][4 - i])) d2++; }
    if (d1 < minM) minM = d1; if (d2 < minM) minM = d2;
    let cm = 0; [[0,0],[0,4],[4,0],[4,4]].forEach(([r,c]) => { if (card[r][c] !== 'FREE' && !called.includes(card[r][c])) cm++; });
    if (cm < minM) minM = cm;
    let tm = 0; [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[2,0],[1,4],[2,4]].forEach(([r,c]) => { if (card[r][c] !== 'FREE' && !called.includes(card[r][c])) tm++; });
    if (tm < minM) minM = tm;
    return minM;
}

function getWinningDetails(card, called) {
    const ok = (v) => v === 'FREE' || called.includes(v);
    for (let r = 0; r < 5; r++) if (card[r].every(ok)) return { pattern: 'Row (Horizontal)', coords: [[r,0],[r,1],[r,2],[r,3],[r,4]] };
    for (let c = 0; c < 5; c++) { let f = true; for (let r = 0; r < 5; r++) if (!ok(card[r][c])) f = false; if (f) return { pattern: 'Column (Vertical)', coords: [[0,c],[1,c],[2,c],[3,c],[4,c]] }; }
    let d1 = true; for (let i = 0; i < 5; i++) if (!ok(card[i][i])) d1 = false;
    if (d1) return { pattern: 'Diagonal', coords: [[0,0],[1,1],[2,2],[3,3],[4,4]] };
    let d2 = true; for (let i = 0; i < 5; i++) if (!ok(card[i][4-i])) d2 = false;
    if (d2) return { pattern: 'Anti-Diagonal', coords: [[0,4],[1,3],[2,2],[3,1],[4,0]] };
    const corners = [[0,0],[0,4],[4,0],[4,4]];
    if (corners.every(([r,c]) => ok(card[r][c]))) return { pattern: 'Four Corners', coords: corners };
    const t = [[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[2,0],[1,4],[2,4]];
    if (t.every(([r,c]) => ok(card[r][c]))) return { pattern: 'T-Shape', coords: t };
    return { pattern: 'Bingo', coords: [] };
}

function startGameRound() {
    roomState.isGameRunning = true; roomState.calledNumbers = [];
    io.emit('status_update', 'playing');
    activePlayers.clear();
    for (const [, s] of io.sockets.sockets) {
        if (s.myCards?.length > 0 && s.userId) {
            activePlayers.set(s.userId.toString(), { cards: s.myCards, cardIds: s.myCardIds || [], userName: s.userName || 'Player' });
        }
        s.selectedCards = [];
    }

    gameInterval = setInterval(async () => {
        if (roomState.calledNumbers.length >= 75) {
            clearInterval(gameInterval); gameInterval = null; roomState.isGameRunning = false;
            io.emit('status_update', 'waiting');
            activePlayers.clear();
            for (const [, ded] of cardDeductions) {
                if (ded.userId) {
                    const u = await User.findOne({ telegramId: ded.userId });
                    if (u) { u.playBalance += ded.playUsed; u.mainBalance += ded.mainUsed; await u.save(); }
                }
            }
            cardDeductions.clear();
            io.emit('error_msg', 'No winner. Stakes refunded.');
            roomState.globalSelectedCards = []; io.emit('update_global_cards', []);
            updateRoomStats(); checkTimer(); return;
        }
        let num; do { num = Math.floor(Math.random() * 75) + 1; } while (roomState.calledNumbers.includes(num));
        roomState.calledNumbers.push(num); io.emit('new_number', num);

        let ended = false;
        for (const [, s] of io.sockets.sockets) {
            if (ended) break;
            if (s.myCards) {
                for (let i = 0; i < s.myCards.length; i++) {
                    const card = s.myCards[i];
                    const missing = getMissingCount(card, roomState.calledNumbers);
                    if (missing === 0 && !ended) {
                        ended = true;
                        const prize = Math.floor(roomState.globalSelectedCards.length * STAKE * PRIZE_RATE);
                        const details = getWinningDetails(card, roomState.calledNumbers);
                        if (s.userId) User.findOne({ telegramId: s.userId }).then(u => { if (u) { u.mainBalance += prize; u.save(); } });
                        io.emit('winner_announced', {
                            name: s.userName || 'Player',
                            winnerId: s.userId || null,
                            cardId: s.myCardIds?.[i] || null,
                            prize, winningCard: card, winningNumber: num,
                            winningPattern: details.pattern, winningCoords: details.coords,
                            totalCardsOfWinner: s.myCards.length
                        });
                        clearInterval(gameInterval); gameInterval = null; roomState.isGameRunning = false;
                        cardDeductions.clear(); activePlayers.clear();
                        setTimeout(() => {
                            io.emit('status_update', 'waiting');
                            roomState.globalSelectedCards = []; io.emit('update_global_cards', []);
                            updateRoomStats(); checkTimer();
                        }, 15000);
                        break;
                    } else if (missing <= 3 && missing > 0) {
                        s.emit('almost_bingo', { index: i, missing });
                    }
                }
            }
        }
    }, 3000);
}

// ===== SOCKETS =====
io.on('connection', (socket) => {
    roomState.players++; updateRoomStats(); io.emit('update_global_cards', roomState.globalSelectedCards);
    if (!roomState.isGameRunning) socket.emit('timer_update', roomState.timer);
    checkTimer();

    socket.on('get_user_data', async (userId) => {
        if (!userId) return;
        let user = await User.findOne({ telegramId: userId.toString() });
        if (!user) { user = new User({ telegramId: userId.toString(), firstName: "Player" }); await user.save(); }
        socket.userId = userId.toString();
        socket.userName = user.firstName;
        socket.emit('user_data_update', { main: user.mainBalance, play: user.playBalance, phone: user.phone, firstName: user.firstName });

        if (roomState.isGameRunning) {
            const active = activePlayers.get(userId.toString());
            if (active) {
                socket.myCards = active.cards; socket.myCardIds = active.cardIds;
                socket.userName = active.userName || user.firstName;
                socket.emit('your_cards', { cards: active.cards, cardIds: active.cardIds });
            }
            socket.emit('sync_called_numbers', roomState.calledNumbers);
            socket.emit('status_update', 'playing');
        }
    });

    socket.on('claim_daily_bonus', async (userId) => {
        const user = await User.findOne({ telegramId: userId });
        if (!user || user.isBanned) return;
        const now = new Date();
        if (user.lastClaim && (now - user.lastClaim) < 24 * 60 * 60 * 1000) return socket.emit('error_msg', 'Already claimed today!');
        user.playBalance += 50; user.lastClaim = now; await user.save();
        socket.emit('user_data_update', { main: user.mainBalance, play: user.playBalance, phone: user.phone, firstName: user.firstName });
        socket.emit('success_msg', '✅ +50 ETB Claimed!');
    });

    socket.on('get_deposit_info', async () => {
        const acc = await Setting.findOne({ key: 'deposit_account' });
        const name = await Setting.findOne({ key: 'deposit_name' });
        socket.emit('deposit_info', { account: acc?.value || "0918195785", name: name?.value || "Hailemichael" });
    });

    socket.on('get_menu_items', async () => {
        socket.emit('menu_items_data', await MenuItem.find({ isActive: true }).sort({ order: 1 }));
    });

    socket.on('card_selected', async (data) => {
        const { cardId, allSelected, userId, userName } = data;
        socket.userId = userId; socket.userName = userName;
        if (roomState.globalSelectedCards.includes(cardId)) return;

        let playUsed = 0, mainUsed = 0;
        if (userId) {
            const u = await User.findOne({ telegramId: userId });
            if (!u || u.isBanned) return socket.emit('error_msg', 'Account restricted!');
            if ((u.mainBalance + u.playBalance) < STAKE) return socket.emit('error_msg', 'Balance hin gaha!');
            let d = STAKE;
            if (u.playBalance >= d) { u.playBalance -= d; playUsed = d; }
            else { playUsed = u.playBalance; d -= u.playBalance; u.playBalance = 0; u.mainBalance -= d; mainUsed = d; }
            await u.save();
            socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance });
        }
        roomState.globalSelectedCards.push(cardId);
        cardDeductions.set(cardId, { socketId: socket.id, userId, playUsed, mainUsed });
        socket.selectedCards = socket.selectedCards || [];
        socket.selectedCards.push(cardId);
        io.emit('update_global_cards', roomState.globalSelectedCards);
        updateRoomStats(); checkTimer();

        if (allSelected?.length > 0) {
            const c = allSelected.map(() => generateBingoCard());
            socket.myCards = c; socket.myCardIds = allSelected;
            socket.emit('your_cards', { cards: c, cardIds: allSelected });
        }
    });

    socket.on('card_deselected', async (data) => {
        const { cardId, allSelected } = data;
        socket.selectedCards = (socket.selectedCards || []).filter(id => id !== cardId);
        roomState.globalSelectedCards = roomState.globalSelectedCards.filter(id => id !== cardId);
        io.emit('update_global_cards', roomState.globalSelectedCards);

        const ded = cardDeductions.get(cardId);
        if (ded?.userId) {
            const u = await User.findOne({ telegramId: ded.userId });
            if (u) {
                u.playBalance += ded.playUsed; u.mainBalance += ded.mainUsed;
                await u.save();
                socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance });
            }
            cardDeductions.delete(cardId);
        }
        updateRoomStats(); checkTimer();
        if (allSelected?.length > 0) {
            const c = allSelected.map(() => generateBingoCard());
            socket.myCards = c; socket.myCardIds = allSelected;
            socket.emit('your_cards', { cards: c, cardIds: allSelected });
        } else {
            socket.myCards = []; socket.myCardIds = [];
            socket.emit('clear_cards');
        }
    });

    socket.on('submit_transaction', async (data) => {
        const { type, amount, method, details, userId, userName } = data;
        if (type === 'withdraw') {
            const u = await User.findOne({ telegramId: userId });
            if (!u || u.isBanned || u.mainBalance < amount) return socket.emit('error_msg', 'Insufficient Main Balance!');
            u.mainBalance -= amount; await u.save();
            socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance });
        }
        const tx = new Transaction({ userId, userName, type, amount, method, details, status: 'pending' });
        await tx.save();
        const msg = `🔔 <b>NEW TRANSACTION</b>\n\n👤 ${userName} (<code>${userId}</code>)\n💰 ${type.toUpperCase()}\n💵 ${amount} ETB\n🏦 ${method}\n📝 ${details}`;
        const kb = Markup.inlineKeyboard([[Markup.button.callback('✅ Approve', `process_approve_${tx._id}`), Markup.button.callback('❌ Reject', `process_reject_${tx._id}`)]]);
        (await Admin.find({ isActive: true })).forEach(a => bot.telegram.sendMessage(a.telegramId, msg, { parse_mode: 'HTML', reply_markup: kb.reply_markup }).catch(() => {}));
        socket.emit('tx_submitted');
    });

    socket.on('get_history', async (userId) => {
        socket.emit('history_data', await Transaction.find({ userId }).sort({ date: -1 }).limit(10));
    });

    // ===== ADMIN =====
    socket.on('admin_get_dashboard', async (adminId) => {
        const admin = await checkAdmin(adminId);
        if (!admin) return socket.emit('admin_unauthorized');
        const players = await User.find(), txs = await Transaction.find();
        const stats = {
            totalPlayers: players.length,
            pendingTxs: txs.filter(t => t.status === 'pending').length,
            totalDeposit: txs.filter(t => t.type === 'deposit' && t.status === 'approved').reduce((a, c) => a + c.amount, 0),
            totalWithdraw: txs.filter(t => t.type === 'withdraw' && t.status === 'approved').reduce((a, c) => a + c.amount, 0)
        };
        const recentTxs = txs.sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 10);
        const subAdmins = await Admin.find({ role: 'sub_admin' });
        const getSet = async (k, d) => (await Setting.findOne({ key: k }))?.value || d;
        socket.emit('admin_main_dashboard', {
            stats, recentTxs, subAdmins,
            settings: {
                account: await getSet('deposit_account', ''),
                name: await getSet('deposit_name', ''),
                minDeposit: await getSet('min_deposit', 30),
                maxWithdraw: await getSet('max_withdraw', 10000),
                channelLink: await getSet('channel_link', '')
            }
        });
    });

    socket.on('admin_get_all_txs', async (adminId) => {
        if (!await checkAdmin(adminId)) return;
        socket.emit('admin_all_txs', await Transaction.find().sort({ date: -1 }).limit(100));
    });

    socket.on('admin_process_tx', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const tx = await Transaction.findOneAndUpdate(
            { _id: data.txId, status: 'pending' },
            { $set: { status: data.action === 'approve' ? 'approved' : 'rejected', processedBy: admin.telegramId, processedByName: admin.name, processedAt: new Date() } },
            { new: true }
        );
        if (!tx) return socket.emit('admin_action_msg', '⚠️ Not found or already processed!');
        const u = await User.findOne({ telegramId: tx.userId });
        if (u) {
            if (data.action === 'approve' && tx.type === 'deposit') u.mainBalance += tx.amount;
            if (data.action === 'reject' && tx.type === 'withdraw') u.mainBalance += tx.amount;
            await u.save();
            bot.telegram.sendMessage(tx.userId, data.action === 'approve' ? "✅ Approved" : "❌ Rejected").catch(() => {});
        }
        socket.emit('admin_action_msg', `✅ Transaction ${data.action}d!`);
        socket.emit('admin_get_all_txs', data.adminId);
        socket.emit('admin_get_dashboard', data.adminId);
    });

    socket.on('admin_search_player', async (data) => {
        if (!await checkAdmin(data.adminId)) return;
        socket.emit('admin_search_results', await User.find({
            $or: [{ telegramId: { $regex: data.query, $options: 'i' } }, { firstName: { $regex: data.query, $options: 'i' } }, { phone: { $regex: data.query, $options: 'i' } }]
        }).limit(10));
    });

    socket.on('admin_toggle_ban', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const u = await User.findOne({ telegramId: data.targetId });
        if (u) { u.isBanned = !u.isBanned; await u.save(); socket.emit('admin_action_msg', u.isBanned ? '🚫 Banned' : '✅ Unbanned'); }
    });

    socket.on('admin_give_bonus', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const u = await User.findOne({ telegramId: data.targetId });
        if (!u) return socket.emit('admin_action_msg', '❌ User not found');
        if (data.isBonus) u.playBalance += parseInt(data.amount); else u.mainBalance += parseInt(data.amount);
        await u.save();
        socket.emit('admin_action_msg', '✅ Balance updated!');
    });

    socket.on('admin_save_settings', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const pairs = { deposit_account: data.account, deposit_name: data.name, min_deposit: data.minDeposit, max_withdraw: data.maxWithdraw, channel_link: data.channelLink };
        for (const [k, v] of Object.entries(pairs)) await Setting.findOneAndUpdate({ key: k }, { value: v }, { upsert: true });
        socket.emit('admin_action_msg', '✅ Settings saved!');
    });

    socket.on('admin_get_tasks', async (adminId) => { if (await checkAdmin(adminId)) socket.emit('admin_tasks_data', await Task.find()); });
    socket.on('admin_create_task', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await new Task({ title: data.title, reward: parseInt(data.reward) }).save();
        socket.emit('admin_action_msg', '✅ Task created!');
        socket.emit('admin_get_tasks', data.adminId);
    });
    socket.on('admin_delete_task', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await Task.findByIdAndDelete(data.id);
        socket.emit('admin_action_msg', '❌ Task deleted!');
        socket.emit('admin_get_tasks', data.adminId);
    });

    socket.on('admin_broadcast', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        let count = 0;
        for (const u of await User.find()) { bot.telegram.sendMessage(u.telegramId, `📢 <b>Admin:</b>\n\n${data.msg}`, { parse_mode: 'HTML' }).catch(() => {}); count++; }
        socket.emit('admin_action_msg', `✅ Sent to ${count} users.`);
    });

    socket.on('admin_add_sub', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        let s = await Admin.findOne({ telegramId: data.targetId });
        if (s) { s.isActive = true; s.name = data.name; await s.save(); }
        else await new Admin({ telegramId: data.targetId, name: data.name, role: 'sub_admin' }).save();
        bot.telegram.sendMessage(data.targetId, "🎉 You are now Sub-Admin!").catch(() => {});
        socket.emit('admin_action_msg', '✅ Sub-Admin added!');
        socket.emit('admin_get_dashboard', data.adminId);
    });
    socket.on('admin_remove_sub', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await Admin.findOneAndUpdate({ telegramId: data.targetId }, { isActive: false });
        socket.emit('admin_action_msg', '✅ Sub-Admin removed!');
        socket.emit('admin_get_dashboard', data.adminId);
    });

    socket.on('admin_get_menus', async (adminId) => { if (await checkAdmin(adminId)) socket.emit('admin_menus_data', await MenuItem.find().sort({ order: 1 })); });
    socket.on('admin_add_menu', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await new MenuItem({ title: data.title, subtitle: data.subtitle, icon: data.icon, section: data.section, action: data.action }).save();
        socket.emit('admin_action_msg', '✅ Menu added!');
        socket.emit('admin_get_menus', data.adminId);
    });
    socket.on('admin_delete_menu', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await MenuItem.findByIdAndDelete(data.id);
        socket.emit('admin_action_msg', '❌ Menu deleted!');
        socket.emit('admin_get_menus', data.adminId);
    });
    socket.on('admin_toggle_menu', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const m = await MenuItem.findById(data.id);
        if (m) { m.isActive = !m.isActive; await m.save(); }
        socket.emit('admin_get_menus', data.adminId);
    });

    socket.on('disconnect', async () => {
        roomState.players = Math.max(0, roomState.players - 1);
        if (!roomState.isGameRunning && socket.selectedCards?.length > 0) {
            for (const cardId of socket.selectedCards) {
                roomState.globalSelectedCards = roomState.globalSelectedCards.filter(id => id !== cardId);
                const ded = cardDeductions.get(cardId);
                if (ded?.userId) {
                    const u = await User.findOne({ telegramId: ded.userId });
                    if (u) { u.playBalance += ded.playUsed; u.mainBalance += ded.mainUsed; await u.save(); }
                    cardDeductions.delete(cardId);
                }
            }
            socket.selectedCards = [];
            io.emit('update_global_cards', roomState.globalSelectedCards);
        }
        updateRoomStats(); checkTimer();
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Server on port ${PORT}`));
