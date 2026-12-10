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
const INITIAL_SUPER_ADMIN_ID = process.env.INITIAL_SUPER_ADMIN_ID || "YOUR_ID_HERE";

// 🟢 TTS PROXY
app.get('/api/tts', (req, res) => {
    const text = req.query.text;
    if (!text) return res.status(400).send('No text');
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=am&client=tw-ob&idx=0&total=1&textlen=${text.length}`;
    https.get(url, (response) => {
        if (response.statusCode === 200) { res.set('Content-Type', 'audio/mpeg'); response.pipe(res); } 
        else { res.status(response.statusCode).send('Error'); }
    }).on('error', () => res.status(500).send('Err'));
});

// 🟢 DATABASE SCHEMAS
mongoose.connect(process.env.MONGODB_URI)
    .then(() => { console.log("📁 MongoDB connect!"); initSuperAdmin(); })
    .catch(err => console.error("DB Error:", err));

const UserSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    firstName: String,
    phone: String,
    mainBalance: { type: Number, default: 0 },
    playBalance: { type: Number, default: 15 },
    lastClaim: { type: Date, default: null }
});
const User = mongoose.model('User', UserSchema);

const AdminSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    name: String,
    role: { type: String, enum: ['super_admin', 'sub_admin'], default: 'sub_admin' },
    isActive: { type: Boolean, default: true }
});
const Admin = mongoose.model('Admin', AdminSchema);

const TxSchema = new mongoose.Schema({
    userId: String, userName: String, type: String, amount: Number, method: String, details: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    processedBy: String, processedByName: String, processedAt: Date,
    date: { type: Date, default: Date.now }
});
const Transaction = mongoose.model('Transaction', TxSchema);

const SettingSchema = new mongoose.Schema({ key: String, value: String });
const Setting = mongoose.model('Setting', SettingSchema);

// 🟢 TASK SCHEMA
const TaskSchema = new mongoose.Schema({
    title: String, reward: Number, reqAction: String, isActive: { type: Boolean, default: true }
});
const Task = mongoose.model('Task', TaskSchema);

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

async function checkAdmin(id) {
    if (!id) return null;
    return await Admin.findOne({ telegramId: id.toString(), isActive: true });
}

// 🟢 BOT LOGIC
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
    ctx.reply(`✅ Phone saved: ${user.phone}`);
    await showMainMenu(ctx);
});

async function showMainMenu(ctx) {
    const admin = await checkAdmin(ctx.from.id);
    let keyboard = [
        [{ text: '🎮 Play / ጨዋታ' }, { text: '💰 Deposit / ገንዘብ ማስገባት' }],
        [{ text: '📊 Balance / ቀሪ ሂሳብ' }, { text: '💸 Withdraw / ገንዘብ ማውጣት' }],
        [{ text: '❓ Help / እርዳታ' }, { text: '📢 Channel / ቻናል' }]
    ];
    if (admin) {
        keyboard.push([Markup.button.webApp('👨‍💻 Admin Panel', `${WEB_APP_URL}/admin.html?id=${ctx.from.id}`)]);
    }
    ctx.replyWithHTML(`👇 Menu`, Markup.keyboard(keyboard).resize());
}

bot.hears(['🎮 Play / ጨዋታ'], async (ctx) => {
    const user = await User.findOne({ telegramId: ctx.from.id });
    const totalBal = (user?.mainBalance || 0) + (user?.playBalance || 0);
    ctx.replyWithHTML(`🎮 <b>Start Game</b>\n💰 <b>Balance:</b> ${totalBal} ETB\n\n👉 Stake: 10 ETB`,
        Markup.inlineKeyboard([[Markup.button.webApp('🎮 OPEN GAME', WEB_APP_URL)]]));
});

bot.hears(['📊 Balance / ቀሪ ሂሳብ'], async (ctx) => {
    const user = await User.findOne({ telegramId: ctx.from.id });
    if(!user) return;
    ctx.reply(`💰 Main: ${user.mainBalance} ETB\n🎁 Bonus: ${user.playBalance} ETB\n📊 Total: ${user.mainBalance + user.playBalance} ETB`);
});

// 🟢 APPROVE/REJECT CALLBACKS (Race Condition Protected)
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
        if (action === 'approve') {
            if (tx.type === 'deposit') user.mainBalance += tx.amount; // Deposit approved -> Add
            // Withdraw approved -> Do nothing (already deducted)
        } else if (action === 'reject') {
            if (tx.type === 'withdraw') user.mainBalance += tx.amount; // Withdraw rejected -> Refund
        }
        await user.save();
        bot.telegram.sendMessage(tx.userId, action === 'approve' ? "✅ Your request is approved" : "❌ Your request is rejected").catch(()=>{});
    }
    ctx.editMessageText(`${action === 'approve' ? '✅ APPROVED' : '❌ REJECTED'}\nBy: ${admin.name}`, { parse_mode: 'HTML' });
    ctx.answerCbQuery("Processed!");
});

bot.launch().catch(err => console.error("Bot Error:", err));
app.use(express.static('public'));

// 🟢 GAME LOGIC
let roomState = { players: 0, timer: 40, isGameRunning: false, calledNumbers: [], globalSelectedCards: [] };
let timerInterval = null; let gameInterval = null;

function generateBingoCard() {
    const card = []; const cols = [{min:1,max:15},{min:16,max:30},{min:31,max:45},{min:46,max:60},{min:61,max:75}];
    for(let i=0;i<5;i++){ let c=[]; while(c.length<5){ let n=Math.floor(Math.random()*(cols[i].max-cols[i].min+1))+cols[i].min; if(!c.includes(n)) c.push(n); } card.push(c); }
    card[2][2] = "FREE"; let f=[]; for(let r=0;r<5;r++) f.push([card[0][r],card[1][r],card[2][r],card[3][r],card[4][r]]);
    return f;
}
function updateRoomStats() { io.emit('room_stats', { players: roomState.players, prize: Math.floor(roomState.globalSelectedCards.length * 10 * 0.85) }); }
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
    for(let r=0;r<5;r++){let m=0;for(let c=0;c<5;c++)if(card[r][c]!=='FREE'&&!called.includes(card[r][c]))m++;if(m<minM)minM=m;}
    for(let c=0;c<5;c++){let m=0;for(let r=0;r<5;r++)if(card[r][c]!=='FREE'&&!called.includes(card[r][c]))m++;if(m<minM)minM=m;}
    let d1=0,d2=0;for(let i=0;i<5;i++){if(card[i][i]!=='FREE'&&!called.includes(card[i][i]))d1++;if(card[i][4-i]!=='FREE'&&!called.includes(card[i][4-i]))d2++;}if(d1<minM)minM=d1;if(d2<minM)minM=d2;
    let cm=0;[card[0][0],card[0][4],card[4][0],card[4][4]].forEach(n=>{if(n!=='FREE'&&!called.includes(n))cm++;});if(cm<minM)minM=cm;
    let tm=0;[[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[2,0],[1,4],[2,4]].forEach(c=>{let v=card[c[0]][c[1]];if(v!=='FREE'&&!called.includes(v))tm++;});if(tm<minM)minM=tm;
    return minM;
}
function startGameRound() {
    roomState.isGameRunning = true; roomState.calledNumbers = []; io.emit('status_update', 'playing');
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
                    } else if (missing <= 3 && missing > 0) socket.emit('almost_bingo', { index: index, missing: missing });
                });
            }
        }
    }, 3000); 
}

io.on('connection', (socket) => {
    roomState.players++; updateRoomStats(); io.emit('update_global_cards', roomState.globalSelectedCards);
    if (roomState.isGameRunning) socket.emit('late_joiner'); else socket.emit('timer_update', roomState.timer);
    checkTimer();

    socket.on('get_user_data', async (userId) => {
        const user = await User.findOne({ telegramId: userId });
        if (user) socket.emit('user_data_update', { main: user.mainBalance, play: user.playBalance, phone: user.phone });
    });

    socket.on('claim_daily_bonus', async (userId) => {
        const user = await User.findOne({ telegramId: userId });
        if (!user) return;
        const now = new Date();
        if (user.lastClaim && (now - user.lastClaim) < 24 * 60 * 60 * 1000) return socket.emit('error_msg', 'Already claimed today!');
        user.playBalance += 50; user.lastClaim = now; await user.save();
        socket.emit('user_data_update', { main: user.mainBalance, play: user.playBalance, phone: user.phone });
        socket.emit('success_msg', '✅ +50 ETB Claimed!');
    });

    socket.on('get_deposit_info', async () => {
        const acc = await Setting.findOne({ key: 'deposit_account' });
        const name = await Setting.findOne({ key: 'deposit_name' });
        socket.emit('deposit_info', { account: acc?acc.value:"0918195785", name: name?name.value:"Hailemichael" });
    });
    
    socket.on('card_selected', async (data) => {
        const { cardId, allSelected, userId, userName } = data;
        socket.userId = userId; socket.userName = userName;
        if (!roomState.globalSelectedCards.includes(cardId)) {
            roomState.globalSelectedCards.push(cardId); io.emit('update_global_cards', roomState.globalSelectedCards);
            if(userId) { 
                const u = await User.findOne({ telegramId: userId }); 
                if(u) {
                    if((u.mainBalance + u.playBalance) >= 10) {
                        let deduct = 10;
                        if (u.playBalance >= deduct) { u.playBalance -= deduct; } 
                        else { deduct -= u.playBalance; u.playBalance = 0; u.mainBalance -= deduct; }
                        await u.save(); socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance }); 
                    } else return socket.emit('error_msg', 'Balance hin gaha!');
                }
            }
            updateRoomStats(); checkTimer();
        }
        if (allSelected && allSelected.length > 0) { let c = []; for(let i=0; i<allSelected.length; i++) c.push(generateBingoCard()); socket.myCards = c; socket.emit('your_cards', { cards: c, cardIds: allSelected }); }
    });

    socket.on('card_deselected', async (data) => {
        const { cardId, allSelected, userId } = data;
        roomState.globalSelectedCards = roomState.globalSelectedCards.filter(id => id !== cardId); io.emit('update_global_cards', roomState.globalSelectedCards);
        if(userId) { const u = await User.findOne({ telegramId: userId }); if(u) { u.playBalance += 10; await u.save(); socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance }); } }
        updateRoomStats(); checkTimer();
        if (allSelected && allSelected.length > 0) { let c = []; for(let i=0; i<allSelected.length; i++) c.push(generateBingoCard()); socket.myCards = c; socket.emit('your_cards', { cards: c, cardIds: allSelected }); } 
        else { socket.myCards = []; socket.emit('clear_cards'); }
    });

    socket.on('submit_transaction', async (data) => {
        const { type, amount, method, details, userId, userName } = data;
        if(type === 'withdraw') {
            const u = await User.findOne({ telegramId: userId });
            if(!u || u.mainBalance < amount) return socket.emit('error_msg', 'Insufficient Main Balance!');
            u.mainBalance -= amount; await u.save(); socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance }); 
        }
        const tx = new Transaction({ userId, userName, type, amount, method, details, status: 'pending' });
        await tx.save();
        const msg = `🔔 <b>NEW TRANSACTION</b>\n\n👤 User: ${userName} (ID: <code>${userId}</code>)\n💰 Type: ${type.toUpperCase()}\n💵 Amount: ${amount} ETB\n🏦 Method: ${method}\n📝 Details: ${details}`;
        const kb = Markup.inlineKeyboard([[Markup.button.callback('✅ Approve', `process_approve_${tx._id}`), Markup.button.callback('❌ Reject', `process_reject_${tx._id}`)]]);
        const admins = await Admin.find({ isActive: true });
        admins.forEach(a => bot.telegram.sendMessage(a.telegramId, msg, { parse_mode: 'HTML', reply_markup: kb.reply_markup }).catch(()=>{}));
        socket.emit('tx_submitted');
    });

    socket.on('get_history', async (userId) => { socket.emit('history_data', await Transaction.find({ userId }).sort({ date: -1 }).limit(10)); });

    // 🟢 ADMIN DASHBOARD EVENTS
    socket.on('admin_get_dashboard', async (adminId) => {
        const admin = await checkAdmin(adminId);
        if (!admin) return socket.emit('admin_unauthorized');
        
        const players = await User.find();
        const txs = await Transaction.find();
        const stats = {
            totalPlayers: players.length,
            pendingTxs: txs.filter(t => t.status === 'pending').length,
            totalDeposit: txs.filter(t => t.type === 'deposit' && t.status === 'approved').reduce((acc, curr) => acc + curr.amount, 0),
            totalWithdraw: txs.filter(t => t.type === 'withdraw' && t.status === 'approved').reduce((acc, curr) => acc + curr.amount, 0)
        };
        const recentTxs = txs.sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0, 10);
        const subAdmins = await Admin.find({ role: 'sub_admin' });
        const acc = await Setting.findOne({ key: 'deposit_account' });
        const name = await Setting.findOne({ key: 'deposit_name' });
        const tasks = await Task.find();

        socket.emit('admin_main_dashboard', { 
            stats, recentTxs, subAdmins, tasks, settings: { account: acc ? acc.value : '', name: name ? name.value : '' }
        });
    });

    socket.on('admin_get_all_txs', async (adminId) => {
        const admin = await checkAdmin(adminId);
        if (!admin || admin.role !== 'super_admin') return;
        socket.emit('admin_all_txs', await Transaction.find().sort({ date: -1 }).limit(100));
    });

    socket.on('admin_search_player', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        socket.emit('admin_search_results', await User.find({
            $or: [ { telegramId: { $regex: data.query, $options: 'i' } }, { firstName: { $regex: data.query, $options: 'i' } }, { phone: { $regex: data.query, $options: 'i' } } ]
        }).limit(10));
    });

    socket.on('admin_give_bonus', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const user = await User.findOne({ telegramId: data.targetId });
        if (user) {
            if (data.isBonus) user.playBalance += parseInt(data.amount);
            else user.mainBalance += parseInt(data.amount);
            await user.save();
            socket.emit('admin_action_msg', '✅ Balance updated!');
        } else socket.emit('admin_action_msg', '❌ User not found!');
    });

    socket.on('admin_save_settings', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await Setting.findOneAndUpdate({ key: 'deposit_account' }, { value: data.account }, { upsert: true });
        await Setting.findOneAndUpdate({ key: 'deposit_name' }, { value: data.name }, { upsert: true });
        socket.emit('admin_action_msg', '✅ Settings saved!');
    });

    socket.on('admin_create_task', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await new Task({ title: data.title, reward: parseInt(data.reward) }).save();
        socket.emit('admin_action_msg', '✅ Task created!');
        socket.emit('admin_get_dashboard', data.adminId);
    });

    socket.on('admin_broadcast', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const users = await User.find();
        let count = 0;
        users.forEach(u => {
            bot.telegram.sendMessage(u.telegramId, `📢 <b>Admin Message:</b>\n\n${data.msg}`, {parse_mode: 'HTML'}).catch(()=>{});
            count++;
        });
        socket.emit('admin_action_msg', `✅ Broadcast sent to ${count} users.`);
    });

    socket.on('disconnect', () => { roomState.players--; updateRoomStats(); checkTimer(); });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Server on port ${PORT}`));const express = require('express');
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
const INITIAL_SUPER_ADMIN_ID = process.env.INITIAL_SUPER_ADMIN_ID || "YOUR_ID_HERE";

// 🟢 TTS PROXY
app.get('/api/tts', (req, res) => {
    const text = req.query.text;
    if (!text) return res.status(400).send('No text');
    const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(text)}&tl=am&client=tw-ob&idx=0&total=1&textlen=${text.length}`;
    https.get(url, (response) => {
        if (response.statusCode === 200) { res.set('Content-Type', 'audio/mpeg'); response.pipe(res); } 
        else { res.status(response.statusCode).send('Error'); }
    }).on('error', () => res.status(500).send('Err'));
});

// 🟢 DATABASE SCHEMAS
mongoose.connect(process.env.MONGODB_URI)
    .then(() => { console.log("📁 MongoDB connect!"); initSuperAdmin(); })
    .catch(err => console.error("DB Error:", err));

const UserSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    firstName: String,
    phone: String,
    mainBalance: { type: Number, default: 0 },
    playBalance: { type: Number, default: 15 },
    lastClaim: { type: Date, default: null }
});
const User = mongoose.model('User', UserSchema);

const AdminSchema = new mongoose.Schema({
    telegramId: { type: String, required: true, unique: true },
    name: String,
    role: { type: String, enum: ['super_admin', 'sub_admin'], default: 'sub_admin' },
    isActive: { type: Boolean, default: true }
});
const Admin = mongoose.model('Admin', AdminSchema);

const TxSchema = new mongoose.Schema({
    userId: String, userName: String, type: String, amount: Number, method: String, details: String,
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending' },
    processedBy: String, processedByName: String, processedAt: Date,
    date: { type: Date, default: Date.now }
});
const Transaction = mongoose.model('Transaction', TxSchema);

const SettingSchema = new mongoose.Schema({ key: String, value: String });
const Setting = mongoose.model('Setting', SettingSchema);

// 🟢 TASK SCHEMA
const TaskSchema = new mongoose.Schema({
    title: String, reward: Number, reqAction: String, isActive: { type: Boolean, default: true }
});
const Task = mongoose.model('Task', TaskSchema);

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

async function checkAdmin(id) {
    if (!id) return null;
    return await Admin.findOne({ telegramId: id.toString(), isActive: true });
}

// 🟢 BOT LOGIC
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
    ctx.reply(`✅ Phone saved: ${user.phone}`);
    await showMainMenu(ctx);
});

async function showMainMenu(ctx) {
    const admin = await checkAdmin(ctx.from.id);
    let keyboard = [
        [{ text: '🎮 Play / ጨዋታ' }, { text: '💰 Deposit / ገንዘብ ማስገባት' }],
        [{ text: '📊 Balance / ቀሪ ሂሳብ' }, { text: '💸 Withdraw / ገንዘብ ማውጣት' }],
        [{ text: '❓ Help / እርዳታ' }, { text: '📢 Channel / ቻናል' }]
    ];
    if (admin) {
        keyboard.push([Markup.button.webApp('👨‍💻 Admin Panel', `${WEB_APP_URL}/admin.html?id=${ctx.from.id}`)]);
    }
    ctx.replyWithHTML(`👇 Menu`, Markup.keyboard(keyboard).resize());
}

bot.hears(['🎮 Play / ጨዋታ'], async (ctx) => {
    const user = await User.findOne({ telegramId: ctx.from.id });
    const totalBal = (user?.mainBalance || 0) + (user?.playBalance || 0);
    ctx.replyWithHTML(`🎮 <b>Start Game</b>\n💰 <b>Balance:</b> ${totalBal} ETB\n\n👉 Stake: 10 ETB`,
        Markup.inlineKeyboard([[Markup.button.webApp('🎮 OPEN GAME', WEB_APP_URL)]]));
});

bot.hears(['📊 Balance / ቀሪ ሂሳብ'], async (ctx) => {
    const user = await User.findOne({ telegramId: ctx.from.id });
    if(!user) return;
    ctx.reply(`💰 Main: ${user.mainBalance} ETB\n🎁 Bonus: ${user.playBalance} ETB\n📊 Total: ${user.mainBalance + user.playBalance} ETB`);
});

// 🟢 APPROVE/REJECT CALLBACKS (Race Condition Protected)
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
        if (action === 'approve') {
            if (tx.type === 'deposit') user.mainBalance += tx.amount; // Deposit approved -> Add
            // Withdraw approved -> Do nothing (already deducted)
        } else if (action === 'reject') {
            if (tx.type === 'withdraw') user.mainBalance += tx.amount; // Withdraw rejected -> Refund
        }
        await user.save();
        bot.telegram.sendMessage(tx.userId, action === 'approve' ? "✅ Your request is approved" : "❌ Your request is rejected").catch(()=>{});
    }
    ctx.editMessageText(`${action === 'approve' ? '✅ APPROVED' : '❌ REJECTED'}\nBy: ${admin.name}`, { parse_mode: 'HTML' });
    ctx.answerCbQuery("Processed!");
});

bot.launch().catch(err => console.error("Bot Error:", err));
app.use(express.static('public'));

// 🟢 GAME LOGIC
let roomState = { players: 0, timer: 40, isGameRunning: false, calledNumbers: [], globalSelectedCards: [] };
let timerInterval = null; let gameInterval = null;

function generateBingoCard() {
    const card = []; const cols = [{min:1,max:15},{min:16,max:30},{min:31,max:45},{min:46,max:60},{min:61,max:75}];
    for(let i=0;i<5;i++){ let c=[]; while(c.length<5){ let n=Math.floor(Math.random()*(cols[i].max-cols[i].min+1))+cols[i].min; if(!c.includes(n)) c.push(n); } card.push(c); }
    card[2][2] = "FREE"; let f=[]; for(let r=0;r<5;r++) f.push([card[0][r],card[1][r],card[2][r],card[3][r],card[4][r]]);
    return f;
}
function updateRoomStats() { io.emit('room_stats', { players: roomState.players, prize: Math.floor(roomState.globalSelectedCards.length * 10 * 0.85) }); }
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
    for(let r=0;r<5;r++){let m=0;for(let c=0;c<5;c++)if(card[r][c]!=='FREE'&&!called.includes(card[r][c]))m++;if(m<minM)minM=m;}
    for(let c=0;c<5;c++){let m=0;for(let r=0;r<5;r++)if(card[r][c]!=='FREE'&&!called.includes(card[r][c]))m++;if(m<minM)minM=m;}
    let d1=0,d2=0;for(let i=0;i<5;i++){if(card[i][i]!=='FREE'&&!called.includes(card[i][i]))d1++;if(card[i][4-i]!=='FREE'&&!called.includes(card[i][4-i]))d2++;}if(d1<minM)minM=d1;if(d2<minM)minM=d2;
    let cm=0;[card[0][0],card[0][4],card[4][0],card[4][4]].forEach(n=>{if(n!=='FREE'&&!called.includes(n))cm++;});if(cm<minM)minM=cm;
    let tm=0;[[0,0],[0,1],[0,2],[0,3],[0,4],[1,0],[2,0],[1,4],[2,4]].forEach(c=>{let v=card[c[0]][c[1]];if(v!=='FREE'&&!called.includes(v))tm++;});if(tm<minM)minM=tm;
    return minM;
}
function startGameRound() {
    roomState.isGameRunning = true; roomState.calledNumbers = []; io.emit('status_update', 'playing');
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
                    } else if (missing <= 3 && missing > 0) socket.emit('almost_bingo', { index: index, missing: missing });
                });
            }
        }
    }, 3000); 
}

io.on('connection', (socket) => {
    roomState.players++; updateRoomStats(); io.emit('update_global_cards', roomState.globalSelectedCards);
    if (roomState.isGameRunning) socket.emit('late_joiner'); else socket.emit('timer_update', roomState.timer);
    checkTimer();

    socket.on('get_user_data', async (userId) => {
        const user = await User.findOne({ telegramId: userId });
        if (user) socket.emit('user_data_update', { main: user.mainBalance, play: user.playBalance, phone: user.phone });
    });

    socket.on('claim_daily_bonus', async (userId) => {
        const user = await User.findOne({ telegramId: userId });
        if (!user) return;
        const now = new Date();
        if (user.lastClaim && (now - user.lastClaim) < 24 * 60 * 60 * 1000) return socket.emit('error_msg', 'Already claimed today!');
        user.playBalance += 50; user.lastClaim = now; await user.save();
        socket.emit('user_data_update', { main: user.mainBalance, play: user.playBalance, phone: user.phone });
        socket.emit('success_msg', '✅ +50 ETB Claimed!');
    });

    socket.on('get_deposit_info', async () => {
        const acc = await Setting.findOne({ key: 'deposit_account' });
        const name = await Setting.findOne({ key: 'deposit_name' });
        socket.emit('deposit_info', { account: acc?acc.value:"0918195785", name: name?name.value:"Hailemichael" });
    });
    
    socket.on('card_selected', async (data) => {
        const { cardId, allSelected, userId, userName } = data;
        socket.userId = userId; socket.userName = userName;
        if (!roomState.globalSelectedCards.includes(cardId)) {
            roomState.globalSelectedCards.push(cardId); io.emit('update_global_cards', roomState.globalSelectedCards);
            if(userId) { 
                const u = await User.findOne({ telegramId: userId }); 
                if(u) {
                    if((u.mainBalance + u.playBalance) >= 10) {
                        let deduct = 10;
                        if (u.playBalance >= deduct) { u.playBalance -= deduct; } 
                        else { deduct -= u.playBalance; u.playBalance = 0; u.mainBalance -= deduct; }
                        await u.save(); socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance }); 
                    } else return socket.emit('error_msg', 'Balance hin gaha!');
                }
            }
            updateRoomStats(); checkTimer();
        }
        if (allSelected && allSelected.length > 0) { let c = []; for(let i=0; i<allSelected.length; i++) c.push(generateBingoCard()); socket.myCards = c; socket.emit('your_cards', { cards: c, cardIds: allSelected }); }
    });

    socket.on('card_deselected', async (data) => {
        const { cardId, allSelected, userId } = data;
        roomState.globalSelectedCards = roomState.globalSelectedCards.filter(id => id !== cardId); io.emit('update_global_cards', roomState.globalSelectedCards);
        if(userId) { const u = await User.findOne({ telegramId: userId }); if(u) { u.playBalance += 10; await u.save(); socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance }); } }
        updateRoomStats(); checkTimer();
        if (allSelected && allSelected.length > 0) { let c = []; for(let i=0; i<allSelected.length; i++) c.push(generateBingoCard()); socket.myCards = c; socket.emit('your_cards', { cards: c, cardIds: allSelected }); } 
        else { socket.myCards = []; socket.emit('clear_cards'); }
    });

    socket.on('submit_transaction', async (data) => {
        const { type, amount, method, details, userId, userName } = data;
        if(type === 'withdraw') {
            const u = await User.findOne({ telegramId: userId });
            if(!u || u.mainBalance < amount) return socket.emit('error_msg', 'Insufficient Main Balance!');
            u.mainBalance -= amount; await u.save(); socket.emit('balance_update', { main: u.mainBalance, play: u.playBalance }); 
        }
        const tx = new Transaction({ userId, userName, type, amount, method, details, status: 'pending' });
        await tx.save();
        const msg = `🔔 <b>NEW TRANSACTION</b>\n\n👤 User: ${userName} (ID: <code>${userId}</code>)\n💰 Type: ${type.toUpperCase()}\n💵 Amount: ${amount} ETB\n🏦 Method: ${method}\n📝 Details: ${details}`;
        const kb = Markup.inlineKeyboard([[Markup.button.callback('✅ Approve', `process_approve_${tx._id}`), Markup.button.callback('❌ Reject', `process_reject_${tx._id}`)]]);
        const admins = await Admin.find({ isActive: true });
        admins.forEach(a => bot.telegram.sendMessage(a.telegramId, msg, { parse_mode: 'HTML', reply_markup: kb.reply_markup }).catch(()=>{}));
        socket.emit('tx_submitted');
    });

    socket.on('get_history', async (userId) => { socket.emit('history_data', await Transaction.find({ userId }).sort({ date: -1 }).limit(10)); });

    // 🟢 ADMIN DASHBOARD EVENTS
    socket.on('admin_get_dashboard', async (adminId) => {
        const admin = await checkAdmin(adminId);
        if (!admin) return socket.emit('admin_unauthorized');
        
        const players = await User.find();
        const txs = await Transaction.find();
        const stats = {
            totalPlayers: players.length,
            pendingTxs: txs.filter(t => t.status === 'pending').length,
            totalDeposit: txs.filter(t => t.type === 'deposit' && t.status === 'approved').reduce((acc, curr) => acc + curr.amount, 0),
            totalWithdraw: txs.filter(t => t.type === 'withdraw' && t.status === 'approved').reduce((acc, curr) => acc + curr.amount, 0)
        };
        const recentTxs = txs.sort((a,b) => new Date(b.date) - new Date(a.date)).slice(0, 10);
        const subAdmins = await Admin.find({ role: 'sub_admin' });
        const acc = await Setting.findOne({ key: 'deposit_account' });
        const name = await Setting.findOne({ key: 'deposit_name' });
        const tasks = await Task.find();

        socket.emit('admin_main_dashboard', { 
            stats, recentTxs, subAdmins, tasks, settings: { account: acc ? acc.value : '', name: name ? name.value : '' }
        });
    });

    socket.on('admin_get_all_txs', async (adminId) => {
        const admin = await checkAdmin(adminId);
        if (!admin || admin.role !== 'super_admin') return;
        socket.emit('admin_all_txs', await Transaction.find().sort({ date: -1 }).limit(100));
    });

    socket.on('admin_search_player', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        socket.emit('admin_search_results', await User.find({
            $or: [ { telegramId: { $regex: data.query, $options: 'i' } }, { firstName: { $regex: data.query, $options: 'i' } }, { phone: { $regex: data.query, $options: 'i' } } ]
        }).limit(10));
    });

    socket.on('admin_give_bonus', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const user = await User.findOne({ telegramId: data.targetId });
        if (user) {
            if (data.isBonus) user.playBalance += parseInt(data.amount);
            else user.mainBalance += parseInt(data.amount);
            await user.save();
            socket.emit('admin_action_msg', '✅ Balance updated!');
        } else socket.emit('admin_action_msg', '❌ User not found!');
    });

    socket.on('admin_save_settings', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await Setting.findOneAndUpdate({ key: 'deposit_account' }, { value: data.account }, { upsert: true });
        await Setting.findOneAndUpdate({ key: 'deposit_name' }, { value: data.name }, { upsert: true });
        socket.emit('admin_action_msg', '✅ Settings saved!');
    });

    socket.on('admin_create_task', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        await new Task({ title: data.title, reward: parseInt(data.reward) }).save();
        socket.emit('admin_action_msg', '✅ Task created!');
        socket.emit('admin_get_dashboard', data.adminId);
    });

    socket.on('admin_broadcast', async (data) => {
        const admin = await checkAdmin(data.adminId);
        if (!admin || admin.role !== 'super_admin') return;
        const users = await User.find();
        let count = 0;
        users.forEach(u => {
            bot.telegram.sendMessage(u.telegramId, `📢 <b>Admin Message:</b>\n\n${data.msg}`, {parse_mode: 'HTML'}).catch(()=>{});
            count++;
        });
        socket.emit('admin_action_msg', `✅ Broadcast sent to ${count} users.`);
    });

    socket.on('disconnect', () => { roomState.players--; updateRoomStats(); checkTimer(); });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Server on port ${PORT}`));
